<?php

namespace Tests\Feature;

use App\Models\Employee;
use App\Services\PushNotifier;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Minishlink\WebPush\VAPID;
use Psr\Http\Client\ClientInterface;
use Tests\TestCase;

/** When salary is paid, the employee is told: in-app notification + a push alert on their devices. */
class SalaryNotificationTest extends TestCase
{
    private Employee $john;

    private int $novId;

    protected function setUp(): void
    {
        parent::setUp();
        $keys = VAPID::createVapidKeys();
        config(['hawi.push.public_key' => $keys['publicKey'], 'hawi.push.private_key' => $keys['privateKey'], 'hawi.push.subject' => 'mailto:studio@example.com']);

        $this->actAsOwner();
        $testPassword = bin2hex(random_bytes(16));
        $this->john = Employee::findOrFail($this->postJson('/api/admin/employees', [
            'fullName' => 'John Bekele', 'phone' => '0911555001', 'role' => 'camera_man', 'monthlySalary' => 8000, 'startDate' => '2026-11-01',
            'password' => $testPassword, 'password_confirmation' => $testPassword,
        ])->assertCreated()->json('data.id'));
        $this->novId = collect($this->getJson('/api/admin/salaries?month=2026-11')->json('data.rows'))->firstWhere('employeeId', $this->john->id)['salaryMonthId'];
    }

    /** Push service that accepts everything; returns the log of requests it received. */
    private function fakePushService(): \ArrayObject
    {
        $history = new \ArrayObject;
        $stack = HandlerStack::create(new MockHandler(array_fill(0, 10, new Response(201))));
        $stack->push(Middleware::history($history));
        $client = new GuzzleClient(['handler' => $stack]);
        $this->app->instance(PushNotifier::class, new class($client) extends PushNotifier
        {
            public function __construct(private readonly GuzzleClient $client) {}

            protected function httpClient(): ClientInterface
            {
                return $this->client;
            }
        });

        return $history;
    }

    private function subscribeJohnsPhone(): void
    {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        $ec = openssl_pkey_get_details($key)['ec'];
        $b64 = fn (string $bin) => rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
        Sanctum::actingAs($this->john->user, ['staff']);
        $this->postJson('/api/admin/push/subscriptions', [
            'endpoint' => 'https://push.example.com/send/johns-phone',
            'keys' => ['p256dh' => $b64("\x04".$ec['x'].$ec['y']), 'auth' => $b64(random_bytes(16))],
            'contentEncoding' => 'aes128gcm',
        ])->assertOk();
    }

    private function pay(string $type, float $amount, array $extra = [])
    {
        $this->actAsOwner();

        return $this->postJson("/api/admin/salaries/{$this->novId}/transactions", array_merge(['type' => $type, 'amount' => $amount, 'date' => '2026-11-20', 'method' => 'cash'], $extra));
    }

    public function test_paying_salary_notifies_the_employee_in_app_and_on_their_phone(): void
    {
        $sent = $this->fakePushService();
        $this->subscribeJohnsPhone();

        $this->pay('payment', 3000)->assertCreated();

        // in-app: John's inbox and unread badge
        Sanctum::actingAs($this->john->user, ['staff']);
        $this->getJson('/api/admin/notifications/unread-count')->assertJsonPath('data.unread', 1);
        $n = $this->getJson('/api/admin/notifications')->assertOk()->json('data.0');
        $this->assertSame(['salary_paid', 'Salary paid'], [$n['kind'], $n['title']]);
        $this->assertSame('You were paid 3,000.00 Birr (Cash) for November 2026. Received so far: 3,000 of 8,000 Birr; 5,000 Birr still to come.', $n['body']);
        $this->getJson('/api/admin/me/dashboard')->assertJsonPath('data.recentNotifications.0.kind', 'salary_paid')->assertJsonPath('data.unreadNotifications', 1);

        // push: one real request to John's phone, and only to John
        $this->assertCount(1, $sent);
        $this->assertSame('https://push.example.com/send/johns-phone', (string) $sent[0]['request']->getUri());
    }

    public function test_every_kind_of_salary_transaction_is_announced_once(): void
    {
        $this->fakePushService();
        $rid = (string) Str::uuid();
        $this->pay('advance', 2000, ['requestId' => $rid])->assertCreated();
        $this->pay('advance', 2000, ['requestId' => $rid])->assertCreated(); // double click: no second message
        $this->pay('adjustment', 500, ['description' => 'Wedding season bonus'])->assertCreated();
        $this->pay('withdrawal', 1000)->assertCreated();
        $this->pay('payment', 5500)->assertCreated();

        $titles = $this->john->user->notifications()->orderBy('created_at')->orderBy('id')->get()->map(fn ($n) => [$n->type, $n->data['title']])->all();
        $this->assertEqualsCanonicalizing([
            ['salary_paid', 'Salary advance paid'],
            ['salary_adjusted', 'Salary bonus added'],
            ['salary_paid', 'Salary withdrawal paid'],
            ['salary_paid', 'Salary paid'],
        ], $titles);
        $last = $this->john->user->notifications()->where('data->title', 'Salary paid')->first();
        $this->assertStringContainsString('Your November 2026 salary of 8,500 Birr is fully paid.', $last->data['body']);
        $bonus = $this->john->user->notifications()->where('type', 'salary_adjusted')->first();
        $this->assertStringContainsString('A bonus of 500.00 Birr was added to your November 2026 salary: Wedding season bonus.', $bonus->data['body']);

        // the message is only for John
        $this->assertSame(0, $this->owner()->notifications()->whereIn('type', ['salary_paid', 'salary_adjusted'])->count());
        $this->assertSame(0, $this->receptionist()->notifications()->whereIn('type', ['salary_paid', 'salary_adjusted'])->count());
    }

    public function test_no_message_when_the_payment_is_refused_or_the_employee_cannot_sign_in(): void
    {
        $this->fakePushService();
        $this->pay('payment', 9000)->assertStatus(409); // more than owed
        $this->assertSame(0, $this->john->user->notifications()->count());

        $this->actAsOwner();
        $this->patchJson("/api/admin/employees/{$this->john->id}", ['status' => 'inactive'])->assertOk();
        $this->pay('payment', 1000)->assertCreated();
        $this->assertSame(0, $this->john->user->fresh()->notifications()->count());
    }
}
