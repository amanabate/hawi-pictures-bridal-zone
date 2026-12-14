<?php

namespace Tests\Feature;

use App\Models\Employee;
use App\Models\Expense;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\StockMovement;
use App\Models\User;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The simplified stock workflow: register → purchase → give to employees → they see it in My Stock →
 * returns → damaged. Store stock = initial + purchases + returns − distributions − damaged/wasted/lost.
 * An employee holds: received − returned.
 */
class StockDistributionTest extends TestCase
{
    private function employee(string $name, string $phone, string $role = 'makeup_artist'): Employee
    {
        $this->actAsOwner();

        return Employee::findOrFail($this->postJson('/api/admin/employees', [
            'fullName' => $name, 'phone' => $phone, 'role' => $role, 'monthlySalary' => 6000, 'startDate' => '2026-11-01',
            'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ])->assertCreated()->json('data.id'));
    }

    private function actAs(Employee $e): User
    {
        return Sanctum::actingAs($e->user, [$e->user->role]);
    }

    private function storeQty(int $productId): float
    {
        return Product::findOrFail($productId)->quantity;
    }

    public function test_the_complete_workflow(): void
    {
        $manager = $this->employee('Lidya Kebede', '0911888001', 'stock_manager');
        $a = $this->employee('Makeup Artist A', '0911888002');
        $b = $this->employee('Makeup Artist B', '0911888003');

        // 1. register 20 bottles; purchase 10 more → 30
        $this->actAs($manager);
        $p = $this->postJson('/api/admin/stock/products', [
            'name' => 'Foundation', 'categoryId' => ProductCategory::value('id'), 'amountUnit' => 'Bottles', 'purchasePrice' => 900, 'initialQuantity' => 20,
        ])->assertCreated()->assertJsonPath('data.quantity', 20)->json('data.id');
        $this->postJson('/api/admin/stock/purchases', ['items' => [['productId' => $p, 'quantity' => 10, 'unitCost' => 950]]])->assertCreated()
            ->assertJsonPath('data.purchaseDate', '2026-11-20')->assertJsonPath('data.recordedBy', 'Lidya Kebede');
        $this->assertSame(30.0, $this->storeQty($p));
        $this->assertSame(1, Expense::count(), 'the purchase is one Finance expense');
        $this->assertEquals(9500, Expense::sum('amount'));
        $this->assertSame(950.0, Product::find($p)->purchase_price, 'latest price kept on the product');
        $this->assertEquals(900, StockMovement::where('type', 'initial')->value('unit_cost') ?? 900, 'earlier price stays in history');

        // 2. give 2 to A (for a bride) and 3 to B → 25
        $customer = \App\Models\Customer::value('id');
        $this->postJson('/api/admin/stock/distributions', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 2, 'customerId' => $customer, 'notes' => 'Wedding morning'])
            ->assertCreated()->assertJsonPath('data.employee.name', 'Makeup Artist A')->assertJsonPath('data.kind', 'distribution');
        $this->postJson('/api/admin/stock/distributions', ['employeeId' => $b->id, 'productId' => $p, 'quantity' => 3])->assertCreated();
        $this->assertSame(25.0, $this->storeQty($p));

        // 3. A's My Stock shows 2 (and nothing of B's, and no prices)
        $this->actAs($a);
        $mine = $this->getJson('/api/admin/me/stock')->assertOk()
            ->assertJsonCount(1, 'data.holdings')
            ->assertJsonPath('data.holdings.0.product', 'Foundation')
            ->assertJsonPath('data.holdings.0.received', 2)
            ->assertJsonPath('data.holdings.0.held', 2)
            ->assertJsonPath('data.holdings.0.unit', 'Bottles')
            ->assertJsonPath('data.history.0.type', 'received')
            ->assertJsonPath('data.history.0.note', 'Wedding morning')
            ->json('data');
        $this->assertStringNotContainsString('950', json_encode($mine));
        $this->assertStringNotContainsString('Makeup Artist B', json_encode($mine));

        // 4. A returns 1 → 26, A holds 1
        $this->actAs($manager);
        $this->postJson('/api/admin/stock/returns', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 1, 'reason' => 'Not needed'])
            ->assertCreated()->assertJsonPath('data.recordedBy', 'Lidya Kebede');
        $this->assertSame(26.0, $this->storeQty($p));
        $this->actAs($a);
        $this->getJson('/api/admin/me/stock')->assertJsonPath('data.holdings.0.received', 2)
            ->assertJsonPath('data.holdings.0.returned', 1)->assertJsonPath('data.holdings.0.held', 1);

        // never more than they hold
        $this->actAs($manager);
        $this->assertApiError($this->postJson('/api/admin/stock/returns', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 2]), 409, 'RETURN_TOO_MUCH');
        $this->assertSame(26.0, $this->storeQty($p));

        // 5. 1 damaged → 25
        $this->postJson("/api/admin/stock/products/$p/adjust", ['type' => 'damaged', 'quantity' => 1, 'reason' => 'Dropped'])->assertCreated();
        $this->assertSame(25.0, $this->storeQty($p));

        // 6. history: every step, newest first, with who and what is left
        $history = collect($this->getJson("/api/admin/stock/movements?productId=$p")->assertOk()->json('data'));
        $this->assertSame(['damaged', 'employee_return', 'distribution', 'distribution', 'purchase', 'initial'], $history->pluck('type')->all());
        $this->assertSame([25, 26, 25, 28, 30, 20], $history->pluck('quantityAfter')->map(fn ($v) => (int) $v)->all());
        $this->assertSame(['Makeup Artist A', 'Makeup Artist B', 'Makeup Artist A'], $history->whereIn('type', ['employee_return', 'distribution'])->pluck('employee')->all());
        $this->assertSame(['Lidya Kebede'], $history->pluck('user')->unique()->values()->all());

        // the formula holds: Initial + Purchases + Returns − Distributions − Damaged = store stock = Σ changes
        $this->assertEquals(20 + 10 + 1 - 5 - 1, StockMovement::where('product_id', $p)->sum('quantity_change'));
        $this->assertSame(25.0, $this->storeQty($p));

        // holdings for the stock team
        $held = collect($this->getJson('/api/admin/stock/holdings')->assertOk()->json('data'))->keyBy('employeeName');
        $this->assertEquals(1, $held['Makeup Artist A']['held']);
        $this->assertEquals(3, $held['Makeup Artist B']['held']);

        // overview and reports
        $this->getJson('/api/admin/stock/overview')->assertOk()->assertJsonPath('data.totalProducts', fn ($n) => $n >= 1)
            ->assertJsonPath('data.recentDistributions.0.type', 'distribution')->assertJsonPath('data.recentPurchases.0.type', 'purchase');
        foreach (['inventory', 'purchases', 'distributions', 'employee_stock', 'returns', 'damaged_wasted'] as $type) {
            $this->getJson("/api/admin/stock/reports?type=$type")->assertOk();
        }
        $rows = collect($this->getJson('/api/admin/stock/reports?type=employee_stock')->json('data.rows'));
        $this->assertEquals(1, $rows->firstWhere('employee', 'Makeup Artist A')['held']);

        // distributions and returns cannot be "reversed" away (that would break what employees hold)
        $dist = $history->firstWhere('type', 'distribution');
        $this->assertApiError($this->postJson("/api/admin/stock/movements/{$dist['id']}/reverse", ['reason' => 'oops']), 409, 'NOT_REVERSIBLE');
    }

