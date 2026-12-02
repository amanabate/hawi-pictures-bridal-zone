<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\EmployeeSalaryMonth;
use App\Models\SalaryTransaction;
use App\Models\User;
use App\Support\StudioClock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Monthly salaries, computed from the database every time:
 *
 *   payable   = month's salary + adjustments (bonus +, deduction −), never below 0
 *   paid      = advances + payments + withdrawals (each transaction counted once)
 *   withdrawn = advances + withdrawals (part of "paid", shown separately, never added twice)
 *   remaining = payable − paid
 *   status    = unpaid (nothing paid) · partially_paid · fully_paid (remaining 0)
 *
 * A month's salary is the employee's rate in effect by the month's last day, stored on the
 * month record when the month is opened, so later raises never change past months.
 * Unpaid amounts stay on their own month; they are never carried into the next one.
 */
class SalaryService
{
    public function __construct(
        private readonly ActivityLogger $logger,
        private readonly StudioNotifier $notifier,
    ) {}

    /** "2026-11" → first day of that month; validates the format. */
    public function monthStart(string $month): CarbonImmutable
    {
        if (! preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
            throw new ApiException('INVALID_MONTH_FORMAT', 'Month must be in YYYY-MM format.', 400, 'errors.invalidDate');
        }

        return CarbonImmutable::createFromFormat('!Y-m', $month, config('hawi.timezone'));
    }

    /** The furthest month that can be opened: next month (for planning advances). */
    public function latestOpenableMonth(): CarbonImmutable
    {
        return StudioClock::now()->startOfMonth()->addMonth();
    }

    /** Salary in effect for an employee in the given month (latest rate effective by the month's last day). */
    public function rateFor(Employee $employee, CarbonImmutable $monthStart): ?float
    {
        $amount = $employee->salaryRates()
            ->where('effective_from', '<=', $monthStart->endOfMonth()->toDateString())
            ->orderByDesc('effective_from')
            ->orderByDesc('id')
            ->value('amount');

        return $amount === null ? null : (float) $amount;
    }

