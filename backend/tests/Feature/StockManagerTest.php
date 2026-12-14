<?php

namespace Tests\Feature;

use App\Models\Employee;
use App\Models\Expense;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\User;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Stock Manager: a job like the others (created or invited), running Stock Management and nothing else. */
class StockManagerTest extends TestCase
{
    private function stockManager(string $phone = '0911777001', string $name = 'Lidya Kebede'): Employee
    {
        $this->actAsOwner();
        $testPassword = bin2hex(random_bytes(16));
        $id = $this->postJson('/api/admin/employees', [
            'fullName' => $name, 'phone' => $phone, 'role' => 'stock_manager', 'monthlySalary' => 7000, 'startDate' => '2026-11-01',
            'password' => $testPassword, 'password_confirmation' => $testPassword,
        ])->assertCreated()->assertJsonPath('data.roleLabel', 'Stock Manager')->json('data.id');

        $employee = Employee::findOrFail($id);
        // Store password for later use in tests
        $employee->testPassword = $testPassword;
        return $employee;
    }

    private function actAs(Employee $e): User
    {
        return Sanctum::actingAs($e->user, [$e->user->role]);
    }

    public function test_owner_creates_or_invites_a_stock_manager(): void
    {
        $lidya = $this->stockManager();
        $this->assertSame(User::ROLE_STOCK_MANAGER, $lidya->user->role);
        $this->assertStringStartsWith('Stock Manager', $this->getJson("/api/admin/employees/{$lidya->id}")->json('data.account.accessLevel'));

        // the login says who they are
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/admin/login', ['identifier' => '0911777001', 'password' => $lidya->testPassword])->assertOk()
            ->assertJsonPath('data.user.roleLabel', 'Stock Manager')->assertJsonPath('data.user.employeeRole', 'stock_manager');

        // by invitation
        $this->actAsOwner();
        $token = $this->postJson('/api/admin/employee-invitations', ['inviteeName' => 'Yonas', 'phone' => '0911777002', 'role' => 'stock_manager', 'proposedSalary' => 6500])
            ->assertCreated()->assertJsonPath('data.roleLabel', 'Stock Manager')->json('data.token');
        $this->app['auth']->forgetGuards();
        $invitePassword = bin2hex(random_bytes(16));
        $this->postJson("/api/public/invitations/$token/accept", ['fullName' => 'Yonas Alemu', 'phone' => '0911777002', 'password' => $invitePassword, 'password_confirmation' => $invitePassword])
            ->assertCreated()->assertJsonPath('data.roleLabel', 'Stock Manager');
        $this->assertSame(User::ROLE_STOCK_MANAGER, Employee::where('phone', '0911777002')->first()->user->role);

        // changing the job changes the login (and signs them out)
        $this->actAsOwner();
        $this->patchJson("/api/admin/employees/{$lidya->id}", ['role' => 'cleaner'])->assertOk();
        $this->assertSame(User::ROLE_STAFF, $lidya->user->fresh()->role);
        $this->assertSame(0, $lidya->user->tokens()->count());
        $this->patchJson("/api/admin/employees/{$lidya->id}", ['role' => 'stock_manager'])->assertOk();
        $this->assertSame(User::ROLE_STOCK_MANAGER, $lidya->user->fresh()->role);
    }

    public function test_stock_manager_runs_stock_management(): void
    {
        $lidya = $this->stockManager();
        $this->actAs($lidya);

        // categories
        $cat = $this->postJson('/api/admin/stock/categories', ['name' => 'Nail Care'])->assertCreated()->json('data.id');
        $this->patchJson("/api/admin/stock/categories/$cat", ['description' => 'Polish and glue'])->assertOk();

        // products
        $p = $this->postJson('/api/admin/stock/products', ['name' => 'Nail glue', 'categoryId' => $cat, 'amountUnit' => 'Pieces', 'purchasePrice' => 150, 'initialQuantity' => 10])
            ->assertCreated()->json('data');
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['purchasePrice' => 160])->assertOk()->assertJsonPath('data.purchasePrice', 160);

