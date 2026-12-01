<?php

namespace Tests\Feature;

use App\Models\Employee;
use App\Models\Expense;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\StockUnit;
use App\Models\User;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Stock Manager: a job like the others (created or invited), running Stock Management and nothing else. */
class StockManagerTest extends TestCase
{
    private function reason(string $name): int
    {
        return \App\Models\StockUsageReason::where('name', $name)->value('id');
    }

    private function stockManager(string $phone = '0911777001', string $name = 'Lidya Kebede'): Employee
    {
        $this->actAsOwner();
        $id = $this->postJson('/api/admin/employees', [
            'fullName' => $name, 'phone' => $phone, 'role' => 'stock_manager', 'monthlySalary' => 7000, 'startDate' => '2026-11-01',
            'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ])->assertCreated()->assertJsonPath('data.roleLabel', 'Stock Manager')->json('data.id');

        return Employee::findOrFail($id);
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
        $this->postJson('/api/admin/login', ['identifier' => '0911777001', 'password' => 'secret-123'])->assertOk()
            ->assertJsonPath('data.user.roleLabel', 'Stock Manager')->assertJsonPath('data.user.employeeRole', 'stock_manager');

        // by invitation
        $this->actAsOwner();
        $token = $this->postJson('/api/admin/employee-invitations', ['inviteeName' => 'Yonas', 'phone' => '0911777002', 'role' => 'stock_manager', 'proposedSalary' => 6500])
            ->assertCreated()->assertJsonPath('data.roleLabel', 'Stock Manager')->json('data.token');
        $this->app['auth']->forgetGuards();
        $this->postJson("/api/public/invitations/$token/accept", ['fullName' => 'Yonas Alemu', 'phone' => '0911777002', 'password' => 'joinpass1', 'password_confirmation' => 'joinpass1'])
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
        $pieces = StockUnit::where('name', 'Pieces')->value('id');
        $p = $this->postJson('/api/admin/stock/products', ['name' => 'Nail glue', 'categoryId' => $cat, 'unitId' => $pieces, 'purchasePrice' => 150, 'initialQuantity' => 10])
            ->assertCreated()->json('data');
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['purchasePrice' => 160])->assertOk()->assertJsonPath('data.purchasePrice', 160);

        // purchases (the Finance expense is still written, though they cannot open Finance)
        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'reference' => 'SM-1', 'items' => [['productId' => $p['id'], 'quantity' => 5, 'unitCost' => 160]]])
            ->assertCreated()->assertJsonPath('data.recordedBy', 'Lidya Kebede');
        $this->assertSame(1, Expense::count());

        // usage, corrections, history, reports, alert settings
        $this->postJson('/api/admin/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('General Salon Usage'), 'items' => [['productId' => $p['id'], 'quantity' => 3]]])->assertCreated();
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'damaged', 'quantity' => 1, 'reason' => 'Broken bottle'])->assertCreated();
        $this->assertSame(11.0, Product::find($p['id'])->quantity);
        $this->getJson('/api/admin/stock/overview')->assertOk()->assertJsonPath('data.totalProducts', 1);
        $this->getJson("/api/admin/stock/movements?productId={$p['id']}")->assertOk()->assertJsonCount(4, 'data');
        $this->getJson('/api/admin/stock/reports?type=inventory')->assertOk()->assertJsonPath('data.rows.0.name', 'Nail glue');
        $this->get('/api/admin/stock/reports?type=usage&export=csv')->assertOk();
        // alert configuration is the owner's
        $this->assertApiError($this->putJson('/api/admin/stock/settings', ['lowStockThreshold' => 12]), 403, 'FORBIDDEN');
        $this->assertApiError($this->putJson("/api/admin/stock/products/{$p['id']}/alert-threshold", ['threshold' => 12]), 403, 'FORBIDDEN');
        $this->actAsOwner();
        $this->putJson("/api/admin/stock/products/{$p['id']}/alert-threshold", ['threshold' => 12])->assertOk()->assertJsonPath('data.alertLevel', 12);
        $this->getJson('/api/admin/stock/overview')->assertJsonPath('data.lowStock', 1);
    }

    public function test_low_and_out_of_stock_notifications_reach_stock_managers_and_the_owner(): void
    {
        $lidya = $this->stockManager();
        $other = $this->stockManager('0911777003', 'Abel Tesfaye');
        $cleaner = Employee::findOrFail($this->postJson('/api/admin/employees', [
            'fullName' => 'Abebe Tola', 'phone' => '0911777004', 'role' => 'cleaner', 'monthlySalary' => 3500, 'startDate' => '2026-11-01',
            'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ])->json('data.id'));

        $this->actAs($lidya);
        $p = $this->postJson('/api/admin/stock/products', ['name' => 'Toner', 'categoryId' => ProductCategory::value('id'), 'unitId' => StockUnit::where('name', 'Bottles')->value('id'), 'purchasePrice' => 200, 'initialQuantity' => 7])
            ->assertCreated()->json('data');
        $use = fn ($q) => $this->postJson('/api/admin/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('General Salon Usage'), 'items' => [['productId' => $p['id'], 'quantity' => $q]]])->assertCreated();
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

        // employee usage reports go to the stock team for review, and they can approve them
        $this->actAsOwner();
        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'items' => [['productId' => $p['id'], 'quantity' => 10, 'unitCost' => 200]]])->assertCreated();
        $this->actAs($cleaner);
        $usage = $this->postJson('/api/admin/me/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('Cleaning'), 'items' => [['productId' => $p['id'], 'quantity' => 1]]])->assertCreated()->json('data.0.id');
        $this->assertContains('stock_usage_reported', $lidya->user->notifications()->pluck('type')->all());
        $this->actAs($lidya);
        $this->postJson("/api/admin/stock/usages/$usage/approve")->assertOk()->assertJsonPath('data.reviewedBy', 'Lidya Kebede');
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