    /**
     * Opens a month: creates the missing salary records for employees who were working that month
     * (active, started by the month's end). Existing records are kept as they are.
     *
     * @return Collection<int, EmployeeSalaryMonth> every record of the month
     */
    public function openMonth(CarbonImmutable $monthStart): Collection
    {
        if ($monthStart->greaterThan($this->latestOpenableMonth())) {
            throw new ApiException('MONTH_TOO_FAR', 'Salary months can be opened up to next month.', 400, 'errors.invalidDate');
        }

        $monthDate = $monthStart->toDateString();
        $eligible = Employee::query()
            ->where('status', 'active')
            ->where('start_date', '<=', $monthStart->endOfMonth()->toDateString())
            ->whereDoesntHave('salaryMonths', fn ($q) => $q->where('month', $monthDate))
            ->get();

        foreach ($eligible as $employee) {
            $rate = $this->rateFor($employee, $monthStart);
            if ($rate === null) {
                continue;
            }
            // insertOrIgnore + unique(employee_id, month): two people opening the month at once still make one record.
            EmployeeSalaryMonth::query()->insertOrIgnore([
                'employee_id' => $employee->id,
                'month' => $monthDate,
                'base_salary' => $rate,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        return EmployeeSalaryMonth::query()
            ->where('month', $monthDate)
            ->with(['employee', 'transactions'])
            ->get();
    }

    /** Figures for one month record (transactions must be loaded or will be). */
    public function figures(EmployeeSalaryMonth $record): array
    {
        $tx = $record->transactions;
        $adjustments = round((float) $tx->where('type', 'adjustment')->sum('amount'), 2);
        $paid = round((float) $tx->whereIn('type', SalaryTransaction::PAYOUT_TYPES)->sum('amount'), 2);
        $withdrawn = round((float) $tx->whereIn('type', ['advance', 'withdrawal'])->sum('amount'), 2);
        $payable = round(max(0, $record->base_salary + $adjustments), 2);
        $remaining = round(max(0, $payable - $paid), 2);

        $status = match (true) {
            $paid >= $payable => 'fully_paid',
            $paid > 0 => 'partially_paid',
            default => 'unpaid',
        };

        return [
            'baseSalary' => round($record->base_salary, 2),
            'adjustments' => $adjustments,
            'payable' => $payable,
            'paid' => $paid,
            'withdrawn' => $withdrawn,
            'remaining' => $remaining,
            'status' => $status,
        ];
    }

    /** Unpaid salary from months before $monthStart, month by month (never merged into the current month). */
    public function earlierOutstanding(Employee $employee, CarbonImmutable $monthStart): array
    {
        return $employee->salaryMonths()
            ->where('month', '<', $monthStart->toDateString())
            ->with('transactions')
            ->orderBy('month')
            ->get()
            ->map(fn ($m) => ['month' => $m->month->format('Y-m'), 'remaining' => $this->figures($m)['remaining']])
            ->filter(fn ($m) => $m['remaining'] > 0)
            ->values()
            ->all();
    }

    /** Month view for Salary Management: one row per employee plus summary cards. */
    public function monthOverview(string $month): array
    {
        $start = $this->monthStart($month);
        $records = $this->openMonth($start)->sortBy(fn ($r) => $r->employee->full_name, SORT_NATURAL | SORT_FLAG_CASE);

        $rows = $records->map(function (EmployeeSalaryMonth $r) use ($start) {
            $earlier = $this->earlierOutstanding($r->employee, $start);

            return [
                'salaryMonthId' => $r->id,
                'employeeId' => $r->employee->id,
                'employeeCode' => $r->employee->employee_code,
                'fullName' => $r->employee->full_name,
                'role' => $r->employee->role,
                'roleLabel' => $r->employee->roleLabel(),
                'employeeStatus' => $r->employee->status,
                'earlierOutstanding' => round(array_sum(array_column($earlier, 'remaining')), 2),
                'earlierOutstandingMonths' => $earlier,
            ] + $this->figures($r);
        })->values();

        return [
            'month' => $start->format('Y-m'),
            'latestOpenableMonth' => $this->latestOpenableMonth()->format('Y-m'),
            'summary' => [
                'totalEmployees' => $rows->count(),
                'totalExpected' => round($rows->sum('payable'), 2),
                'totalPaid' => round($rows->sum('paid'), 2),
                'totalRemaining' => round($rows->sum('remaining'), 2),
                'fullyPaid' => $rows->where('status', 'fully_paid')->count(),
                'partiallyPaid' => $rows->where('status', 'partially_paid')->count(),
                'unpaid' => $rows->where('status', 'unpaid')->count(),
                'earlierOutstanding' => round($rows->sum('earlierOutstanding'), 2),
            ],
            'rows' => $rows,
        ];
    }

    /** One employee's salary for one month, with transactions and other months still owed. */
    public function employeeMonth(Employee $employee, string $month): array
    {
        $start = $this->monthStart($month);
        $record = $employee->salaryMonths()->where('month', $start->toDateString())->with(['transactions.recorder'])->first();
        if (! $record && $employee->status === 'active' && $start->lessThanOrEqualTo($this->latestOpenableMonth())
            && $employee->start_date->lessThanOrEqualTo($start->endOfMonth())) {
            $this->openMonth($start);
            $record = $employee->salaryMonths()->where('month', $start->toDateString())->with(['transactions.recorder'])->first();
        }

        $allMonths = $employee->salaryMonths()->with('transactions')->orderBy('month')->get();
        $outstanding = $allMonths
            ->map(fn ($m) => ['month' => $m->month->format('Y-m'), 'salaryMonthId' => $m->id] + $this->figures($m))
            ->filter(fn ($m) => $m['remaining'] > 0)
            ->values();

        return [
            'month' => $start->format('Y-m'),
            'employee' => [
                'id' => $employee->id,
                'employeeCode' => $employee->employee_code,
                'fullName' => $employee->full_name,
                'role' => $employee->role,
                'roleLabel' => $employee->roleLabel(),
                'status' => $employee->status,
                'startDate' => $employee->start_date->toDateString(),
            ],
            'record' => $record ? ['salaryMonthId' => $record->id] + $this->figures($record) : null,
            'transactions' => $record ? $record->transactions->sortBy([['transaction_date', 'asc'], ['created_at', 'asc']])->values()
                ->map(fn (SalaryTransaction $t) => $this->presentTransaction($t)) : [],
            'outstandingMonths' => $outstanding,
            'totalOutstanding' => round($outstanding->sum('remaining'), 2),
            'monthsWithRecords' => $allMonths->map(fn ($m) => $m->month->format('Y-m'))->values(),
        ];
    }

    public function presentTransaction(SalaryTransaction $t): array
    {
        return [
            'id' => $t->id,
            'type' => $t->type,
            'amount' => (float) $t->amount,
            'date' => $t->transaction_date->toDateString(),
            'method' => $t->method,
            'description' => $t->description,
            'recordedBy' => $t->recorder?->name,
            'recordedAt' => $t->created_at?->setTimezone(config('hawi.timezone'))->toIso8601String(),
        ];
    }

    /**
     * Records an advance, payment, withdrawal or adjustment against one month, atomically.
     *
     * @param  array{type: string, amount: float|int|string, date: string, method?: ?string, description?: ?string, requestId?: ?string}  $data
     */
    public function record(EmployeeSalaryMonth $record, array $data, User $admin): SalaryTransaction
    {
        $type = $data['type'];
        $amount = round((float) $data['amount'], 2);
        $description = trim((string) ($data['description'] ?? ''));

        // Prevent payments for future months (only current and past months allowed)
        $now = StudioClock::now();
        $currentMonth = $now->startOfMonth();
        $salaryMonth = $record->month->startOfMonth();
        
        if ($salaryMonth->greaterThan($currentMonth)) {
            throw new ApiException(
                'FUTURE_MONTH_PAYMENT',
                sprintf(
                    'Cannot record payments for future months. %s is ahead of the current month (%s).',
                    $record->month->format('F Y'),
                    $now->format('F Y')
                ),
                400,
                'errors.invalid_action'
            );
        }

        if ($type === 'adjustment') {
            if ($amount == 0.0) {
                throw new ApiException('INVALID_AMOUNT', 'An adjustment cannot be zero.', 400, 'validation.invalid_amount');
            }
            if ($description === '') {
                throw new ApiException('REASON_REQUIRED', 'A reason is required for a salary adjustment.', 400, 'validation.reason_required');
            }
        } elseif ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'The amount must be greater than zero.', 400, 'validation.invalid_amount');
        }

        $date = CarbonImmutable::parse($data['date'], config('hawi.timezone'));
        if ($date->toDateString() > StudioClock::today()) {
            throw new ApiException('DATE_IN_FUTURE', 'The transaction date cannot be in the future.', 400, 'errors.invalidDate');
        }

        return DB::transaction(function () use ($record, $data, $type, $amount, $description, $date, $admin) {
            // Same form submitted twice → return the first transaction instead of paying twice.
            if (! empty($data['requestId']) && ($existing = SalaryTransaction::where('request_id', $data['requestId'])->first())) {
                if ($existing->salary_month_id !== $record->id) {
                    throw new ApiException('DUPLICATE_REQUEST', 'This request was already used for another transaction.', 409, 'errors.invalid_action');
                }

                return $existing;
            }

            // Lock the month so two payments at the same moment cannot both pass the balance check.
            $locked = EmployeeSalaryMonth::whereKey($record->id)->lockForUpdate()->firstOrFail();
            $figures = $this->figures($locked->load('transactions'));

            if (in_array($type, SalaryTransaction::PAYOUT_TYPES, true) && $amount > $figures['remaining']) {
                throw new ApiException(
                    'EXCEEDS_REMAINING',
                    sprintf(
                        'This is more than the %s Birr still owed for %s. To pay more, first record an authorized salary adjustment (bonus) with a reason.',
                        number_format($figures['remaining']),
                        $locked->month->format('F Y')
                    ),
                    409,
                    'validation.invalid_amount'
                );
            }
            if ($type === 'adjustment' && $locked->base_salary + $figures['adjustments'] + $amount < $figures['paid']) {
                throw new ApiException(
                    'ADJUSTMENT_BELOW_PAID',
                    sprintf('A deduction cannot bring the month below the %s Birr already paid.', number_format($figures['paid'])),
                    409,
                    'validation.invalid_amount'
                );
            }

            $tx = $locked->transactions()->create([
                'employee_id' => $locked->employee_id,
                'type' => $type,
                'amount' => $amount,
                'transaction_date' => $date->toDateString(),
                'method' => $type === 'adjustment' ? null : ($data['method'] ?? 'cash'),
                'description' => $description ?: null,
                'request_id' => $data['requestId'] ?? null,
                'recorded_by' => $admin->id,
            ]);

            $employee = $locked->employee;
            $this->logger->log(
                'SALARY_'.strtoupper($type), 'Salary '.ucfirst($type).' Recorded', 'system', 'salary_transactions', $tx->id,
                sprintf('%s %s Birr for %s (%s), %s.', ucfirst($type), number_format($amount, 2), $employee->full_name, $employee->employee_code, $locked->month->format('F Y')),
                null, ['amount' => $amount, 'type' => $type, 'month' => $locked->month->format('Y-m'), 'employee' => $employee->employee_code]
            );

            $this->notifyEmployee($locked->fresh('transactions'), $tx);

            return $tx->load('recorder');
        });
    }

    /**
     * Tells the employee about money paid to them (or a change to what they are owed): an in-app notification
     * and a push alert on their devices (sent after the transaction is saved). Sent once per transaction.
     */
    private function notifyEmployee(EmployeeSalaryMonth $month, SalaryTransaction $tx): void
    {
        $user = $month->employee?->user;
        if (! $user || ! $user->is_active) {
            return;
        }
        $f = $this->figures($month);
        $monthName = $month->month->format('F Y');
        $amount = number_format(abs($tx->amount), 2);
        $method = $tx->method ? ' ('.ucfirst(str_replace('_', ' ', $tx->method)).')' : '';

        [$kind, $title, $what] = match ($tx->type) {
            'payment' => ['salary_paid', 'Salary paid', "You were paid {$amount} Birr{$method} for {$monthName}."],
            'advance' => ['salary_paid', 'Salary advance paid', "You received a salary advance of {$amount} Birr{$method} for {$monthName}."],
            'withdrawal' => ['salary_paid', 'Salary withdrawal paid', "You withdrew {$amount} Birr{$method} from your {$monthName} salary."],
            'adjustment' => ['salary_adjusted', $tx->amount > 0 ? 'Salary bonus added' : 'Salary deduction',
                ($tx->amount > 0 ? "A bonus of {$amount} Birr was added to" : "{$amount} Birr was deducted from")." your {$monthName} salary".($tx->description ? ": {$tx->description}" : '').'.'],
        };
        $summary = $f['remaining'] > 0
            ? sprintf(' Received so far: %s of %s Birr; %s Birr still to come.', number_format($f['paid']), number_format($f['payable']), number_format($f['remaining']))
            : sprintf(' Your %s salary of %s Birr is fully paid.', $monthName, number_format($f['payable']));

        $this->notifier->send($user, $kind, $title, $what.$summary, [
            'month' => $month->month->format('Y-m'),
            'transactionId' => $tx->id,
        ]);
    }

    /** For the admin dashboard: this month's salary figures and everything still owed. */
    public function dashboardStats(): array
    {
        $current = $this->monthOverview(StudioClock::now()->format('Y-m'));
        $allOutstanding = EmployeeSalaryMonth::with('transactions')->get()->sum(fn ($m) => $this->figures($m)['remaining']);

        return [
            'month' => $current['month'],
            'monthExpected' => $current['summary']['totalExpected'],
            'monthPaid' => $current['summary']['totalPaid'],
            'outstandingAllMonths' => round($allOutstanding, 2),
        ];
    }
}