        // purchases (the Finance expense is still written, though they cannot open Finance)
        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'reference' => 'SM-1', 'items' => [['productId' => $p['id'], 'quantity' => 5, 'unitCost' => 160]]])
            ->assertCreated()->assertJsonPath('data.recordedBy', 'Lidya Kebede');
        $this->assertSame(1, Expense::count());

        // distribution, corrections, history, reports, alert settings
        $this->actAsOwner();
        $testPassword = bin2hex(random_bytes(16));
        $artist = Employee::findOrFail($this->postJson('/api/admin/employees', [
            'fullName' => 'Hana Desta', 'phone' => '0911777009', 'role' => 'makeup_artist', 'monthlySalary' => 6000, 'startDate' => '2026-11-01',
            'password' => $testPassword, 'password_confirmation' => $testPassword,
        ])->json('data.id'));
        $this->actAs($lidya);
        $this->postJson('/api/admin/stock/distributions', ['employeeId' => $artist->id, 'productId' => $p['id'], 'quantity' => 3])->assertCreated()
            ->assertJsonPath('data.reportedBy', 'Lidya Kebede');
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'damaged', 'quantity' => 1, 'reason' => 'Broken bottle'])->assertCreated();
        $this->assertSame(11.0, Product::find($p['id'])->quantity);
        $this->getJson('/api/admin/stock/overview')->assertOk()->assertJsonPath('data.totalProducts', 1);
        $this->getJson("/api/admin/stock/movements?productId={$p['id']}")->assertOk()->assertJsonCount(4, 'data');
        $this->getJson('/api/admin/stock/reports?type=inventory')->assertOk()->assertJsonPath('data.rows.0.name', 'Nail glue');
        $this->get('/api/admin/stock/reports?type=distributions&export=csv')->assertOk();
        // the low-stock level (Stock Settings) is the owner's
        $this->assertApiError($this->putJson('/api/admin/stock/settings', ['lowStockThreshold' => 12]), 403, 'FORBIDDEN');
        $this->actAsOwner();
        $this->putJson('/api/admin/stock/settings', ['lowStockThreshold' => 12])->assertOk()->assertJsonPath('data.lowStockThreshold', 12);
        $this->getJson('/api/admin/stock/overview')->assertJsonPath('data.lowStock', 1);
    }

    public function test_low_and_out_of_stock_notifications_reach_stock_managers_and_the_owner(): void
    {
        $lidya = $this->stockManager();
        $other = $this->stockManager('0911777003', 'Abel Tesfaye');
        $testPassword = bin2hex(random_bytes(16));
        $cleaner = Employee::findOrFail($this->postJson('/api/admin/employees', [
            'fullName' => 'Abebe Tola', 'phone' => '0911777004', 'role' => 'cleaner', 'monthlySalary' => 3500, 'startDate' => '2026-11-01',
            'password' => $testPassword, 'password_confirmation' => $testPassword,
        ])->json('data.id'));

        $this->actAs($lidya);
        $p = $this->postJson('/api/admin/stock/products', ['name' => 'Toner', 'categoryId' => ProductCategory::value('id'), 'amountUnit' => 'Bottles', 'purchasePrice' => 200, 'initialQuantity' => 7])
            ->assertCreated()->json('data');
        $use = fn ($q) => $this->postJson('/api/admin/stock/distributions', ['employeeId' => $cleaner->id, 'productId' => $p['id'], 'quantity' => $q])->assertCreated();
        $use(3); // 4 left → low (level 5)
        $use(4); // 0 left → out of stock

        foreach ([$lidya->user, $other->user, $this->owner()] as $u) {
            $kinds = $u->notifications()->pluck('type')->all();
            $this->assertContains('stock_low_stock', $kinds, $u->name);
            $this->assertContains('stock_out_of_stock', $kinds, $u->name);
        }
        $this->assertSame([], $cleaner->user->notifications()->where('type', 'like', 'stock_%')->pluck('type')->all());
        $this->actAs($lidya);
        $kinds = array_column($this->getJson('/api/admin/notifications')->assertOk()->json('data'), 'kind');
        $this->assertContains('stock_out_of_stock', $kinds);
        $this->assertContains('stock_low_stock', $kinds);

        // the cleaner sees what they received (My Stock) but cannot give out or change stock
        $this->actAs($cleaner);
        $this->getJson('/api/admin/me/stock')->assertOk()->assertJsonPath('data.holdings.0.held', 7);
        $this->postJson('/api/admin/stock/distributions', ['employeeId' => $cleaner->id, 'productId' => $p['id'], 'quantity' => 1])->assertStatus(403);
        $this->postJson('/api/admin/stock/returns', ['employeeId' => $cleaner->id, 'productId' => $p['id'], 'quantity' => 1])->assertStatus(403);
    }

    public function test_stock_manager_cannot_reach_anything_else(): void
    {
        $lidya = $this->stockManager();
        $other = $this->stockManager('0911777003', 'Abel Tesfaye');
        $this->actAs($lidya);

        foreach ([
            ['get', '/api/admin/bookings'], ['post', '/api/admin/bookings'], ['patch', '/api/admin/bookings/HAWI-2026-8319'],
            ['get', '/api/admin/customers'], ['get', '/api/admin/assignments'], ['get', '/api/admin/employees/directory'],
            ['get', '/api/admin/finance'], ['get', '/api/admin/finance/payments'], ['get', '/api/admin/reports'],
            ['get', '/api/admin/employees'], ['get', "/api/admin/employees/{$other->id}"], ['get', "/api/admin/employees/{$other->id}/salary-month?month=2026-11"],
            ['get', '/api/admin/salaries?month=2026-11'], ['get', '/api/admin/employees/stats'], ['get', '/api/admin/employee-invitations'],
            ['get', '/api/admin/activity-log'], ['get', '/api/admin/packages'], ['get', '/api/admin/gallery'], ['put', '/api/admin/settings'],
            ['post', '/api/admin/announcements'], ['put', '/api/admin/staff-permissions'], ['get', '/api/admin/staff-permissions'],
            ['get', '/api/admin/me/assignments'],
        ] as [$m, $url]) {
            $this->json($m, $url)->assertStatus(403);
        }

        // own salary only (read-only), own notifications and dashboard
        $this->actAsOwner();
        $nov = collect($this->getJson('/api/admin/salaries?month=2026-11')->json('data.rows'));
        $this->postJson('/api/admin/salaries/'.$nov->firstWhere('employeeId', $lidya->id)['salaryMonthId'].'/transactions', ['type' => 'advance', 'amount' => 1000, 'date' => '2026-11-10'])->assertCreated();
        $this->actAs($lidya);
        $this->getJson('/api/admin/me/salary')->assertOk()->assertJsonPath('data.employee.fullName', 'Lidya Kebede')->assertJsonPath('data.record.paid', 1000);
        $this->getJson('/api/admin/me/salary?employeeId='.$other->id)->assertJsonPath('data.employee.fullName', 'Lidya Kebede');
        $this->postJson('/api/admin/salaries/'.$nov->firstWhere('employeeId', $lidya->id)['salaryMonthId'].'/transactions', ['type' => 'payment', 'amount' => 1, 'date' => '2026-11-20'])->assertStatus(403);
        $this->getJson('/api/admin/me/dashboard')->assertOk()->assertJsonPath('data.employee.roleLabel', 'Stock Manager')->assertJsonMissingPath('data.desk')->assertJsonMissingPath('data.work');
        $this->getJson('/api/admin/notifications')->assertOk();

        // and other roles still cannot reach Stock Management
        $this->actAsReceptionist();
        $this->getJson('/api/admin/stock/products')->assertStatus(403);
    }
}
