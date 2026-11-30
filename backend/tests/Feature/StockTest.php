<?php

namespace Tests\Feature;

use App\Models\Employee;
use App\Models\Expense;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\StockAlert;
use App\Models\StockMovement;
use App\Models\StockUnit;
use App\Models\User;
use App\Services\StockService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use LogicException;
use Tests\TestCase;

/** Stock Management. "Now" is 2026-11-20 (Addis Ababa). */
class StockTest extends TestCase
{
    private function cat(string $name = 'Makeup Products'): int
    {
        return ProductCategory::where('name', $name)->value('id');
    }

    private function unit(string $name = 'Pieces'): int
    {
        return StockUnit::where('name', $name)->value('id');
    }

    private function product(array $overrides = []): array
    {
        $this->actAsOwner();

        return $this->postJson('/api/admin/stock/products', array_merge([
            'name' => 'Foundation', 'categoryId' => $this->cat(), 'unitId' => $this->unit('Bottles'), 'purchasePrice' => 900, 'minStock' => 2, 'initialQuantity' => 0,
        ], $overrides))->assertCreated()->json('data');
    }

    private function use(int $productId, float $qty, array $extra = [])
    {
        $this->actAsOwner();

        return $this->postJson('/api/admin/stock/usages', array_merge([
            'usageDate' => '2026-11-20', 'reason' => 'makeup_service', 'items' => [['productId' => $productId, 'quantity' => $qty]],
        ], $extra));
    }

    private function employee(string $role = 'makeup_artist', string $phone = '0911555003'): Employee
    {
        $this->actAsOwner();
        $id = $this->postJson('/api/admin/employees', [
            'fullName' => 'Sara Alemu', 'phone' => $phone, 'role' => $role, 'monthlySalary' => 6000, 'startDate' => '2026-11-01',
            'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ])->assertCreated()->json('data.id');

        return Employee::findOrFail($id);
    }

    private function notificationKinds(User $user): array
    {
        return $user->notifications()->pluck('type')->all();
    }

    // 1, 2
    public function test_categories_units_and_products_are_managed_dynamically(): void
    {
        $this->actAsOwner();
        $cat = $this->postJson('/api/admin/stock/categories', ['name' => 'Nail Products'])->assertCreated()->json('data.id');
        $this->postJson('/api/admin/stock/categories', ['name' => 'Nail Products'])->assertStatus(400);
        $tubes = $this->postJson('/api/admin/stock/units', ['name' => 'Tubes', 'abbreviation' => 'tb'])->assertCreated()->json('data.id');

        $p = $this->product(['name' => 'Nail glue', 'categoryId' => $cat, 'unitId' => $tubes, 'initialQuantity' => 12, 'sellingPrice' => 150, 'expiryDate' => '2027-06-30']);
        $this->assertSame(['PRD-0001', 12, 'in_stock', 10800], [$p['sku'], $p['quantity'], $p['stockStatus'], $p['value']]);
        $first = StockMovement::where('product_id', $p['id'])->firstOrFail();
        $this->assertSame(['initial', 0.0, 12.0, 12.0], [$first->type, $first->quantity_before, $first->quantity_change, $first->quantity_after]);

        // whole numbers for counted units, decimals for kg / L
        $this->postJson('/api/admin/stock/products', ['name' => 'Half bottle', 'categoryId' => $cat, 'unitId' => $this->unit('Bottles'), 'purchasePrice' => 1, 'initialQuantity' => 2.5])
            ->assertStatus(400)->assertJsonPath('error.code', 'INVALID_QUANTITY');
        $this->product(['name' => 'Hair wax', 'categoryId' => $this->cat('Hair Products'), 'unitId' => $this->unit('Kilograms'), 'initialQuantity' => 2.5]);
        $this->assertApiError($this->postJson('/api/admin/stock/products', ['name' => 'Dup', 'sku' => 'prd-0001', 'categoryId' => $cat, 'unitId' => $tubes, 'purchasePrice' => 1]), 409, 'SKU_TAKEN');

        // quantity cannot be edited directly; a price change is kept; deactivation keeps history
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['quantity' => 999, 'purchasePrice' => 1000, 'name' => 'Nail glue pro'])->assertOk()
            ->assertJsonPath('data.quantity', 12)->assertJsonPath('data.purchasePrice', 1000)->assertJsonPath('data.name', 'Nail glue pro');
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['initialQuantity' => 5])->assertStatus(400);
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['status' => 'inactive'])->assertOk();
        $this->getJson('/api/admin/stock/products?search=nail')->assertJsonPath('meta.total', 0);
        $this->getJson('/api/admin/stock/products?search=nail&status=all')->assertJsonPath('meta.total', 1);
        $this->getJson("/api/admin/stock/products/{$p['id']}")->assertOk()->assertJsonCount(1, 'data.movements');

