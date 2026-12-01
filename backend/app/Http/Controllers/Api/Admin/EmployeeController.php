<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\Employee;
use App\Models\EmployeeInvitation;
use App\Services\AssignmentService;
use App\Services\EmployeeService;
use App\Services\SalaryService;
use App\Support\StudioClock;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** My Employees → All Employees (owner only, except the directory). */
class EmployeeController extends Controller
{
    public function __construct(private readonly EmployeeService $employees, private readonly SalaryService $salaries) {}

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'role' => ['nullable', Rule::in(Employee::ROLES)],
            'status' => ['nullable', Rule::in(Employee::STATUSES)],
            'page' => ['nullable', 'integer', 'min:1'],
            'perPage' => ['nullable', Rule::in([10, 25, 50])],
        ]);
        $search = trim((string) ($data['search'] ?? ''));
        $digits = preg_replace('/\D/', '', $search);
        $perPage = (int) ($data['perPage'] ?? 10);

        $base = Employee::query()
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                ->where('full_name', 'like', "%{$search}%")
                ->orWhere('employee_code', 'like', "%{$search}%")
                ->when(strlen($digits) >= 3, fn ($q) => $q->orWhere('phone', 'like', "%{$digits}%"))))
            ->when($data['role'] ?? null, fn ($q, $r) => $q->where('role', $r));
        $counts = (clone $base)->selectRaw('status, COUNT(*) AS total')->groupBy('status')->pluck('total', 'status');

        $query = (clone $base)->when($data['status'] ?? null, fn ($q, $s) => $q->where('status', $s))->orderBy('full_name');
        $total = (clone $query)->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) ($data['page'] ?? 1)), $lastPage);
        $today = StudioClock::now()->startOfMonth();

        return response()->json([
            'success' => true,
            'data' => $query->forPage($page, $perPage)->get()->map(fn (Employee $e) => $this->row($e, $today))->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'lastPage' => $lastPage],
            'counts' => [
                'all' => (int) $counts->sum(),
                'active' => (int) ($counts['active'] ?? 0),
                'inactive' => (int) ($counts['inactive'] ?? 0),
                'suspended' => (int) ($counts['suspended'] ?? 0),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'fullName' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:20'],
            'email' => ['nullable', 'email', 'max:255'],
            'role' => ['required', Rule::in(Employee::ROLES)],
            'monthlySalary' => ['required', 'numeric', 'min:0', 'max:10000000'],
            'startDate' => ['nullable', 'date_format:Y-m-d'],
            'password' => ['required', 'string', 'min:8', 'max:255', 'confirmed'],
        ]);
        $employee = $this->employees->create($data, $request->user());

        return response()->json(['success' => true, 'data' => $this->profile($employee)], 201);
    }

    public function show(Employee $employee): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->profile($employee)]);
    }

    public function update(Request $request, Employee $employee): JsonResponse
    {
        $data = $request->validate([
            'fullName' => ['sometimes', 'string', 'max:255'],
            'phone' => ['sometimes', 'string', 'max:20'],
            'email' => ['sometimes', 'nullable', 'email', 'max:255'],
            'role' => ['sometimes', Rule::in(Employee::ROLES)],
            'status' => ['sometimes', Rule::in(Employee::STATUSES)],
            'startDate' => ['sometimes', 'date_format:Y-m-d'],
        ]);
        $employee = $this->employees->update($employee, $data, $request->user());

        return response()->json(['success' => true, 'data' => $this->profile($employee)]);
    }

    public function changeSalary(Request $request, Employee $employee): JsonResponse
    {
        $data = $request->validate([
            'amount' => ['required', 'numeric', 'min:0', 'max:10000000'],
            'effectiveFrom' => ['required', 'date_format:Y-m-d'],
            'reason' => ['nullable', 'string', 'max:255'],
        ]);
        $this->employees->changeSalary($employee, (float) $data['amount'], $data['effectiveFrom'], $data['reason'] ?? null, $request->user());

        return response()->json(['success' => true, 'data' => $this->profile($employee->fresh())]);
    }

    /**
     * Active employees for staff assignment on bookings (owner and receptionist).
     * With bookingId, or date + period, each assignable person says whether they are busy then.
     */
    public function directory(Request $request, AssignmentService $assignments): JsonResponse
    {
        $data = $request->validate([
            'bookingId' => ['nullable', 'string', 'max:64'],
            'date' => ['nullable', 'date_format:Y-m-d'],
            'period' => ['nullable', Rule::in(Booking::PERIODS)],
        ]);
        $booking = ! empty($data['bookingId']) ? Booking::find($data['bookingId']) : null;
        $date = $booking?->event_date->toDateString() ?? ($data['date'] ?? null);
        $period = $booking?->period ?? ($data['period'] ?? 'full_day');

        return response()->json(['success' => true, 'data' => Employee::where('status', 'active')->orderBy('full_name')->get()
            ->map(fn (Employee $e) => [
                'id' => $e->id, 'name' => $e->full_name, 'role' => $e->role, 'roleLabel' => $e->roleLabel(),
                'assignable' => $e->isAssignable(),
                'busyWith' => $date && $e->isAssignable()
                    ? $assignments->busyBookings($e->id, $date, $period, $booking?->id)->pluck('booking_code')->values()
                    : [],
            ])->values()]);
    }

    /** Team figures for the admin dashboard. */
    public function stats(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'activeEmployees' => Employee::where('status', 'active')->count(),
            'pendingInvitations' => EmployeeInvitation::where('status', 'pending')->where('expires_at', '>', now())->count(),
        ] + $this->salaries->dashboardStats()]);
    }

    private function row(Employee $e, CarbonImmutable $month): array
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
            'monthlySalary' => $this->salaries->rateFor($e, $month) ?? $this->salaries->rateFor($e, CarbonImmutable::parse($e->start_date)->startOfMonth()),
        ];
    }

    private function profile(Employee $e): array
    {
        $e->loadMissing(['user', 'salaryRates.creator']);
        $month = StudioClock::now()->startOfMonth();
        $outstanding = $e->salaryMonths()->with('transactions')->get()
            ->sum(fn ($m) => $this->salaries->figures($m)['remaining']);

        return $this->row($e, $month) + [
            'account' => $e->user ? [
                'username' => $e->user->username,
                'canSignIn' => (bool) $e->user->is_active,
                'accessLevel' => match ($e->role) {
                    'receptionist' => 'Receptionist (customers, bookings, customer payments)',
                    'stock_manager' => 'Stock Manager (stock management, own notifications and salary)',
                    default => 'Staff (own assignments, notifications and salary only)',
                },
            ] : null,
            'salaryHistory' => $e->salaryRates->sortByDesc(fn ($r) => [$r->effective_from->toDateString(), $r->id])->values()
                ->map(fn ($r) => [
                    'id' => $r->id,
                    'amount' => (float) $r->amount,
                    'effectiveFrom' => $r->effective_from->toDateString(),
                    'reason' => $r->reason,
                    'changedBy' => $r->creator?->name,
                    'changedAt' => $r->created_at?->setTimezone(config('hawi.timezone'))->toIso8601String(),
                ]),
            'totalOutstanding' => round($outstanding, 2),
            'monthsWithRecords' => $e->salaryMonths()->orderByDesc('month')->pluck('month')->map(fn ($m) => substr((string) $m, 0, 7))->values(),
        ];
    }
}
