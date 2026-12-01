<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\Product;
use App\Models\StockMovement;
use App\Models\StockUnit;
use App\Models\StockUsageReason;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Hana (Makeup Artist) uses 2 bottles of Foundation for the bride Sara; the stock manager records it.
 * Every usage links to existing employee, customer and booking records by ID.
 */
class StockCustomerUsageTest extends TestCase
{
    private Employee $manager;

    private Employee $hana;

    private Customer $sara;

    private array $saraBooking;

    private int $foundation;

    protected function setUp(): void
    {
        parent::setUp();
        $this->manager = $this->employee('Lidya Kebede', '0911777001', 'stock_manager');
        $this->hana = $this->employee('Hana Desta', '0911777002', 'makeup_artist');

        // Sara is a registered customer with a bridal makeup booking assigned to Hana
        $this->actAsReceptionist();
        $this->sara = Customer::findOrFail($this->postJson('/api/admin/customers', ['fullName' => 'Sara Tesfaye', 'phone' => '0933444555'])->assertCreated()->json('data.id'));
        $this->saraBooking = $this->postJson('/api/admin/bookings', [
            'customerName' => 'Sara Tesfaye', 'phone' => '0933444555', 'packageId' => 'paakeejii-2ffaa', 'eventDate' => '2026-12-12',
            'period' => 'morning', 'status' => 'confirmed', 'notes' => 'Bridal makeup', 'assignedEmployeeIds' => [$this->hana->id],
        ])->assertOk()->json('data');
        $this->assertSame($this->sara->id, Booking::find($this->saraBooking['id'])->customer_id);

        Sanctum::actingAs($this->manager->user, ['stock_manager']);
        $this->foundation = $this->postJson('/api/admin/stock/products', [
            'name' => 'Foundation', 'categoryId' => \App\Models\ProductCategory::where('name', 'Makeup Products')->value('id'),
            'unitId' => StockUnit::where('name', 'Bottles')->value('id'), 'purchasePrice' => 500, 'initialQuantity' => 15,
        ])->assertCreated()->json('data.id');
    }