        // a category in use can be switched off; it then cannot take new products
        $this->patchJson("/api/admin/stock/categories/$cat", ['isActive' => false])->assertOk();
        $this->assertApiError($this->postJson('/api/admin/stock/products', ['name' => 'X', 'categoryId' => $cat, 'unitId' => $tubes, 'purchasePrice' => 1]), 400, 'CATEGORY_INVALID');
    }

    // 3, 4, 10, 14
    public function test_purchase_raises_stock_records_one_expense_and_shows_in_supplier_history(): void
    {
        $foundation = $this->product(['initialQuantity' => 1]);
        $lipstick = $this->product(['name' => 'Lipstick', 'unitId' => $this->unit(), 'purchasePrice' => 300]);
        $this->actAsOwner();
        $supplier = $this->postJson('/api/admin/stock/suppliers', ['name' => 'Beauty Import PLC', 'phone' => '0911223344', 'email' => 'sales@beauty.et', 'address' => 'Bole, Addis Ababa'])
            ->assertCreated()->json('data.id');

        $rid = (string) Str::uuid();
        $payload = ['supplierId' => $supplier, 'purchaseDate' => '2026-11-18', 'reference' => 'INV-77', 'paymentMethod' => 'cbe', 'requestId' => $rid, 'items' => [
            ['productId' => $foundation['id'], 'quantity' => 10, 'unitCost' => 950, 'batchNumber' => 'B-1', 'expiryDate' => '2027-03-01'],
            ['productId' => $lipstick['id'], 'quantity' => 24, 'unitCost' => 280],
        ]];
        $purchase = $this->postJson('/api/admin/stock/purchases', $payload)->assertCreated()
            ->assertJsonPath('data.totalCost', 16220)->assertJsonCount(2, 'data.items')->assertJsonPath('data.recordedBy', $this->owner()->name)->json('data');

        $f = Product::find($foundation['id']);
        $this->assertSame([11.0, 950.0, '2027-03-01', $supplier], [$f->quantity, $f->purchase_price, $f->expiry_date->toDateString(), $f->supplier_id], 'stock, latest cost, expiry and supplier follow the purchase');
        $this->assertSame(24.0, Product::find($lipstick['id'])->quantity);

        // the same form again → the first purchase, nothing doubled
        $this->postJson('/api/admin/stock/purchases', $payload)->assertCreated()->assertJsonPath('data.id', $purchase['id']);
        $this->assertSame(11.0, Product::find($foundation['id'])->quantity);
        $this->assertSame(1, Expense::count());
        $this->assertSame(['stock_purchase', 16220.0], [Expense::first()->category, Expense::first()->amount]);
        // the same invoice number from the same supplier is refused
        $this->assertApiError($this->postJson('/api/admin/stock/purchases', array_merge($payload, ['requestId' => (string) Str::uuid()])), 409, 'DUPLICATE_INVOICE');
        $this->assertApiError($this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-21', 'items' => [['productId' => $lipstick['id'], 'quantity' => 1, 'unitCost' => 1]]]), 400, 'DATE_IN_FUTURE');

        // supplier history and totals
        $this->getJson("/api/admin/stock/suppliers/$supplier")->assertOk()
            ->assertJsonPath('data.purchasesCount', 1)->assertJsonPath('data.totalPurchased', 16220)
            ->assertJsonPath('data.purchaseHistory.0.reference', 'INV-77')->assertJsonCount(2, 'data.productsSupplied');

        // Finance: the purchase is an expense (once); inventory value and consumption are separate figures, not expenses
        $this->use($lipstick['id'], 4)->assertCreated();
        $finance = $this->getJson('/api/admin/finance')->assertOk()->json('data');
        $this->assertEquals(16220, $finance['expenses']['month']['total']);
        $this->assertSame('Stock purchases', $finance['expenses']['month']['byCategory'][0]['label']);
        $this->assertEquals(11 * 950 + 20 * 280, $finance['stock']['inventoryValue']);
        $this->assertEquals(4 * 280, $finance['stock']['consumptionMonth']['value']);
        $this->assertEquals(16220, $finance['expenses']['month']['total'], 'usage does not add an expense');
        $this->assertEquals($this->getJson('/api/admin/finance')->json('data.periods.month.total'), $finance['periods']['month']['total'], 'revenue is untouched');
    }

    // 5, 6, 7, 8
    public function test_usage_lowers_stock_never_below_zero_and_alerts_once(): void
    {
        $p = $this->product(['minStock' => 5, 'initialQuantity' => 8]);
        $owner = $this->owner();

        $this->use($p['id'], 3)->assertCreated()->assertJsonPath('data.0.status', 'approved');
        $this->assertSame(5.0, Product::find($p['id'])->quantity);
        $this->assertSame(1, StockAlert::where('type', 'low_stock')->whereNull('resolved_at')->count());
        $this->assertContains('stock_low_stock', $this->notificationKinds($owner));

        $this->use($p['id'], 1)->assertCreated();
        $this->assertSame(1, StockAlert::where('type', 'low_stock')->count(), 'still low: no second alert');
        $this->assertSame(1, $owner->notifications()->where('type', 'stock_low_stock')->count());

        $this->assertApiError($this->use($p['id'], 10), 409, 'INSUFFICIENT_STOCK');
        $this->assertSame(4.0, Product::find($p['id'])->quantity, 'refused usage changes nothing');

        $this->use($p['id'], 4, ['reason' => 'damaged', 'notes' => 'Dropped'])->assertCreated();
        $this->assertSame(0.0, Product::find($p['id'])->quantity);
        $this->assertSame('damaged', StockMovement::latest('id')->first()->type);
        $this->assertSame(1, StockAlert::where('type', 'out_of_stock')->whereNull('resolved_at')->count());
        $this->assertSame(0, StockAlert::where('type', 'low_stock')->whereNull('resolved_at')->count());
        $this->assertContains('stock_out_of_stock', $this->notificationKinds($owner));
        $this->getJson('/api/admin/stock/overview')->assertJsonPath('data.outOfStock', 1)->assertJsonPath('data.consumptionThisMonth.count', 3)
            ->assertJsonPath('data.consumptionThisMonth.value', 8 * 900)->assertJsonPath('data.alerts.0.type', 'out_of_stock');

        // restocked: alerts close
        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'items' => [['productId' => $p['id'], 'quantity' => 20, 'unitCost' => 900]]])->assertCreated();
        $this->assertSame(0, StockAlert::whereNull('resolved_at')->count());
        $this->getJson('/api/admin/stock/overview')->assertJsonPath('data.outOfStock', 0)->assertJsonPath('data.lowStock', 0);
    }

    // 9
    public function test_expiry_alerts_once_per_product(): void
    {
        $soon = $this->product(['name' => 'Toner', 'initialQuantity' => 3, 'expiryDate' => '2026-12-05']);
        $gone = $this->product(['name' => 'Old serum', 'initialQuantity' => 1, 'expiryDate' => '2026-11-10']);
        $this->product(['name' => 'Fresh', 'initialQuantity' => 1, 'expiryDate' => '2027-05-01']);
        $this->product(['name' => 'Empty', 'initialQuantity' => 0, 'expiryDate' => '2026-11-25']);

        $stock = app(StockService::class);
        $this->assertSame(2, $stock->checkExpiries());
        $this->assertSame(0, $stock->checkExpiries(), 'no duplicate alerts');
        $this->assertTrue(StockAlert::where('product_id', $soon['id'])->where('type', 'expiring')->whereNull('resolved_at')->exists());
        $this->assertTrue(StockAlert::where('product_id', $gone['id'])->where('type', 'expired')->whereNull('resolved_at')->exists());
        $kinds = $this->notificationKinds($this->owner());
        $this->assertContains('stock_expiring', $kinds);
        $this->assertContains('stock_expired', $kinds);

        // recording the expired stock clears the alert; the expiring report lists what is left
        $this->actAsOwner();
        $this->postJson("/api/admin/stock/products/{$gone['id']}/adjust", ['type' => 'expired', 'quantity' => 1, 'reason' => 'Past date, thrown away'])->assertCreated();
        $this->assertNotNull(StockAlert::where('product_id', $gone['id'])->where('type', 'expired')->value('resolved_at'));
        $this->getJson('/api/admin/stock/reports?type=expiring')->assertOk()->assertJsonCount(1, 'data.rows')->assertJsonPath('data.rows.0.name', 'Toner');
    }

    // 11
    public function test_employee_reports_usage_and_the_owner_reviews_it(): void
    {
        $foundation = $this->product(['initialQuantity' => 5]);
        $lipstick = $this->product(['name' => 'Lipstick', 'unitId' => $this->unit(), 'purchasePrice' => 300, 'initialQuantity' => 10]);
        $powder = $this->product(['name' => 'Powder', 'unitId' => $this->unit(), 'purchasePrice' => 400, 'initialQuantity' => 3]);
        $sara = $this->employee();
        $other = $this->employee('camera_man', '0911555009');

        Sanctum::actingAs($sara->user, ['staff']);
        $list = $this->getJson('/api/admin/me/stock/products')->assertOk()->json('data');
        $this->assertArrayNotHasKey('purchasePrice', $list[0]);
        $this->assertArrayNotHasKey('quantity', $list[0]);

        $rows = $this->postJson('/api/admin/me/stock/usages', [
            'usageDate' => '2026-11-20', 'reason' => 'makeup_service', 'employeeId' => $other->id, 'notes' => 'Bridal makeup for Meron',
            'items' => [['productId' => $foundation['id'], 'quantity' => 1], ['productId' => $lipstick['id'], 'quantity' => 2], ['productId' => $powder['id'], 'quantity' => 1]],
        ])->assertCreated()->json('data');
        $this->assertCount(3, $rows);
        $this->assertSame(['pending', 'Sara Alemu'], [$rows[0]['status'], $rows[0]['employee']['name']], 'always recorded against the reporting employee');
        $this->assertSame(5.0, Product::find($foundation['id'])->quantity, 'stock waits for approval');
        $this->assertContains('stock_usage_reported', $this->notificationKinds($this->owner()));

        // employees never change stock or reach Stock Management
        foreach (['get' => '/api/admin/stock/products', 'post' => "/api/admin/stock/usages/{$rows[0]['id']}/approve"] as $m => $url) {
            $this->json($m, $url)->assertStatus(403);
        }
        $this->postJson("/api/admin/stock/products/{$foundation['id']}/adjust", ['type' => 'adjustment', 'quantity' => 5, 'reason' => 'x'])->assertStatus(403);
        $this->getJson('/api/admin/me/stock/usages')->assertOk()->assertJsonCount(3, 'data')->assertJsonMissingPath('data.0.value');

        $this->actAsOwner();
        $this->getJson('/api/admin/stock/usages?status=pending')->assertJsonPath('meta.pending', 3);
        $this->postJson("/api/admin/stock/usages/{$rows[0]['id']}/approve")->assertOk()->assertJsonPath('data.status', 'approved');
        $this->assertApiError($this->postJson("/api/admin/stock/usages/{$rows[0]['id']}/approve"), 409, 'USAGE_NOT_PENDING');
        $this->postJson("/api/admin/stock/usages/{$rows[1]['id']}/approve")->assertOk();
        $this->postJson("/api/admin/stock/usages/{$rows[2]['id']}/reject", ['reason' => 'Powder was not used for this client'])->assertOk()->assertJsonPath('data.status', 'rejected');
        $this->assertSame([4.0, 8.0, 3.0], [Product::find($foundation['id'])->quantity, Product::find($lipstick['id'])->quantity, Product::find($powder['id'])->quantity]);
        $this->assertSame($sara->id, StockMovement::where('product_id', $foundation['id'])->latest('id')->value('employee_id'));
        $this->assertContains('stock_usage_reviewed', $this->notificationKinds($sara->user));

        $report = $this->getJson('/api/admin/stock/reports?type=employee_usage')->assertOk()->json('data');
        $this->assertSame('Sara Alemu', $report['rows'][0]['employee']);
        $this->assertEquals(900 + 600, $report['rows'][0]['value']);
        $this->getJson("/api/admin/stock/reports?type=usage&employeeId={$sara->id}")->assertJsonCount(2, 'data.rows');
    }

    // 12, 15
    public function test_adjustments_reversals_and_history_are_never_rewritten(): void
    {
        $p = $this->product(['initialQuantity' => 10]);
        $this->actAsOwner();
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'adjustment', 'countedQuantity' => 7, 'reason' => 'Monthly count'])->assertCreated()
            ->assertJsonPath('data.quantityBefore', 10)->assertJsonPath('data.quantityChange', -3)->assertJsonPath('data.quantityAfter', 7);
        $this->assertApiError($this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'adjustment', 'countedQuantity' => 7, 'reason' => 'Again']), 400, 'NOTHING_CHANGED');
        $this->assertApiError($this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'return', 'quantity' => 2, 'reason' => '']), 400, 'VALIDATION_ERROR');
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'return', 'quantity' => 2, 'reason' => 'Wrong shade sent back'])->assertCreated()->assertJsonPath('data.quantityAfter', 5);

        $purchase = $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'items' => [['productId' => $p['id'], 'quantity' => 6, 'unitCost' => 1000]]])->assertCreated()->json('data');
        $mv = StockMovement::where('type', 'purchase')->firstOrFail();
        $this->postJson("/api/admin/stock/movements/{$mv->id}/reverse", ['reason' => 'Entered twice'])->assertCreated()
            ->assertJsonPath('data.type', 'reversal')->assertJsonPath('data.quantityChange', -6)->assertJsonPath('data.quantityAfter', 5);
        $this->assertApiError($this->postJson("/api/admin/stock/movements/{$mv->id}/reverse", ['reason' => 'Again']), 409, 'ALREADY_REVERSED');
        $this->assertEquals(0, Expense::sum('amount'), 'the reversed purchase is taken back out of expenses');
        $this->assertSame(2, Expense::count());

        $history = $this->getJson("/api/admin/stock/movements?productId={$p['id']}")->assertOk()->json('data');
        $this->assertSame(['reversal', 'purchase', 'return', 'adjustment', 'initial'], array_column($history, 'type'));
        $this->assertTrue($history[1]['reversed']);
        foreach ($history as $h) {
            $this->assertEquals($h['quantityBefore'] + $h['quantityChange'], $h['quantityAfter']);
            $this->assertSame($this->owner()->name, $h['user']);
        }

        $this->expectException(LogicException::class);
        StockMovement::first()->update(['quantity_change' => 100]);
    }

    // 13
    public function test_stock_cannot_be_driven_negative_by_racing_requests(): void
    {
        $p = $this->product(['initialQuantity' => 3]);
        $rid = (string) Str::uuid();

        // a double-submitted usage report is saved once
        $this->use($p['id'], 2, ['requestId' => $rid])->assertCreated();
        $this->use($p['id'], 2, ['requestId' => $rid])->assertCreated();
        $this->assertSame(1.0, Product::find($p['id'])->quantity);
        // the second of two operations that together need more than the stock is refused under the row lock
        $this->assertApiError($this->use($p['id'], 2), 409, 'INSUFFICIENT_STOCK');

        // and the database itself refuses a negative balance
        $this->expectException(\Illuminate\Database\QueryException::class);
        DB::table('products')->where('id', $p['id'])->update(['quantity' => -1]);
    }

    // 15
    public function test_only_the_owner_manages_stock_and_reports_export(): void
    {
        $p = $this->product(['initialQuantity' => 2]);
        $this->actAsReceptionist();
        foreach (['/api/admin/stock/overview', '/api/admin/stock/products', '/api/admin/stock/purchases', '/api/admin/stock/suppliers', '/api/admin/stock/movements', '/api/admin/stock/reports?type=inventory'] as $url) {
            $this->assertApiError($this->getJson($url), 403, 'FORBIDDEN');
        }
        $this->assertApiError($this->postJson('/api/admin/stock/usages', ['usageDate' => '2026-11-20', 'reason' => 'general', 'items' => [['productId' => $p['id'], 'quantity' => 1]]]), 403, 'FORBIDDEN');

        $this->actAsOwner();
        foreach (['inventory', 'low_stock', 'out_of_stock', 'purchases', 'usage', 'employee_usage', 'supplier_purchases', 'expiring', 'valuation'] as $type) {
            $this->getJson("/api/admin/stock/reports?type=$type")->assertOk()->assertJsonStructure(['data' => ['title', 'columns', 'rows', 'totals']]);
        }
        $this->getJson('/api/admin/stock/reports?type=valuation')->assertJsonPath('data.totals.value', 1800);
        $csv = $this->get('/api/admin/stock/reports?type=inventory&export=csv')->assertOk()->assertHeader('Content-Type', 'text/csv; charset=utf-8')->streamedContent();
        $this->assertStringContainsString('Code,Product,Category', $csv);
        $this->assertStringContainsString('Foundation', $csv);
    }
}
