<?php

namespace Tests\Feature;

use App\Models\EmployeeSalaryMonth;
use App\Models\SalaryTransaction;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Salary Management. "Now" is 2026-11-20 (Addis Ababa). */
class SalaryTest extends TestCase
{
    private function employee(string $name, string $phone, string $role, float $salary, string $start = '2026-10-01'): int
    {
        $this->actAsOwner();

        return $this->postJson('/api/admin/employees', [
            'fullName' => $name, 'phone' => $phone, 'role' => $role, 'monthlySalary' => $salary, 'startDate' => $start,
            'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ])->assertCreated()->json('data.id');
    }

    private function month(string $month): array
    {
        $this->actAsOwner();

        return $this->getJson("/api/admin/salaries?month=$month")->assertOk()->json('data');
    }

    private function rowFor(array $month, int $employeeId): array
    {
        return collect($month['rows'])->firstWhere('employeeId', $employeeId);
    }

    private function record(int $salaryMonthId, string $type, float $amount, array $extra = [])
    {
        $this->actAsOwner();

        return $this->postJson("/api/admin/salaries/$salaryMonthId/transactions", array_merge([
            'type' => $type, 'amount' => $amount, 'date' => '2026-11-15', 'method' => 'cash',
        ], $extra));
    }

    public function test_opening_a_month_lists_eligible_employees_once_with_their_salary(): void
    {
        $john = $this->employee('John', '0911700001', 'camera_man', 8000);
        $sara = $this->employee('Sara', '0911700002', 'makeup_artist', 6000);
        $late = $this->employee('Late Starter', '0911700003', 'cleaner', 3500, '2026-12-05');
        $gone = $this->employee('Gone', '0911700004', 'cleaner', 3000);
        $this->patchJson("/api/admin/employees/$gone", ['status' => 'inactive'])->assertOk();

        $nov = $this->month('2026-11');
        $ids = array_column($nov['rows'], 'employeeId');
        $this->assertEqualsCanonicalizing([$john, $sara], $ids, 'inactive and not-yet-started employees are not included');
        $this->assertEquals(8000, $this->rowFor($nov, $john)['baseSalary']);
        $this->assertSame('unpaid', $this->rowFor($nov, $sara)['status']);

        $this->month('2026-11');
        $this->assertSame(2, EmployeeSalaryMonth::where('month', '2026-11-01')->count(), 'opening twice never duplicates');

        $dec = $this->month('2026-12');
        $this->assertContains($late, array_column($dec['rows'], 'employeeId'));

        $this->actAsOwner();
        $this->getJson('/api/admin/salaries?month=2027-01')->assertStatus(400);
        $this->getJson('/api/admin/salaries?month=2026-13')->assertStatus(400);
    }

    public function test_advance_payment_status_and_totals(): void
    {
        $john = $this->employee('John', '0911700001', 'camera_man', 8000);
        $sara = $this->employee('Sara', '0911700002', 'makeup_artist', 6000);
        $hana = $this->employee('Hana', '0911700003', 'receptionist', 5000);
        $abebe = $this->employee('Abebe', '0911700004', 'cleaner', 3500);
        $nov = $this->month('2026-11');
        $id = fn ($e) => $this->rowFor($nov, $e)['salaryMonthId'];

        $this->record($id($john), 'advance', 2000, ['date' => '2026-11-05'])->assertCreated();
        $this->record($id($john), 'payment', 1000)->assertCreated()
            ->assertJsonPath('data.record.paid', 3000)
            ->assertJsonPath('data.record.withdrawn', 2000)
            ->assertJsonPath('data.record.remaining', 5000)
            ->assertJsonPath('data.record.status', 'partially_paid')
            ->assertJsonCount(2, 'data.transactions');
        $this->record($id($hana), 'payment', 5000)->assertCreated()->assertJsonPath('data.record.status', 'fully_paid');
        $this->record($id($abebe), 'withdrawal', 1000)->assertCreated();

        $s = $this->month('2026-11')['summary'];
        $this->assertSame([4, 22500.0, 9000.0, 13500.0, 1, 2, 1],
            [$s['totalEmployees'], (float) $s['totalExpected'], (float) $s['totalPaid'], (float) $s['totalRemaining'], $s['fullyPaid'], $s['partiallyPaid'], $s['unpaid']]);

        // rules
        $this->assertApiError($this->record($id($john), 'payment', 5001), 409, 'EXCEEDS_REMAINING');
        $this->assertApiError($this->record($id($john), 'advance', 5001), 409, 'EXCEEDS_REMAINING');
        $this->assertApiError($this->record($id($john), 'payment', -10), 400, 'INVALID_AMOUNT');
        $this->assertApiError($this->record($id($john), 'payment', 10, ['date' => '2026-11-21']), 400, 'DATE_IN_FUTURE');
        $this->assertApiError($this->record($id($john), 'adjustment', 500), 400, 'REASON_REQUIRED');
        $this->assertApiError($this->record($id($john), 'adjustment', -5001, ['description' => 'Late']), 409, 'ADJUSTMENT_BELOW_PAID');

        // authorized adjustment (bonus) raises what is owed; then a larger payment fits
        $this->record($id($john), 'adjustment', 500, ['description' => 'Wedding season bonus'])->assertCreated()
            ->assertJsonPath('data.record.payable', 8500)->assertJsonPath('data.record.remaining', 5500)
            ->assertJsonPath('data.record.paid', 3000);
        $this->record($id($john), 'payment', 5500)->assertCreated()->assertJsonPath('data.record.status', 'fully_paid');

        // double-submitted form: same request id → one transaction
        $rid = (string) Str::uuid();
        $this->record($id($sara), 'payment', 1000, ['requestId' => $rid])->assertCreated();
        $this->record($id($sara), 'payment', 1000, ['requestId' => $rid])->assertCreated()->assertJsonPath('data.record.paid', 1000);
        $this->assertSame(1, SalaryTransaction::where('request_id', $rid)->count());
    }

    public function test_salary_change_keeps_past_months_and_cannot_be_backdated(): void
    {
        $john = $this->employee('John', '0911700001', 'camera_man', 8000);
        $oct = $this->month('2026-10');
        $this->assertEquals(8000, $this->rowFor($oct, $john)['baseSalary']);

        $this->actAsOwner();
        $this->assertApiError($this->postJson("/api/admin/employees/$john/salary", ['amount' => 9000, 'effectiveFrom' => '2026-10-15']), 409, 'PAST_MONTH_LOCKED');
        $this->postJson("/api/admin/employees/$john/salary", ['amount' => 9000, 'effectiveFrom' => '2026-12-01', 'reason' => 'Promotion'])->assertOk()
            ->assertJsonCount(2, 'data.salaryHistory')
            ->assertJsonPath('data.salaryHistory.0.amount', 9000)
            ->assertJsonPath('data.salaryHistory.0.reason', 'Promotion')
            ->assertJsonPath('data.salaryHistory.1.amount', 8000);

        $this->assertEquals(8000, $this->rowFor($this->month('2026-11'), $john)['baseSalary']);
        $this->assertEquals(9000, $this->rowFor($this->month('2026-12'), $john)['baseSalary']);
        $this->assertEquals(8000, $this->rowFor($this->month('2026-10'), $john)['baseSalary'], 'October still shows the salary that applied then');

        // a change within the current month updates this month's (open) record
        $this->postJson("/api/admin/employees/$john/salary", ['amount' => 8500, 'effectiveFrom' => '2026-11-10'])->assertOk();
        $this->assertEquals(8500, $this->rowFor($this->month('2026-11'), $john)['baseSalary']);
        $this->assertEquals(8000, $this->rowFor($this->month('2026-10'), $john)['baseSalary']);
        $this->assertEquals(9000, $this->rowFor($this->month('2026-12'), $john)['baseSalary']);
    }

    public function test_unpaid_balance_stays_on_its_own_month_across_the_transition(): void
    {
        $john = $this->employee('John', '0911700001', 'camera_man', 8000);
        $novId = $this->rowFor($this->month('2026-11'), $john)['salaryMonthId'];
        $this->record($novId, 'payment', 5000)->assertCreated();

        $dec = $this->month('2026-12');
        $decRow = $this->rowFor($dec, $john);
        $this->assertNotSame($novId, $decRow['salaryMonthId']);
        $this->assertEquals(8000, $decRow['baseSalary'], 'December has its own salary; November\'s balance is not added to it');
        $this->assertEquals(8000, $decRow['remaining']);
        $this->assertEquals(3000, $decRow['earlierOutstanding']);
        $this->assertSame([['month' => '2026-11', 'remaining' => 3000.0]], array_map(fn ($m) => ['month' => $m['month'], 'remaining' => (float) $m['remaining']], $decRow['earlierOutstandingMonths']));
        $this->assertEquals(3000, $dec['summary']['earlierOutstanding']);
        $this->assertEquals(8000, $dec['summary']['totalExpected']);

        $this->actAsOwner();
        $detail = $this->getJson("/api/admin/employees/$john/salary-month?month=2026-12")->assertOk()->json('data');
        $this->assertEquals(11000, $detail['totalOutstanding']);
        $this->assertSame(['2026-11', '2026-12'], array_column($detail['outstandingMonths'], 'month'));

        // pay November specifically: December is untouched
        $this->record($novId, 'payment', 3000)->assertCreated()->assertJsonPath('data.record.status', 'fully_paid');
        $this->assertEquals(8000, $this->rowFor($this->month('2026-12'), $john)['remaining']);
        $this->assertEquals(0, $this->rowFor($this->month('2026-12'), $john)['earlierOutstanding']);

        // history stays readable
        $hist = $this->getJson("/api/admin/employees/$john/salary-month?month=2026-11")->assertOk()->json('data');
        $this->assertSame(['fully_paid', 8000.0], [$hist['record']['status'], (float) $hist['record']['paid']]);
        $this->assertCount(2, $hist['transactions']);
    }

    public function test_deactivation_keeps_history_and_drops_empty_future_months(): void
    {
        $john = $this->employee('John', '0911700001', 'camera_man', 8000);
        $novId = $this->rowFor($this->month('2026-11'), $john)['salaryMonthId'];
        $this->record($novId, 'payment', 3000)->assertCreated();
        $this->month('2026-12'); // opened ahead of time, nothing paid

        $this->patchJson("/api/admin/employees/$john", ['status' => 'inactive'])->assertOk();
        $this->assertTrue(EmployeeSalaryMonth::whereKey($novId)->exists(), 'current month and its payments stay');
        $this->assertFalse(EmployeeSalaryMonth::where('employee_id', $john)->where('month', '2026-12-01')->exists(), 'empty future month is dropped');

        // still listed for November with what is owed; not added to December
        $this->assertEquals(5000, $this->rowFor($this->month('2026-11'), $john)['remaining']);
        $this->assertNotContains($john, array_column($this->month('2026-12')['rows'], 'employeeId'));
    }

    public function test_dashboard_stats(): void
    {
        $john = $this->employee('John', '0911700001', 'camera_man', 8000);
        $this->employee('Sara', '0911700002', 'makeup_artist', 6000);
        $novId = $this->rowFor($this->month('2026-11'), $john)['salaryMonthId'];
        $this->record($novId, 'payment', 2000)->assertCreated();
        $this->postJson('/api/admin/employee-invitations', ['inviteeName' => 'X', 'role' => 'cleaner', 'proposedSalary' => 1000])->assertCreated();

        $this->getJson('/api/admin/employees/stats')->assertOk()
            ->assertJsonPath('data.activeEmployees', 2)
            ->assertJsonPath('data.pendingInvitations', 1)
            ->assertJsonPath('data.monthExpected', 14000)
            ->assertJsonPath('data.monthPaid', 2000)
            ->assertJsonPath('data.outstandingAllMonths', 12000);
    }
}
