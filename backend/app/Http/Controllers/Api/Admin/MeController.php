<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\BookingAssignment;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\Payment;
use App\Models\User;
use App\Services\AssignmentService;
use App\Services\SalaryService;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * The signed-in person's own portal data: dashboard, assigned work and salary.
 * Nothing here takes an employee id, so nobody can read another employee's work or salary.
 */
class MeController extends Controller
{
    public function __construct(
        private readonly SalaryService $salaries,
        private readonly AssignmentService $assignments,
    ) {}

    /** Role-based dashboard figures, all counted from the database. */
    public function dashboard(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();
        $employee = $user->employee;
        $notifications = $user->notifications()->latest()->limit(5)->get()->map(fn ($n) => NotificationController::present($n))->values();

        $data = [
            'employee' => $employee ? $this->employeeInfo($employee) : null,
            'recentNotifications' => $notifications,
            'unreadNotifications' => $user->unreadNotifications()->count(),
            'salary' => $employee ? $this->currentSalary($employee) : null,
        ];

        if ($employee && $employee->isAssignable()) {
            $data['work'] = $this->workStats($employee);
        }
        if ($user->hasRole(User::ROLE_RECEPTIONIST, User::ROLE_OWNER)) {
            $data['desk'] = $this->deskStats();
        }
        if ($employee && ! $employee->isAssignable() && $employee->role === 'cleaner') {
            // There are no task records for cleaners: work comes as instructions and reminders from the owner.
            $data['instructions'] = $user->notifications()
                ->whereIn('type', ['instruction', 'schedule_reminder'])->latest()->limit(5)->get()
                ->map(fn ($n) => NotificationController::present($n))->values();
        }

        return response()->json(['success' => true, 'data' => $data]);
    }

    /** My Assigned (camera men) / My Bookings (makeup artists). Filter: status = pending|in_progress|completed|active|all. */
    public function assignments(Request $request): JsonResponse
    {
        $employee = $this->assignableEmployee($request);
        $status = $request->validate(['status' => ['nullable', Rule::in(['pending', 'in_progress', 'completed', 'active', 'all'])]])['status'] ?? 'all';

        $rows = $employee->assignments()
            ->with(['booking.assignments.employee', 'completer'])
            ->when($status === 'active', fn ($q) => $q->where('status', '!=', 'completed'))
            ->when(in_array($status, BookingAssignment::STATUSES, true), fn ($q) => $q->where('status', $status))
            ->get()
            ->filter(fn ($a) => $a->booking)
            ->sortBy(fn ($a) => [$a->status === 'completed' ? 1 : 0, $a->booking->event_date->toDateString()])
            ->values();

        return response()->json(['success' => true, 'data' => $rows->map(fn ($a) => $this->presentMine($a))->values()]);
    }

