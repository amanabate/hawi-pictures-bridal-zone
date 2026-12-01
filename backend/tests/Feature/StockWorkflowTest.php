<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Booking;
use App\Models\Employee;
use App\Models\Expense;
use App\Models\Product;
use App\Models\StockAlert;
use App\Models\StockUnit;
use App\Models\StockUsageReason;
use App\Models\User;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The complete Foundation example, run by a Stock Manager and monitored by the owner:
 *   initial 10 → purchase 5 = 15 → makeup usage 2 = 13 → damaged 1 = 12 → purchase 10 = 22.
 */
class StockWorkflowTest extends TestCase
{
    private Employee $manager;

    private Employee $artist;

    protected function setUp(): void
    {
        parent::setUp();
        $this->manager = $this->employee('Lidya Kebede', '0911777001', 'stock_manager');
        $this->artist = $this->employee('Sara Alemu', '0911777002', 'makeup_artist');
    }

    private function employee(string $name, string $phone, string $role): Employee
    {
        $this->actAsOwner();

        return Employee::findOrFail($this->postJson('/api/admin/employees', [
            'fullName' => $name, 'phone' => $phone, 'role' => $role, 'monthlySalary' => 6000, 'startDate' => '2026-11-01',
            'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ])->assertCreated()->json('data.id'));
    }

    private function as(Employee $e): void
    {
        Sanctum::actingAs($e->user, [$e->user->role]);
    }

    private function reason(string $name): int
    {
        return StockUsageReason::where('name', $name)->value('id');
    }

    private function qty(int $id): float
    {
        return Product::findOrFail($id)->quantity;
    }

    public function test_the_foundation_example_end_to_end(): void
    {
        $this->as($this->manager);

        // Category Makeup → Foundation, Bottles, 500 ETB, 10 in stock
        $makeup = $this->postJson('/api/admin/stock/categories', ['name' => 'Makeup'])->assertCreated()->json('data.id');
        $f = $this->postJson('/api/admin/stock/products', ['name' => 'Foundation', 'categoryId' => $makeup, 'unitId' => StockUnit::where('name', 'Bottles')->value('id'), 'purchasePrice' => 500, 'initialQuantity' => 10])
            ->assertCreated()->assertJsonPath('data.category.name', 'Makeup')->assertJsonPath('data.quantity', 10)->json('data');
        $this->assertSame(10.0, $this->qty($f['id']));

        // Purchase 5 × 500 = 2,500 → 15. Sent twice (double click): saved and charged once.
        $rid = (string) Str::uuid();
        $buy5 = ['purchaseDate' => '2026-11-18', 'reference' => 'INV-100', 'requestId' => $rid, 'items' => [['productId' => $f['id'], 'quantity' => 5, 'unitCost' => 500]]];
        $this->postJson('/api/admin/stock/purchases', $buy5)->assertCreated()->assertJsonPath('data.totalCost', 2500);
        $this->postJson('/api/admin/stock/purchases', $buy5)->assertCreated();
        $this->assertSame(15.0, $this->qty($f['id']));
        $this->assertSame(1, Expense::count());

        // Sara used 2 bottles for a booking's makeup; the stock manager records it → 13
        $booking = Booking::where('status', 'confirmed')->firstOrFail();
        $lookup = $this->getJson('/api/admin/stock/bookings?search='.substr($booking->booking_code, -4))->assertOk()->json('data.0');
        $this->assertSame($booking->booking_code, $lookup['code']);
        $this->assertArrayNotHasKey('package_price_snapshot', $lookup);
        $this->postJson('/api/admin/stock/usages', [
            'usageDate' => '2026-11-19', 'reasonId' => $this->reason('Makeup Service'), 'employeeId' => $this->artist->id, 'bookingId' => $booking->id,
            'items' => [['productId' => $f['id'], 'quantity' => 2]],
        ])->assertCreated()->assertJsonPath('data.0.reasonLabel', 'Makeup Service')->assertJsonPath('data.0.employee.name', 'Sara Alemu')
            ->assertJsonPath('data.0.reportedBy', 'Lidya Kebede')->assertJsonPath('data.0.booking.code', $booking->booking_code);
        $this->assertSame(13.0, $this->qty($f['id']));

        // The owner sets Foundation's own low-stock level (outside the product form) at 12
        $this->actAsOwner();
        $this->putJson("/api/admin/stock/products/{$f['id']}/alert-threshold", ['threshold' => 12])->assertOk()
            ->assertJsonPath('data.lowStockThreshold', 12)->assertJsonPath('data.stockStatus', 'in_stock');

        // 1 bottle breaks → 12 (low)
        $this->as($this->manager);
        $this->postJson("/api/admin/stock/products/{$f['id']}/adjust", ['type' => 'damaged', 'quantity' => 1, 'reason' => 'Bottle broke', 'date' => '2026-11-20', 'employeeId' => $this->artist->id])
            ->assertCreated()->assertJsonPath('data.type', 'damaged')->assertJsonPath('data.quantityAfter', 12)->assertJsonPath('data.employee', 'Sara Alemu')
            ->assertJsonPath('data.user', 'Lidya Kebede')->assertJsonPath('data.movementDate', '2026-11-20');
        $this->assertSame(12.0, $this->qty($f['id']));
        $this->assertSame(1, StockAlert::where('product_id', $f['id'])->where('type', 'low_stock')->whereNull('resolved_at')->count());
        foreach ([$this->manager->user, $this->owner()] as $u) {
            $this->assertSame(1, $u->notifications()->where('type', 'stock_low_stock')->count(), $u->name);
        }

        // Purchase 10 → 22; the low alert closes
        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'reference' => 'INV-101', 'items' => [['productId' => $f['id'], 'quantity' => 10, 'unitCost' => 500]]])->assertCreated();
        $this->assertSame(22.0, $this->qty($f['id']));
        $this->assertSame(0, StockAlert::whereNull('resolved_at')->count());

        // History: every movement, in order, with balances, category, who and booking
        $history = collect($this->getJson("/api/admin/stock/movements?productId={$f['id']}")->assertOk()->json('data'))->reverse()->values();
        $this->assertSame(
            [['initial', 10, 10], ['purchase', 5, 15], ['usage', -2, 13], ['damaged', -1, 12], ['purchase', 10, 22]],
            $history->map(fn ($m) => [$m['type'], (int) $m['quantityChange'], (int) $m['quantityAfter']])->all()
        );
        $this->assertSame([0, 10, 15, 13, 12], $history->map(fn ($m) => (int) $m['quantityBefore'])->all());
        $this->assertSame(['Makeup'], $history->pluck('category')->unique()->values()->all());
        $this->assertSame(['Lidya Kebede'], $history->pluck('user')->unique()->values()->all());
        $this->assertSame('Sara Alemu', $history[2]['employee']);
        $this->assertSame($booking->booking_code, $history[2]['booking']['code']);
        $this->assertSame(['2026-11-20', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-20'], $history->pluck('movementDate')->all());

        // Finance: 2,500 + 5,000, each purchase exactly once; revenue untouched; usage is not an expense
        $this->actAsOwner();
        $finance = $this->getJson('/api/admin/finance')->assertOk()->json('data');
        $this->assertEquals(7500, $finance['expenses']['month']['total']);
        $this->assertSame(2, Expense::where('category', 'stock_purchase')->count());
        $this->assertEquals(22 * 500, $finance['stock']['inventoryValue']);
        $this->assertEquals(3 * 500, $finance['stock']['consumptionMonth']['value']);

        // The owner monitors the stock manager: filtered history, reports, activity log
        $mine = $this->getJson("/api/admin/stock/movements?userId={$this->manager->user_id}&perPage=25")->assertOk();
        $mine->assertJsonPath('meta.total', 5)->assertJsonPath('meta.lastPage', 1);
        $this->getJson("/api/admin/stock/movements?categoryId=$makeup&type=damaged")->assertJsonPath('meta.total', 1);
        $this->getJson('/api/admin/stock/movements?search='.$booking->booking_code)->assertJsonPath('meta.total', 1);
        $this->assertTrue(ActivityLog::where('action', 'STOCK_PURCHASE')->where('actor_name', 'Stock Manager')->exists());
        $losses = $this->getJson('/api/admin/stock/reports?type=damaged_wasted')->assertOk()->json('data');
        $this->assertSame(['Foundation', 'Damaged', 'Sara Alemu', 'Lidya Kebede'], [$losses['rows'][0]['product'], $losses['rows'][0]['type'], $losses['rows'][0]['employee'], $losses['rows'][0]['recordedBy']]);
        $this->getJson('/api/admin/stock/reports?type=adjustments')->assertJsonPath('data.totals.lines', 1);
        $usage = $this->getJson("/api/admin/stock/reports?type=usage&employeeId={$this->artist->id}&from=2026-11-01&to=2026-11-30")->json('data');
        $this->assertSame(['Makeup Service', 'Sara Alemu', $booking->booking_code], [$usage['rows'][0]['reason'], $usage['rows'][0]['employee'], $usage['rows'][0]['booking']]);
        $byCat = $this->getJson("/api/admin/stock/reports?type=by_category&categoryId=$makeup")->json('data');
        $this->assertSame(['Makeup', 'Foundation', 22], [$byCat['rows'][0]['category'], $byCat['rows'][0]['name'], (int) $byCat['rows'][0]['quantity']]);
        $this->getJson('/api/admin/stock/reports?type=employee_usage')->assertJsonPath('data.rows.0.employee', 'Sara Alemu')->assertJsonPath('data.rows.0.value', 1000);

        // Out of stock notifies both, once
        $this->as($this->manager);
        $this->postJson('/api/admin/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('Wasted'), 'items' => [['productId' => $f['id'], 'quantity' => 22]]])->assertCreated();
        $this->assertSame('wasted', \App\Models\StockMovement::latest('id')->value('type'));
        foreach ([$this->manager->user, $this->owner()] as $u) {
            $this->assertSame(1, $u->notifications()->where('type', 'stock_out_of_stock')->count(), $u->name);
        }
        $this->assertApiError($this->postJson('/api/admin/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('Cleaning'), 'items' => [['productId' => $f['id'], 'quantity' => 1]]]), 409, 'INSUFFICIENT_STOCK');
    }

    public function test_corrections_reasons_and_who_may_change_stock(): void
    {
        $this->as($this->manager);
        $p = $this->postJson('/api/admin/stock/products', ['name' => 'Hair spray', 'categoryId' => \App\Models\ProductCategory::where('name', 'Hair Products')->value('id'), 'unitId' => StockUnit::where('name', 'Bottles')->value('id'), 'purchasePrice' => 300, 'initialQuantity' => 20])
            ->assertCreated()->json('data');
        $adjust = fn (array $body) => $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", $body + ['reason' => 'Check']);

        $adjust(['type' => 'increase', 'quantity' => 3])->assertCreated()->assertJsonPath('data.quantityAfter', 23)->assertJsonPath('data.type', 'adjustment');
        $adjust(['type' => 'decrease', 'quantity' => 2])->assertCreated()->assertJsonPath('data.quantityAfter', 21);
        $adjust(['type' => 'wasted', 'quantity' => 1])->assertCreated()->assertJsonPath('data.type', 'wasted');
        $adjust(['type' => 'lost', 'quantity' => 1])->assertCreated()->assertJsonPath('data.type', 'lost');
        $adjust(['type' => 'count', 'countedQuantity' => 18])->assertCreated()->assertJsonPath('data.quantityChange', -1)->assertJsonPath('data.quantityAfter', 18);
        // the person recording is the responsible employee unless someone else is chosen
        $this->assertSame('Lidya Kebede', \App\Models\StockMovement::latest('id')->first()->employee?->full_name);
        $this->assertApiError($adjust(['type' => 'decrease', 'quantity' => 50]), 409, 'INSUFFICIENT_STOCK');
        $this->assertApiError($adjust(['type' => 'damaged', 'quantity' => 1, 'date' => '2026-11-21']), 400, 'DATE_IN_FUTURE');
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'damaged', 'quantity' => 1])->assertStatus(400); // reason required
        $this->getJson('/api/admin/stock/reports?type=damaged_wasted')->assertJsonPath('data.totals.lines', 2);
        $this->getJson('/api/admin/stock/reports?type=adjustments')->assertJsonPath('data.totals.lines', 5);

        // usage reasons are managed in the database
        $trial = $this->postJson('/api/admin/stock/usage-reasons', ['name' => 'Bridal Trial', 'movementType' => 'usage'])->assertCreated()->json('data.id');
        $this->postJson('/api/admin/stock/usage-reasons', ['name' => 'bridal trial', 'movementType' => 'usage'])->assertStatus(400);
        $this->postJson('/api/admin/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $trial, 'items' => [['productId' => $p['id'], 'quantity' => 1]]])->assertCreated()
            ->assertJsonPath('data.0.reasonLabel', 'Bridal Trial');
        $this->patchJson("/api/admin/stock/usage-reasons/$trial", ['isActive' => false])->assertOk()->assertJsonPath('data.isActive', false);
        $this->assertApiError($this->postJson('/api/admin/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $trial, 'items' => [['productId' => $p['id'], 'quantity' => 1]]]), 400, 'REASON_INVALID');
        $this->assertContains('Bridal Trial', array_column($this->getJson('/api/admin/stock/meta')->json('data.reasons'), 'name'));

        // other employees never change stock directly: they report, and the stock team approves
        $this->as($this->artist);
        foreach ([['post', '/api/admin/stock/usages'], ['post', '/api/admin/stock/purchases'], ['post', "/api/admin/stock/products/{$p['id']}/adjust"],
            ['post', '/api/admin/stock/usage-reasons'], ['get', '/api/admin/stock/movements'], ['get', '/api/admin/stock/bookings']] as [$m, $url]) {
            $this->json($m, $url, ['reason' => 'x'])->assertStatus(403);
        }
        $this->assertNotContains('Bridal Trial', array_column($this->getJson('/api/admin/me/stock/reasons')->assertOk()->json('data'), 'name'));
        $before = $this->qty($p['id']);
        $this->postJson('/api/admin/me/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('General Salon Usage'), 'items' => [['productId' => $p['id'], 'quantity' => 2]]])
            ->assertCreated()->assertJsonPath('data.0.status', 'pending');
        $this->assertSame($before, $this->qty($p['id']));
        $this->actAsReceptionist();
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'increase', 'quantity' => 5, 'reason' => 'x'])->assertStatus(403);
        $this->assertSame(User::ROLE_RECEPTIONIST, $this->receptionist()->role);
    }
}