    private function employee(string $name, string $phone, string $role): Employee
    {
        $this->actAsOwner();

        return Employee::findOrFail($this->postJson('/api/admin/employees', [
            'fullName' => $name, 'phone' => $phone, 'role' => $role, 'monthlySalary' => 6000, 'startDate' => '2026-11-01',
            'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ])->assertCreated()->json('data.id'));
    }

    private function reason(string $name): int
    {
        return StockUsageReason::where('name', $name)->value('id');
    }

    private function use(array $body)
    {
        return $this->postJson('/api/admin/stock/usages', array_merge(['usageDate' => '2026-11-20', 'items' => [['productId' => $this->foundation, 'quantity' => 2]]], $body));
    }

    public function test_the_stock_manager_records_hana_using_two_foundations_for_sara(): void
    {
        // the stock manager finds Sara and her booking among existing records
        $found = $this->getJson('/api/admin/stock/customers?search=Sara')->assertOk()->json('data.0');
        $this->assertSame([$this->sara->id, 'Sara Tesfaye'], [$found['id'], $found['name']]);
        $bookings = $this->getJson("/api/admin/stock/bookings?customerId={$this->sara->id}")->assertOk()->json('data');
        $this->assertSame([$this->saraBooking['booking_code']], array_column($bookings, 'code'));
        $this->assertArrayNotHasKey('package_price_snapshot', $bookings[0]);

        $u = $this->use([
            'reasonId' => $this->reason('Makeup Service'), 'employeeId' => $this->hana->id, 'customerId' => $this->sara->id,
            'bookingId' => $this->saraBooking['id'], 'notes' => 'Bridal makeup', 'usageDate' => '2026-11-19',
        ])->assertCreated()->json('data.0');

        $this->assertSame(
            ['Foundation', 2, 'Bottles', 'Hana Desta', 'Sara Tesfaye', $this->saraBooking['booking_code'], 'Makeup Service', 'Lidya Kebede', '2026-11-19', 'Bridal makeup'],
            [$u['product']['name'], (int) $u['quantity'], $u['product']['unit'], $u['employee']['name'], $u['customer']['name'], $u['booking']['code'],
                $u['reasonLabel'], $u['reportedBy'], $u['usageDate'], $u['notes']]
        );
        $this->assertSame('Makeup Artist', $u['employee']['roleLabel']);
        $this->assertNotNull($u['createdAt']);
        $this->assertSame(13.0, Product::find($this->foundation)->quantity);

        // the stock movement carries the same people
        $m = StockMovement::where('type', 'usage')->firstOrFail();
        $this->assertSame([$this->hana->id, $this->sara->id, $this->saraBooking['id'], $this->manager->user_id], [$m->employee_id, $m->customer_id, $m->booking_id, $m->user_id]);
    }

    public function test_service_usage_needs_employee_and_customer_but_cleaning_does_not(): void
    {
        $makeup = $this->reason('Makeup Service');
        $this->assertApiError($this->use(['reasonId' => $makeup, 'employeeId' => $this->hana->id]), 400, 'CUSTOMER_REQUIRED');
        $this->assertApiError($this->use(['reasonId' => $makeup, 'customerId' => $this->sara->id]), 400, 'EMPLOYEE_REQUIRED');
        $this->assertApiError($this->use(['reasonId' => $makeup, 'employeeId' => $this->hana->id, 'customerId' => 99999]), 400, 'CUSTOMER_NOT_FOUND');
        $this->assertApiError($this->use(['reasonId' => $makeup, 'employeeId' => 99999, 'customerId' => $this->sara->id]), 400, 'EMPLOYEE_NOT_FOUND');
        // a booking of someone else does not go with Sara
        $other = Booking::where('customer_id', '!=', $this->sara->id)->firstOrFail();
        $this->assertApiError($this->use(['reasonId' => $makeup, 'employeeId' => $this->hana->id, 'customerId' => $this->sara->id, 'bookingId' => $other->id]), 400, 'BOOKING_CUSTOMER_MISMATCH');
        $this->assertSame(15.0, Product::find($this->foundation)->quantity, 'nothing was taken out');

        // the booking alone brings its customer
        $this->use(['reasonId' => $makeup, 'employeeId' => $this->hana->id, 'bookingId' => $this->saraBooking['booking_code']])->assertCreated()
            ->assertJsonPath('data.0.customer.name', 'Sara Tesfaye');
        // cleaning, damage and general usage: no customer needed
        $this->use(['reasonId' => $this->reason('Cleaning')])->assertCreated()->assertJsonPath('data.0.customer', null);
        $this->use(['reasonId' => $this->reason('Damaged'), 'items' => [['productId' => $this->foundation, 'quantity' => 1]]])->assertCreated();
        $this->assertSame(10.0, Product::find($this->foundation)->quantity);

        // which reasons need a customer is set on the reason
        $trial = $this->postJson('/api/admin/stock/usage-reasons', ['name' => 'Bridal Trial', 'movementType' => 'usage', 'requiresCustomer' => true])->assertCreated()
            ->assertJsonPath('data.requiresCustomer', true)->json('data.id');
        $this->assertApiError($this->use(['reasonId' => $trial, 'employeeId' => $this->hana->id]), 400, 'CUSTOMER_REQUIRED');
        $this->patchJson("/api/admin/stock/usage-reasons/$trial", ['requiresCustomer' => false])->assertOk();
        $this->use(['reasonId' => $trial, 'items' => [['productId' => $this->foundation, 'quantity' => 1]]])->assertCreated();
    }

    public function test_admin_sees_who_used_what_for_which_bride(): void
    {
        $lipstick = $this->postJson('/api/admin/stock/products', ['name' => 'Lipstick', 'categoryId' => \App\Models\ProductCategory::where('name', 'Makeup Products')->value('id'),
            'unitId' => StockUnit::where('name', 'Pieces')->value('id'), 'purchasePrice' => 300, 'initialQuantity' => 10])->json('data.id');
        $this->use(['reasonId' => $this->reason('Makeup Service'), 'employeeId' => $this->hana->id, 'customerId' => $this->sara->id, 'bookingId' => $this->saraBooking['id'],
            'items' => [['productId' => $this->foundation, 'quantity' => 2], ['productId' => $lipstick, 'quantity' => 1]]])->assertCreated();
        $this->use(['reasonId' => $this->reason('Makeup Service'), 'employeeId' => $this->hana->id, 'customerId' => $this->sara->id, 'usageDate' => '2026-11-15',
            'items' => [['productId' => $lipstick, 'quantity' => 1]]])->assertCreated();
        $this->use(['reasonId' => $this->reason('Cleaning'), 'items' => [['productId' => $this->foundation, 'quantity' => 1]]])->assertCreated();

        $this->actAsOwner();
        // Sara's usage history: every product recorded for her, with totals
        $h = $this->getJson("/api/admin/stock/customers/{$this->sara->id}/usage")->assertOk()->json('data');
        $this->assertSame(3, $h['totals']['lines']);
        $this->assertEquals(2 * 500 + 2 * 300, $h['totals']['value']);
        $byProduct = collect($h['totals']['byProduct'])->keyBy('product');
        $this->assertSame([2, 2], [(int) $byProduct['Foundation']['quantity'], (int) $byProduct['Lipstick']['quantity']]);
        $this->assertSame(['Hana Desta'], collect($h['usages'])->pluck('employee.name')->unique()->values()->all());

        // reports by customer, employee and filters
        $byCustomer = $this->getJson('/api/admin/stock/reports?type=customer_usage')->assertOk()->json('data.rows');
        $this->assertCount(1, $byCustomer, 'cleaning has no customer');
        $this->assertSame(['Sara Tesfaye', 3, 'Hana Desta'], [$byCustomer[0]['customer'], $byCustomer[0]['lines'], $byCustomer[0]['employees']]);
        $this->assertStringContainsString('2 btl Foundation', $byCustomer[0]['products']);
        $this->getJson("/api/admin/stock/reports?type=usage&customerId={$this->sara->id}&from=2026-11-16")->assertJsonCount(2, 'data.rows')
            ->assertJsonPath('data.rows.0.customer', 'Sara Tesfaye');
        $this->getJson('/api/admin/stock/reports?type=employee_usage')->assertJsonPath('data.rows.0.employee', 'Hana Desta')->assertJsonPath('data.rows.0.customers', 1);
        $this->getJson("/api/admin/stock/usages?customerId={$this->sara->id}")->assertJsonPath('meta.total', 3);
        $this->getJson("/api/admin/stock/movements?customerId={$this->sara->id}")->assertJsonPath('meta.total', 3)
            ->assertJsonPath('data.0.customer.name', 'Sara Tesfaye')->assertJsonPath('data.0.employee', 'Hana Desta');
        $this->getJson('/api/admin/stock/movements?search=Sara')->assertJsonPath('meta.total', 3);

        // renaming the people later does not rewrite history; the records stay linked by ID
        $this->patchJson("/api/admin/customers/{$this->sara->id}", ['fullName' => 'Sara T. Bekele'])->assertOk();
        $this->patchJson("/api/admin/employees/{$this->hana->id}", ['fullName' => 'Hana D. Alemu'])->assertOk();
        $h = $this->getJson("/api/admin/stock/customers/{$this->sara->id}/usage")->json('data');
        $this->assertSame('Sara T. Bekele', $h['customer']['name']);
        $this->assertSame(['Sara Tesfaye'], collect($h['usages'])->pluck('customer.name')->unique()->values()->all());
        $this->assertSame(['Hana Desta'], collect($h['usages'])->pluck('employee.name')->unique()->values()->all());

        // the receptionist and employees cannot open stock usage history
        $this->actAsReceptionist();
        $this->getJson("/api/admin/stock/customers/{$this->sara->id}/usage")->assertStatus(403);
        $this->getJson('/api/admin/stock/customers')->assertStatus(403);
    }

    public function test_employees_report_usage_only_for_their_own_bookings(): void
    {
        Sanctum::actingAs($this->hana->user, ['staff']);
        $u = $this->postJson('/api/admin/me/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('Makeup Service'), 'bookingId' => $this->saraBooking['id'],
            'items' => [['productId' => $this->foundation, 'quantity' => 2]]])->assertCreated()->json('data.0');
        $this->assertSame(['pending', 'Hana Desta', 'Sara Tesfaye'], [$u['status'], $u['employee']['name'], $u['customer']['name']]);
        $this->assertSame(15.0, Product::find($this->foundation)->quantity, 'waits for the stock team');

        $other = Booking::where('id', '!=', $this->saraBooking['id'])->firstOrFail();
        $this->assertApiError($this->postJson('/api/admin/me/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('Makeup Service'), 'bookingId' => $other->id,
            'items' => [['productId' => $this->foundation, 'quantity' => 1]]]), 403, 'BOOKING_NOT_YOURS');
        // employees name the customer through their booking, never by picking any customer
        $this->assertApiError($this->postJson('/api/admin/me/stock/usages', ['usageDate' => '2026-11-20', 'reasonId' => $this->reason('Makeup Service'), 'customerId' => $this->sara->id,
            'items' => [['productId' => $this->foundation, 'quantity' => 1]]]), 400, 'CUSTOMER_REQUIRED');
        $this->getJson('/api/admin/stock/customers')->assertStatus(403);

        // approved by the stock manager: the movement keeps Hana and Sara
        Sanctum::actingAs($this->manager->user, ['stock_manager']);
        $this->postJson("/api/admin/stock/usages/{$u['id']}/approve")->assertOk();
        $m = StockMovement::where('type', 'usage')->firstOrFail();
        $this->assertSame(['Hana Desta', 'Sara Tesfaye', $this->manager->user_id], [$m->employee_name, $m->customer_name, $m->user_id]);
    }
}
