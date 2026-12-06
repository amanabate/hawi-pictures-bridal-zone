<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\PushSubscription;
use App\Models\User;
use App\Services\PushNotifier;
use GuzzleHttp\Client as GuzzleClient;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Laravel\Sanctum\Sanctum;
use Minishlink\WebPush\VAPID;
use Psr\Http\Client\ClientInterface;
use Tests\TestCase;

class PushNotificationTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $keys = VAPID::createVapidKeys();
        config([
            'hawi.push.public_key' => $keys['publicKey'],
            'hawi.push.private_key' => $keys['privateKey'],
            'hawi.push.subject' => 'mailto:studio@example.com',
        ]);
    }

    /** A browser-like subscription with a real P-256 key, so payload encryption runs. */
    private function subscriptionPayload(string $endpoint = 'https://push.example.com/send/abc'): array
    {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        $ec = openssl_pkey_get_details($key)['ec'];
        $b64 = fn (string $bin) => rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');

        return [
            'endpoint' => $endpoint,
            'keys' => ['p256dh' => $b64("\x04".$ec['x'].$ec['y']), 'auth' => $b64(random_bytes(16))],
            'contentEncoding' => 'aes128gcm',
        ];
    }

    /** Swap in a notifier whose push service answers with the given responses; returns the request log. */
    private function fakePushService(array $responses): \ArrayObject
    {
        $history = new \ArrayObject;
        $stack = HandlerStack::create(new MockHandler($responses));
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

    public function test_key_endpoint_reports_configuration(): void
    {
        $this->actAsReceptionist();
        $this->getJson('/api/admin/push/key')->assertOk()
            ->assertJsonPath('data.enabled', true)
            ->assertJsonPath('data.publicKey', config('hawi.push.public_key'));

        config(['hawi.push.private_key' => null]);
        $this->getJson('/api/admin/push/key')->assertOk()
            ->assertJsonPath('data.enabled', false)
            ->assertJsonPath('data.publicKey', null);
        $this->assertApiError($this->postJson('/api/admin/push/subscriptions', $this->subscriptionPayload()), 503, 'PUSH_NOT_CONFIGURED');
    }

    public function test_subscribe_is_idempotent_and_unsubscribe_removes_only_own_device(): void
    {
        $receptionist = $this->actAsReceptionist();
        $payload = $this->subscriptionPayload();

        $this->postJson('/api/admin/push/subscriptions', $payload)->assertOk()->assertJsonPath('data.subscribed', true);
        $this->postJson('/api/admin/push/subscriptions', $payload)->assertOk();
        $this->assertSame(1, PushSubscription::count());
        $this->assertSame($receptionist->id, PushSubscription::first()->user_id);

        // Another user can't remove it.
        $this->actAsOwner();
        $this->deleteJson('/api/admin/push/subscriptions', ['endpoint' => $payload['endpoint']])->assertOk();
        $this->assertSame(1, PushSubscription::count());

        Sanctum::actingAs($receptionist, ['receptionist']);
        $this->deleteJson('/api/admin/push/subscriptions', ['endpoint' => $payload['endpoint']])->assertOk();
        $this->assertSame(0, PushSubscription::count());
    }

    public function test_subscription_requires_https_endpoint_and_keys(): void
    {
        $this->actAsOwner();
        $bad = $this->subscriptionPayload('http://push.example.com/x');
        $this->postJson('/api/admin/push/subscriptions', $bad)->assertStatus(400);

        $noKeys = $this->subscriptionPayload();
        unset($noKeys['keys']);
        $this->postJson('/api/admin/push/subscriptions', $noKeys)->assertStatus(400);
    }

    public function test_guests_cannot_subscribe_but_every_login_can_for_its_own_alerts(): void
    {
        $this->postJson('/api/admin/push/subscriptions', $this->subscriptionPayload())->assertStatus(401);

        $randomPassword = bin2hex(random_bytes(16));
        $staff = User::create([
            'name' => 'Staff',
            'username' => 'staff-push-' . bin2hex(random_bytes(4)),
            'email' => 'staff-push-' . bin2hex(random_bytes(4)) . '@example.com',
            'role' => User::ROLE_STAFF,
            'is_active' => true,
            'password' => $randomPassword
        ]);
        Sanctum::actingAs($staff, ['staff']);
        $this->postJson('/api/admin/push/subscriptions', $this->subscriptionPayload())->assertOk();
        $this->assertSame($staff->id, PushSubscription::firstOrFail()->user_id);

        // a staff device never receives the desk's new-booking alerts
        $this->assertSame(0, PushSubscription::whereHas('user', fn ($q) => $q->whereIn('role', PushNotifier::BOOKING_ALERT_ROLES))->count());
    }

    public function test_public_booking_pushes_to_owner_and_receptionist_and_prunes_expired(): void
    {
        $this->withoutDefer();

        $owner = $this->owner();
        $receptionist = $this->receptionist();
        Sanctum::actingAs($owner, ['owner']);
        $this->postJson('/api/admin/push/subscriptions', $this->subscriptionPayload('https://push.example.com/owner'))->assertOk();
        Sanctum::actingAs($receptionist, ['receptionist']);
        $this->postJson('/api/admin/push/subscriptions', $this->subscriptionPayload('https://push.example.com/gone'))->assertOk();
        $this->app['auth']->forgetGuards();

        $history = $this->fakePushService([new Response(201), new Response(410)]);

        $this->post('/api/public/bookings', $this->bookingPayload(), ['Accept' => 'application/json'])->assertOk();

        $this->assertCount(2, $history);
        $urls = array_map(fn ($t) => (string) $t['request']->getUri(), $history->getArrayCopy());
        $this->assertEqualsCanonicalizing(['https://push.example.com/owner', 'https://push.example.com/gone'], $urls);
        $request = $history[0]['request'];
        $this->assertSame('aes128gcm', $request->getHeaderLine('Content-Encoding'));
        $this->assertStringStartsWith('vapid t=', $request->getHeaderLine('Authorization'));

        // 410 Gone: that device's subscription is deleted, the other stays.
        $this->assertEquals(['https://push.example.com/owner'], PushSubscription::pluck('endpoint')->all());
    }

    public function test_push_failure_never_breaks_booking(): void
    {
        $this->withoutDefer();
        Sanctum::actingAs($this->owner(), ['owner']);
        $this->postJson('/api/admin/push/subscriptions', $this->subscriptionPayload())->assertOk();
        $this->app['auth']->forgetGuards();

        $this->fakePushService([new ConnectException('down', new Request('POST', 'https://push.example.com'))]);

        $res = $this->post('/api/public/bookings', $this->bookingPayload(), ['Accept' => 'application/json'])->assertOk();
        $this->assertTrue(Booking::where('booking_code', $res->json('data.booking_code'))->exists());
        $this->assertSame(1, PushSubscription::count());
    }

    public function test_test_endpoint_sends_real_push(): void
    {
        $this->actAsOwner();
        $this->assertApiError($this->postJson('/api/admin/push/test'), 400, 'PUSH_NOT_SUBSCRIBED');

        $this->postJson('/api/admin/push/subscriptions', $this->subscriptionPayload())->assertOk();

        $history = $this->fakePushService([new Response(201)]);
        $this->postJson('/api/admin/push/test')->assertOk()->assertJsonPath('data.delivered', 1);
        $this->assertCount(1, $history);

        $this->fakePushService([new Response(500)]);
        $this->assertApiError($this->postJson('/api/admin/push/test'), 502, 'PUSH_DELIVERY_FAILED');
    }
}