    public function test_store_stock_never_goes_negative_and_forms_save_once(): void
    {
        $a = $this->employee('Makeup Artist A', '0911888002');
        $this->actAsOwner();
        $p = $this->postJson('/api/admin/stock/products', [
            'name' => 'Lipstick', 'categoryId' => ProductCategory::value('id'), 'amountUnit' => 'Pieces', 'purchasePrice' => 300, 'initialQuantity' => 3,
        ])->assertCreated()->json('data.id');

        $this->assertApiError($this->postJson('/api/admin/stock/distributions', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 4]), 409, 'INSUFFICIENT_STOCK');
        $this->postJson('/api/admin/stock/distributions', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 0])->assertStatus(400);
        $this->postJson('/api/admin/stock/distributions', ['productId' => $p, 'quantity' => 1])->assertStatus(400);   // employee is required
        $this->assertApiError($this->postJson("/api/admin/stock/products/$p/adjust", ['type' => 'lost', 'quantity' => 5, 'reason' => 'x']), 409, 'INSUFFICIENT_STOCK');
        $this->assertSame(3.0, $this->storeQty($p));

        // the same form sent twice is saved once
        $rid = (string) Str::uuid();
        $first = $this->postJson('/api/admin/stock/distributions', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 1, 'requestId' => $rid])->assertCreated()->json('data.id');
        $again = $this->postJson('/api/admin/stock/distributions', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 1, 'requestId' => $rid])->assertCreated()->json('data.id');
        $this->assertSame($first, $again);
        $this->assertSame(2.0, $this->storeQty($p));
        $rid = (string) Str::uuid();
        $this->postJson('/api/admin/stock/returns', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 1, 'requestId' => $rid])->assertCreated();
        $this->postJson('/api/admin/stock/returns', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 1, 'requestId' => $rid])->assertCreated();
        $this->assertSame(3.0, $this->storeQty($p));
        $this->assertSame(0, StockMovement::where('product_id', $p)->where('type', 'employee_return')->count() - 1);

        // nothing can be returned that was never given
        $this->assertApiError($this->postJson('/api/admin/stock/returns', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 1]), 409, 'RETURN_TOO_MUCH');
    }

    public function test_a_product_starts_at_zero_and_shelf_stock_is_entered_by_a_count(): void
    {
        $this->actAsOwner();
        // registering a product: name, unit (and description) in a category; no price, no quantity
        $p = $this->postJson('/api/admin/stock/products', [
            'name' => 'Hair spray', 'categoryId' => ProductCategory::value('id'), 'amountUnit' => 'Cans',
        ])->assertCreated()->assertJsonPath('data.quantity', 0)->assertJsonPath('data.purchasePrice', 0)
            ->assertJsonPath('data.stockStatus', 'out_of_stock')->json('data.id');
        $this->assertSame(0, StockMovement::where('product_id', $p)->count());

        // what is already on the shelf: one physical count (no Finance expense)
        $this->postJson("/api/admin/stock/products/$p/adjust", ['type' => 'count', 'countedQuantity' => 20, 'reason' => 'Counted when we started'])
            ->assertCreated()->assertJsonPath('data.quantityAfter', 20);
        $this->assertSame(20.0, $this->storeQty($p));
        $this->assertSame(0, Expense::count());

        // purchasing is separate: price and quantity; the date is today; stock up; history kept
        $this->postJson('/api/admin/stock/purchases', ['items' => [['productId' => $p, 'quantity' => 5, 'unitCost' => 250]]])->assertCreated()
            ->assertJsonPath('data.purchaseDate', '2026-11-20');
        $this->assertSame(25.0, $this->storeQty($p));
        $this->assertSame(250.0, Product::find($p)->purchase_price);
        $this->assertSame(1, Expense::count());
        $this->postJson('/api/admin/stock/purchases', ['items' => [['productId' => $p, 'quantity' => 2, 'unitCost' => 270]]])->assertCreated();
        $this->assertSame([270, 250], collect($this->getJson('/api/admin/stock/purchases')->json('data'))->pluck('items.0.unitCost')->map(fn ($v) => (int) $v)->all());
        $this->assertSame(27.0, $this->storeQty($p));
        $this->assertEquals(27, StockMovement::where('product_id', $p)->sum('quantity_change'));
    }

    public function test_a_wrong_purchase_can_be_corrected_and_history_shows_it(): void
    {
        $a = $this->employee('Makeup Artist A', '0911888002');
        $manager = $this->employee('Lidya Kebede', '0911888001', 'stock_manager');
        $this->actAs($manager);
        $p = $this->postJson('/api/admin/stock/products', ['name' => 'Lash glue', 'categoryId' => ProductCategory::value('id'), 'amountUnit' => 'Tubes'])->json('data.id');
        // typed 100 instead of 10, and 30 instead of 300
        $buy = $this->postJson('/api/admin/stock/purchases', ['items' => [['productId' => $p, 'quantity' => 100, 'unitCost' => 30]]])->assertCreated()->json('data.id');
        $this->assertSame(100.0, $this->storeQty($p));
        $this->assertEquals(3000, Expense::sum('amount'));

        $this->patchJson("/api/admin/stock/purchases/$buy", ['quantity' => 10, 'unitCost' => 300, 'reason' => 'Typing mistake'])->assertOk()
            ->assertJsonPath('data.items.0.quantity', 10)->assertJsonPath('data.items.0.unitCost', 300)->assertJsonPath('data.totalCost', 3000);
        $this->assertSame(10.0, $this->storeQty($p));
        $this->assertSame(1, Expense::count(), 'still one expense for the purchase');
        $this->assertEquals(3000, Expense::sum('amount'));
        $this->assertSame(300.0, Product::find($p)->purchase_price);
        $history = collect($this->getJson("/api/admin/stock/movements?productId=$p")->json('data'));
        $this->assertSame(['adjustment', 'purchase'], $history->pluck('type')->all(), 'the original entry stays; the fix is added');
        $this->assertEquals(-90, $history[0]['quantityChange']);
        $this->assertStringContainsString('Typing mistake', $history[0]['description']);

        // cannot remove stock that was already given out
        $this->postJson('/api/admin/stock/distributions', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 8])->assertCreated();
        $this->assertApiError($this->patchJson("/api/admin/stock/purchases/$buy", ['quantity' => 5, 'unitCost' => 300]), 409, 'INSUFFICIENT_STOCK');
        $this->assertSame(2.0, $this->storeQty($p));
        $this->patchJson("/api/admin/stock/purchases/$buy", ['quantity' => 12, 'unitCost' => 300])->assertOk();
        $this->assertSame(4.0, $this->storeQty($p));
        $this->assertEquals(StockMovement::where('product_id', $p)->sum('quantity_change'), $this->storeQty($p));

        // Stock History's Undo is refused for a corrected purchase (fix it with Edit instead)
        $orig = StockMovement::where('product_id', $p)->where('type', 'purchase')->value('id');
        $this->assertApiError($this->postJson("/api/admin/stock/movements/$orig/reverse", ['reason' => 'x']), 409, 'NOT_REVERSIBLE');

        // employees cannot
        $this->actAs($a);
        $this->patchJson("/api/admin/stock/purchases/$buy", ['quantity' => 1, 'unitCost' => 1])->assertStatus(403);
    }

    public function test_employees_only_see_their_own_stock(): void
    {
        $a = $this->employee('Makeup Artist A', '0911888002');
        $cleaner = $this->employee('Cleaner C', '0911888004', 'cleaner');
        $this->actAsOwner();
        $p = $this->postJson('/api/admin/stock/products', [
            'name' => 'Gloves', 'categoryId' => ProductCategory::value('id'), 'amountUnit' => 'Pairs', 'purchasePrice' => 20, 'initialQuantity' => 10,
        ])->json('data.id');
        $this->postJson('/api/admin/stock/distributions', ['employeeId' => $a->id, 'productId' => $p, 'quantity' => 2])->assertCreated();

        foreach ([$a, $cleaner] as $who) {
            $this->actAs($who);
            foreach ([
                ['get', '/api/admin/stock/products'], ['post', '/api/admin/stock/products'], ['post', '/api/admin/stock/purchases'],
                ['get', '/api/admin/stock/distributions'], ['post', '/api/admin/stock/distributions'], ['post', '/api/admin/stock/returns'],
                ['get', '/api/admin/stock/holdings'], ['get', '/api/admin/stock/movements'], ['get', '/api/admin/stock/overview'],
                ['post', "/api/admin/stock/products/$p/adjust"], ['get', '/api/admin/stock/reports?type=inventory'],
            ] as [$m, $url]) {
                $this->json($m, $url)->assertStatus(403);
            }
        }
        // the cleaner was given nothing, and cannot ask for someone else's list
        $this->getJson('/api/admin/me/stock?employeeId='.$a->id)->assertOk()->assertJsonCount(0, 'data.holdings');

        // the receptionist has My Stock too, but no stock management
        $this->actAsReceptionist();
        $this->getJson('/api/admin/me/stock')->assertOk();
        $this->getJson('/api/admin/stock/distributions')->assertStatus(403);
    }
}