    /** Start the work or mark it completed (own assignments only). */
    public function updateAssignment(Request $request, BookingAssignment $assignment): JsonResponse
    {
        $this->assignableEmployee($request);
        $data = $request->validate([
            'status' => ['required', Rule::in(['in_progress', 'completed'])],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);
        $updated = $this->assignments->progress($assignment, $request->user(), $data['status'], $data['note'] ?? null);

        return response()->json(['success' => true, 'data' => $this->presentMine($updated->load(['booking.assignments.employee', 'completer']))]);
    }

    /** My Salary (read-only): one month's figures and transactions, plus every month on record. */
    public function salary(Request $request): JsonResponse
    {
        $employee = $request->user()->employee;
        if (! $employee) {
            return response()->json(['success' => true, 'data' => null]);
        }
        $current = StudioClock::now()->format('Y-m');
        $month = (string) $request->query('month', $current);
        if ($this->salaries->monthStart($month)->format('Y-m') > $current) {
            throw new ApiException('MONTH_IN_FUTURE', 'Salary can be viewed up to the current month.', 400, 'errors.invalidDate');
        }

        $detail = $this->salaries->employeeMonth($employee, $month);
        $history = $employee->salaryMonths()->with('transactions')->orderByDesc('month')->get()
            ->map(fn ($m) => ['month' => $m->month->format('Y-m')] + $this->salaries->figures($m))->values();

        return response()->json(['success' => true, 'data' => $detail + [
            'monthlySalary' => $this->salaries->rateFor($employee, StudioClock::now()->startOfMonth()),
            'history' => $history,
            'currentMonth' => $current,
        ]]);
    }

    // ------------------------------------------------------------------ helpers

    private function assignableEmployee(Request $request): Employee
    {
        $employee = $request->user()->employee;
        if (! $employee || ! $employee->isAssignable()) {
            throw new ApiException('FORBIDDEN', 'Only camera men and makeup artists have assigned bookings.', 403, 'errors.forbidden');
        }

        return $employee;
    }

    private function employeeInfo(Employee $e): array
    {
        return [
            'id' => $e->id,
            'employeeCode' => $e->employee_code,
            'fullName' => $e->full_name,
            'role' => $e->role,
            'roleLabel' => $e->roleLabel(),
            'phone' => $e->phone,
            'email' => $e->email,
            'status' => $e->status,
            'startDate' => $e->start_date->toDateString(),
        ];
    }

    private function currentSalary(Employee $e): ?array
    {
        $month = StudioClock::now()->startOfMonth();
        $record = $e->salaryMonths()->where('month', $month->toDateString())->with('transactions')->first();

        return $record ? ['month' => $month->format('Y-m')] + $this->salaries->figures($record)
            : ['month' => $month->format('Y-m'), 'baseSalary' => $this->salaries->rateFor($e, $month), 'paid' => 0, 'remaining' => $this->salaries->rateFor($e, $month), 'status' => 'unpaid'];
    }

    /** Counts over work on bookings that still go ahead (cancelled/rejected/expired are counted apart). */
    private function workStats(Employee $e): array
    {
        $all = $e->assignments()->with('booking')->get()->filter(fn ($a) => $a->booking);
        [$closed, $live] = $all->partition(fn ($a) => $a->booking->isClosed());
        $today = StudioClock::today();
        $upcoming = $live->filter(fn ($a) => $a->status !== 'completed' && $a->booking->event_date->toDateString() >= $today)
            ->sortBy(fn ($a) => $a->booking->event_date->toDateString())->take(5)->values();

        return [
            'total' => $live->count(),
            'customers' => $live->map(fn ($a) => $a->booking->customer_id ?? $a->booking->phone)->unique()->count(),
            'pending' => $live->where('status', 'pending')->count(),
            'inProgress' => $live->where('status', 'in_progress')->count(),
            'completed' => $live->where('status', 'completed')->count(),
            'cancelled' => $closed->count(),
            'upcoming' => $upcoming->map(fn ($a) => $this->presentMine($a))->values(),
        ];
    }

    /** Receptionist dashboard: customers, bookings and the customer-payment picture (no business revenue). */
    private function deskStats(): array
    {
        $today = StudioClock::today();
        $soon = StudioClock::now()->addDays(14)->toDateString();
        $brief = fn (Booking $b) => [
            'id' => $b->id, 'bookingCode' => $b->booking_code, 'customerName' => $b->customer_name, 'phone' => $b->phone,
            'packageName' => $b->package_name_snapshot, 'eventDate' => $b->event_date->toDateString(), 'period' => $b->period,
            'timeOfDay' => $b->time_of_day, 'status' => $b->status, 'team' => $b->assigned_staff_names ?? [],
        ];

        $confirmed = Booking::where('status', 'confirmed')->with('payments')->get();
        $balances = $confirmed->map(function (Booking $b) {
            $verified = $b->payments->where('status', 'verified');
            $received = $verified->whereIn('kind', ['deposit', 'balance'])->sum('amount') - $verified->where('kind', 'refund')->sum('amount');

            return max(0, (float) $b->package_price_snapshot - $received);
        })->filter(fn ($r) => $r > 0);
        $awaiting = Payment::where('status', 'submitted')->where('kind', '!=', 'refund')
            ->whereHas('booking', fn ($q) => $q->whereIn('status', Booking::ACTIVE_STATUSES));

        return [
            'totalCustomers' => Customer::count(),
            'todaysBookings' => Booking::whereDate('event_date', $today)->whereIn('status', ['pending', 'confirmed', 'completed'])
                ->orderBy('period')->get()->map($brief)->values(),
            'upcoming' => Booking::active()->whereDate('event_date', '>', $today)->whereDate('event_date', '<=', $soon)
                ->orderBy('event_date')->limit(8)->get()->map($brief)->values(),
            'upcomingCount' => Booking::active()->whereDate('event_date', '>=', $today)->count(),
            'pending' => Booking::where('status', 'pending')->count(),
            'confirmed' => Booking::where('status', 'confirmed')->count(),
            'recentCustomers' => Customer::withCount('bookings')->latest()->orderByDesc('id')->limit(5)->get()
                ->map(fn ($c) => ['id' => $c->id, 'fullName' => $c->full_name, 'phone' => $c->phone, 'bookings' => $c->bookings_count, 'createdAt' => $c->created_at?->toIso8601ZuluString()])->values(),
            'payments' => [
                'awaitingVerificationCount' => (clone $awaiting)->count(),
                'awaitingVerificationAmount' => round((float) (clone $awaiting)->sum('amount'), 2),
                'balancesDueCount' => $balances->count(),
                'balancesDueAmount' => round((float) $balances->sum(), 2),
                'recordedToday' => Payment::where('status', 'verified')->whereDate('verified_at', $today)->count(),
            ],
        ];
    }

    /** What an employee sees about their own assignment: customer, contact, service, date, place, requirements. No prices or payments. */
    private function presentMine(BookingAssignment $a): array
    {
        $b = $a->booking;

        return [
            'id' => $a->id,
            'role' => $a->role,
            'status' => $a->status,
            'assignedAt' => $a->created_at?->toIso8601ZuluString(),
            'startedAt' => $a->started_at?->toIso8601ZuluString(),
            'completedAt' => $a->completed_at?->toIso8601ZuluString(),
            'completedBy' => $a->completer?->name,
            'completionNote' => $a->completion_note,
            'booking' => [
                'id' => $b->id,
                'bookingCode' => $b->booking_code,
                'status' => $b->status,
                'customerName' => $b->customer_name,
                'phone' => $b->phone,
                'telegramUsername' => $b->telegram_username,
                'packageName' => $b->package_name_snapshot,
                'eventDate' => $b->event_date->toDateString(),
                'period' => $b->period,
                'timeOfDay' => $b->time_of_day,
                'venue' => $b->venue,
                'city' => $b->city,
                'requirements' => $b->notes,
                'team' => $b->assignments->map(fn ($t) => ['name' => $t->employee?->full_name, 'roleLabel' => Employee::ROLE_LABELS[$t->role] ?? $t->role, 'status' => $t->status])->values(),
            ],
        ];
    }
}
