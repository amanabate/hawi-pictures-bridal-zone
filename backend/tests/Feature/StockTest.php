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
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use LogicException;
use Tests\TestCase;

/** Stock Management. "Now" is 2026-11-20 (Addis Ababa). */
class StockTest extends TestCase
{
    private function reason(string $name): int
    {
        return \App\Models\StockUsageReason::where('name', $name)->value('id');
    }

    private function cat(string $name = 'Makeup Products'): int
    {
        return ProductCategory::where('name', $name)->value('id');
    }

    private function unit(string $name = 'Pieces'): int
    {
        return StockUnit::where('name', $name)->value('id');
    }

    /** The New Product form: name, unit, purchase price, initial quantity, description (+ the category it was opened from). */
    private function product(array $overrides = []): array
    {
        $this->actAsOwner();

        return $this->postJson('/api/admin/stock/products', array_merge([
            'name' => 'Foundation', 'categoryId' => $this->cat(), 'unitId' => $this->unit('Bottles'), 'purchasePrice' => 900, 'initialQuantity' => 0,
        ], $overrides))->assertCreated()->json('data');
    }

    private function use(int $productId, float $qty, array $extra = [])
    {
        $this->actAsOwner();

        return $this->postJson('/api/admin/stock/usages', array_merge([
            'usageDate' => '2026-11-20', 'reasonId' => $this->reason('General Salon Usage'), 'items' => [['productId' => $productId, 'quantity' => $qty]],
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

    public function test_category_workflow_and_simple_product_creation(): void
    {
        $this->actAsOwner();

        // Categories: add, refuse a duplicate, edit, list with their figures
        $nails = $this->postJson('/api/admin/stock/categories', ['name' => 'Nail Products', 'description' => 'Polish, glue, files'])->assertCreated()
            ->assertJsonPath('data.name', 'Nail Products')->assertJsonPath('data.activeProducts', 0)->json('data.id');
        $this->postJson('/api/admin/stock/categories', ['name' => 'nail products'])->assertStatus(400);
        $this->patchJson("/api/admin/stock/categories/$nails", ['name' => 'Nail Care', 'description' => null])->assertOk()
            ->assertJsonPath('data.name', 'Nail Care')->assertJsonPath('data.description', null);
        $this->assertContains('Nail Care', array_column($this->getJson('/api/admin/stock/categories')->assertOk()->json('data'), 'name'));

        // New Product in the opened category: only name, unit, purchase price, initial quantity, description
        $p = $this->postJson('/api/admin/stock/products', [
            'name' => 'Nail glue', 'categoryId' => $nails, 'unitId' => $this->unit(), 'purchasePrice' => 150, 'initialQuantity' => 12, 'description' => 'Strong hold',
            // removed fields are not accepted any more
            'sku' => 'X-1', 'sellingPrice' => 300, 'minStock' => 5, 'supplierId' => 1, 'expiryDate' => '2027-01-01',
        ])->assertCreated()->json('data');
        $this->assertSame(['Nail glue', 'Nail Care', 'Pieces', 150, 12, 'in_stock', 1800, 'Strong hold', null],
            [$p['name'], $p['category']['name'], $p['unit']['name'], $p['purchasePrice'], $p['quantity'], $p['stockStatus'], $p['value'], $p['description'], $p['expiryDate']]);
        foreach (['sku', 'sellingPrice', 'minStock', 'supplier'] as $gone) {
            $this->assertArrayNotHasKey($gone, $p);
        }
        foreach (['sku', 'selling_price', 'min_stock', 'supplier_id'] as $column) {
            $this->assertFalse(Schema::hasColumn('products', $column), "$column was removed");
        }
        $this->assertFalse(Schema::hasTable('suppliers'));
        $first = StockMovement::where('product_id', $p['id'])->firstOrFail();
        $this->assertSame(['initial', 0.0, 12.0, 12.0], [$first->type, $first->quantity_before, $first->quantity_change, $first->quantity_after]);

        // the category now shows its product, count and value
        $row = collect($this->getJson('/api/admin/stock/categories')->json('data'))->firstWhere('id', $nails);
        $this->assertSame([1, 1, 0, 1800.0], [$row['products'], $row['activeProducts'], $row['outOfStock'], (float) $row['value']]);
        $this->getJson("/api/admin/stock/products?categoryId=$nails")->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.name', 'Nail glue');

        // rules: name required; same name twice in one category refused, fine in another; whole numbers for counted units
        $this->postJson('/api/admin/stock/products', ['categoryId' => $nails, 'unitId' => $this->unit(), 'purchasePrice' => 1])->assertStatus(400);
        $this->assertApiError($this->postJson('/api/admin/stock/products', ['name' => ' nail GLUE ', 'categoryId' => $nails, 'unitId' => $this->unit(), 'purchasePrice' => 1]), 409, 'PRODUCT_EXISTS');
        $this->product(['name' => 'Nail glue', 'categoryId' => $this->cat('General Salon Supplies'), 'unitId' => $this->unit()]);
        $this->assertApiError($this->postJson('/api/admin/stock/products', ['name' => 'Half bottle', 'categoryId' => $nails, 'unitId' => $this->unit('Bottles'), 'purchasePrice' => 1, 'initialQuantity' => 2.5]), 400, 'INVALID_QUANTITY');
        $this->product(['name' => 'Hair wax', 'categoryId' => $this->cat('Hair Products'), 'unitId' => $this->unit('Kilograms'), 'initialQuantity' => 2.5]);

        // edit: quantity is never set directly; name, price, category and description can change
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['quantity' => 999, 'purchasePrice' => 160, 'name' => 'Nail glue pro'])->assertOk()
            ->assertJsonPath('data.quantity', 12)->assertJsonPath('data.purchasePrice', 160)->assertJsonPath('data.name', 'Nail glue pro');
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['initialQuantity' => 5])->assertStatus(400);
        $this->patchJson("/api/admin/stock/products/{$p['id']}", ['status' => 'inactive'])->assertOk();
        $this->getJson("/api/admin/stock/products?categoryId=$nails")->assertJsonPath('meta.total', 0);
        $this->getJson("/api/admin/stock/products?categoryId=$nails&status=all")->assertJsonPath('meta.total', 1);

        // a switched-off category takes no new products
        $this->patchJson("/api/admin/stock/categories/$nails", ['isActive' => false])->assertOk()->assertJsonPath('data.isActive', false);
        $this->assertApiError($this->postJson('/api/admin/stock/products', ['name' => 'X', 'categoryId' => $nails, 'unitId' => $this->unit(), 'purchasePrice' => 1]), 400, 'CATEGORY_INVALID');
    }

    public function test_purchase_raises_stock_and_records_one_expense(): void
    {
        $foundation = $this->product(['initialQuantity' => 1]);
        $lipstick = $this->product(['name' => 'Lipstick', 'unitId' => $this->unit(), 'purchasePrice' => 300]);
        $this->actAsOwner();

        $rid = (string) Str::uuid();
        $payload = ['purchaseDate' => '2026-11-18', 'reference' => 'INV-77', 'paymentMethod' => 'cbe', 'requestId' => $rid, 'items' => [
            ['productId' => $foundation['id'], 'quantity' => 10, 'unitCost' => 950, 'batchNumber' => 'B-1', 'expiryDate' => '2027-03-01'],
            ['productId' => $lipstick['id'], 'quantity' => 24, 'unitCost' => 280],
        ]];
        $purchase = $this->postJson('/api/admin/stock/purchases', $payload)->assertCreated()
            ->assertJsonPath('data.totalCost', 16220)->assertJsonCount(2, 'data.items')->assertJsonMissingPath('data.supplier')->json('data');

        $f = Product::find($foundation['id']);
        $this->assertSame([11.0, 950.0, '2027-03-01'], [$f->quantity, $f->purchase_price, $f->expiry_date->toDateString()], 'stock, latest cost and batch expiry follow the purchase');

        // the same form again → the first purchase, nothing doubled; the same invoice number is refused
        $this->postJson('/api/admin/stock/purchases', $payload)->assertCreated()->assertJsonPath('data.id', $purchase['id']);
        $this->assertSame(11.0, Product::find($foundation['id'])->quantity);
        $this->assertSame(1, Expense::count());
        $this->assertApiError($this->postJson('/api/admin/stock/purchases', array_merge($payload, ['requestId' => (string) Str::uuid(), 'reference' => 'inv-77'])), 409, 'DUPLICATE_INVOICE');
        $this->assertApiError($this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-21', 'items' => [['productId' => $lipstick['id'], 'quantity' => 1, 'unitCost' => 1]]]), 400, 'DATE_IN_FUTURE');

        // Finance: the purchase is one expense; inventory value and consumption are separate figures
        $this->use($lipstick['id'], 4)->assertCreated();
        $finance = $this->getJson('/api/admin/finance')->assertOk()->json('data');
        $this->assertEquals(16220, $finance['expenses']['month']['total']);
        $this->assertSame('Stock purchases', $finance['expenses']['month']['byCategory'][0]['label']);
        $this->assertEquals(11 * 950 + 20 * 280, $finance['stock']['inventoryValue']);
        $this->assertEquals(4 * 280, $finance['stock']['consumptionMonth']['value']);
    }

    public function test_usage_lowers_stock_never_below_zero_and_alerts_when_low_and_out(): void
    {
        $p = $this->product(['initialQuantity' => 8]);
        $owner = $this->owner();

        $this->use($p['id'], 2)->assertCreated()->assertJsonPath('data.0.status', 'approved');
        $this->assertSame(0, StockAlert::count(), '6 left is above the low-stock level (5)');
        $this->use($p['id'], 1)->assertCreated();
        $this->assertSame(5.0, Product::find($p['id'])->quantity);
        $this->assertSame(1, StockAlert::where('type', 'low_stock')->whereNull('resolved_at')->count());
        $this->assertSame(1, $owner->notifications()->where('type', 'stock_low_stock')->count());
        $this->use($p['id'], 0)->assertStatus(400); // a zero quantity is refused

        $this->assertApiError($this->use($p['id'], 10), 409, 'INSUFFICIENT_STOCK');
        $this->assertSame(5.0, Product::find($p['id'])->quantity, 'refused usage changes nothing');

        $this->use($p['id'], 5, ['reasonId' => $this->reason('Damaged'), 'notes' => 'Dropped'])->assertCreated();
        $this->assertSame(0.0, Product::find($p['id'])->quantity);
        $this->assertSame('damaged', StockMovement::latest('id')->first()->type);
        $this->assertSame(1, StockAlert::where('type', 'out_of_stock')->whereNull('resolved_at')->count());
        $this->assertSame(0, StockAlert::where('type', 'low_stock')->whereNull('resolved_at')->count(), 'out of stock replaces low stock');
        $this->assertSame(1, $owner->notifications()->where('type', 'stock_out_of_stock')->count());
        $this->getJson('/api/admin/stock/overview')->assertJsonPath('data.outOfStock', 1)->assertJsonPath('data.lowStock', 0)
            ->assertJsonPath('data.consumptionThisMonth.value', 8 * 900)->assertJsonPath('data.alerts.0.type', 'out_of_stock');

        // restocked: the alert closes
        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'items' => [['productId' => $p['id'], 'quantity' => 20, 'unitCost' => 900]]])->assertCreated();
        $this->assertSame(0, StockAlert::whereNull('resolved_at')->count());
    }

    public function test_expiry_alerts_come_from_purchase_batches(): void
    {
        $soon = $this->product(['name' => 'Toner']);
        $gone = $this->product(['name' => 'Old serum']);
        $fresh = $this->product(['name' => 'Fresh']);
        $this->actAsOwner();
        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-01', 'items' => [
            ['productId' => $soon['id'], 'quantity' => 3, 'unitCost' => 100, 'expiryDate' => '2026-12-05'],
            ['productId' => $gone['id'], 'quantity' => 1, 'unitCost' => 100, 'expiryDate' => '2026-11-10'],
            ['productId' => $fresh['id'], 'quantity' => 1, 'unitCost' => 100, 'expiryDate' => '2027-05-01'],
        ]])->assertCreated();

        $stock = app(StockService::class);
        $this->assertSame(2, $stock->checkExpiries());
        $this->assertSame(0, $stock->checkExpiries(), 'no duplicate alerts');
        $this->assertTrue(StockAlert::where('product_id', $soon['id'])->where('type', 'expiring')->whereNull('resolved_at')->exists());
        $this->assertTrue(StockAlert::where('product_id', $gone['id'])->where('type', 'expired')->whereNull('resolved_at')->exists());
        $this->assertContains('stock_expiring', $this->notificationKinds($this->owner()));

        $this->postJson("/api/admin/stock/products/{$gone['id']}/adjust", ['type' => 'expired', 'quantity' => 1, 'reason' => 'Past date, thrown away'])->assertCreated();
        $this->assertNotNull(StockAlert::where('product_id', $gone['id'])->where('type', 'expired')->value('resolved_at'));
        $this->getJson('/api/admin/stock/reports?type=expiring')->assertOk()->assertJsonCount(1, 'data.rows')->assertJsonPath('data.rows.0.name', 'Toner');
    }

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
            'usageDate' => '2026-11-20', 'reasonId' => $this->reason('General Salon Usage'), 'employeeId' => $other->id, 'notes' => 'Bridal makeup for Meron',
            'items' => [['productId' => $foundation['id'], 'quantity' => 1], ['productId' => $lipstick['id'], 'quantity' => 2], ['productId' => $powder['id'], 'quantity' => 1]],
        ])->assertCreated()->json('data');
        $this->assertSame(['pending', 'Sara Alemu'], [$rows[0]['status'], $rows[0]['employee']['name']], 'always recorded against the reporting employee');
        $this->assertSame(5.0, Product::find($foundation['id'])->quantity, 'stock waits for approval');

        $this->json('get', '/api/admin/stock/products')->assertStatus(403);
        $this->postJson("/api/admin/stock/usages/{$rows[0]['id']}/approve")->assertStatus(403);

        $this->actAsOwner();
        $this->postJson("/api/admin/stock/usages/{$rows[0]['id']}/approve")->assertOk()->assertJsonPath('data.status', 'approved');
        $this->assertApiError($this->postJson("/api/admin/stock/usages/{$rows[0]['id']}/approve"), 409, 'USAGE_NOT_PENDING');
        $this->postJson("/api/admin/stock/usages/{$rows[1]['id']}/approve")->assertOk();
        $this->postJson("/api/admin/stock/usages/{$rows[2]['id']}/reject", ['reason' => 'Not used for this client'])->assertOk()->assertJsonPath('data.status', 'rejected');
        $this->assertSame([4.0, 8.0, 3.0], [Product::find($foundation['id'])->quantity, Product::find($lipstick['id'])->quantity, Product::find($powder['id'])->quantity]);
        $this->assertContains('stock_usage_reviewed', $this->notificationKinds($sara->user));

        $report = $this->getJson('/api/admin/stock/reports?type=employee_usage')->assertOk()->json('data');
        $this->assertSame('Sara Alemu', $report['rows'][0]['employee']);
        $this->assertEquals(900 + 600, $report['rows'][0]['value']);
    }

    public function test_adjustments_reversals_and_history_are_never_rewritten(): void
    {
        $p = $this->product(['initialQuantity' => 10]);
        $this->actAsOwner();
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'count', 'countedQuantity' => 7, 'reason' => 'Monthly count'])->assertCreated()
            ->assertJsonPath('data.quantityBefore', 10)->assertJsonPath('data.quantityChange', -3)->assertJsonPath('data.quantityAfter', 7);
        $this->assertApiError($this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'count', 'countedQuantity' => 7, 'reason' => 'Again']), 400, 'NOTHING_CHANGED');
        $this->postJson("/api/admin/stock/products/{$p['id']}/adjust", ['type' => 'return', 'quantity' => 2, 'reason' => 'Wrong shade sent back'])->assertCreated()->assertJsonPath('data.quantityAfter', 5);

        $this->postJson('/api/admin/stock/purchases', ['purchaseDate' => '2026-11-20', 'items' => [['productId' => $p['id'], 'quantity' => 6, 'unitCost' => 1000]]])->assertCreated();
        $mv = StockMovement::where('type', 'purchase')->firstOrFail();
        $this->postJson("/api/admin/stock/movements/{$mv->id}/reverse", ['reason' => 'Entered twice'])->assertCreated()
            ->assertJsonPath('data.type', 'reversal')->assertJsonPath('data.quantityAfter', 5);
        $this->assertApiError($this->postJson("/api/admin/stock/movements/{$mv->id}/reverse", ['reason' => 'Again']), 409, 'ALREADY_REVERSED');
        $this->assertEquals(0, Expense::sum('amount'), 'the reversed purchase is taken back out of expenses');

        $history = $this->getJson("/api/admin/stock/movements?productId={$p['id']}")->assertOk()->json('data');
        $this->assertSame(['reversal', 'purchase', 'return', 'adjustment', 'initial'], array_column($history, 'type'));
        foreach ($history as $h) {
            $this->assertEquals($h['quantityBefore'] + $h['quantityChange'], $h['quantityAfter']);
        }

        $this->expectException(LogicException::class);
        StockMovement::first()->update(['quantity_change' => 100]);
    }

    public function test_stock_cannot_be_driven_negative_by_racing_requests(): void
    {
        $p = $this->product(['initialQuantity' => 3]);
        $rid = (string) Str::uuid();
        $this->use($p['id'], 2, ['requestId' => $rid])->assertCreated();
        $this->use($p['id'], 2, ['requestId' => $rid])->assertCreated();
        $this->assertSame(1.0, Product::find($p['id'])->quantity);
        $this->assertApiError($this->use($p['id'], 2), 409, 'INSUFFICIENT_STOCK');

        $this->expectException(\Illuminate\Database\QueryException::class);
        DB::table('products')->where('id', $p['id'])->update(['quantity' => -1]);
    }

    public function test_only_the_owner_manages_stock_and_suppliers_are_gone(): void
    {
        $p = $this->product(['initialQuantity' => 2]);
        $this->actAsReceptionist();
        foreach (['/api/admin/stock/overview', '/api/admin/stock/categories', '/api/admin/stock/products', '/api/admin/stock/purchases', '/api/admin/stock/movements', '/api/admin/stock/reports?type=inventory'] as $url) {
            $this->assertApiError($this->getJson($url), 403, 'FORBIDDEN');
        }
        $this->assertApiError($this->postJson('/api/admin/stock/categories', ['name' => 'X']), 403, 'FORBIDDEN');

        $this->actAsOwner();
        $this->getJson('/api/admin/stock/suppliers')->assertStatus(404);
        $this->getJson('/api/admin/stock/reports?type=supplier_purchases')->assertStatus(400);
        foreach (['inventory', 'low_stock', 'out_of_stock', 'purchases', 'usage', 'employee_usage', 'expiring', 'valuation'] as $type) {
            $this->getJson("/api/admin/stock/reports?type=$type")->assertOk()->assertJsonStructure(['data' => ['title', 'columns', 'rows', 'totals']]);
        }
        $this->getJson('/api/admin/stock/reports?type=valuation')->assertJsonPath('data.totals.value', 1800);
        $keys = array_column($this->getJson('/api/admin/stock/reports?type=inventory')->json('data.columns'), 'key');
        $this->assertSame([], array_intersect($keys, ['sku', 'supplier', 'minStock', 'sellingPrice']));
        $csv = $this->get('/api/admin/stock/reports?type=inventory&export=csv')->assertOk()->streamedContent();
        $this->assertStringContainsString('Product,Category', $csv);
        $this->assertStringContainsString($p['name'], $csv);
    }
}
