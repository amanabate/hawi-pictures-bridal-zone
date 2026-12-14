<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\BookingAssignment;
use App\Models\Employee;
use App\Services\AssignmentService;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Assignment tracking for the owner and receptionist: who is assigned to what, progress,
 * completion dates, and each employee's work history.
 */
class AssignmentController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'status' => ['nullable', Rule::in(BookingAssignment::STATUSES)],
            'employeeId' => ['nullable', 'integer'],
            'role' => ['nullable', Rule::in(Employee::ASSIGNABLE_ROLES)],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $search = trim((string) ($data['search'] ?? ''));
        $perPage = 25;

        // Work on cancelled/rejected/expired bookings is not counted as pending or in progress.
        $live = BookingAssignment::query()->whereHas('booking', fn ($q) => $q->whereNotIn('status', ['cancelled', 'rejected', 'expired']));
        $filtered = (clone $live)
            ->when($data['status'] ?? null, fn ($q, $s) => $q->where('booking_assignments.status', $s))
            ->when($data['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($data['role'] ?? null, fn ($q, $r) => $q->where('role', $r))
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                ->whereHas('booking', fn ($b) => $b->where('customer_name', 'like', "%{$search}%")->orWhere('booking_code', 'like', "%{$search}%"))
                ->orWhereHas('employee', fn ($e) => $e->where('full_name', 'like', "%{$search}%"))));

        $total = (clone $filtered)->count();
        $page = max(1, (int) ($data['page'] ?? 1));
        $rows = (clone $filtered)
            ->with(['booking', 'employee', 'completer'])
            ->join('bookings', 'bookings.id', '=', 'booking_assignments.booking_id')
            ->select('booking_assignments.*')
            ->orderByRaw("CASE booking_assignments.status WHEN 'in_progress' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END")
            ->orderBy('bookings.event_date')
            ->forPage($page, $perPage)
            ->get();

        $counts = (clone $live)->selectRaw('status, COUNT(*) AS total')->groupBy('status')->pluck('total', 'status');
        $monthStart = StudioClock::now()->startOfMonth()->utc();

        $byEmployee = Employee::whereIn('role', Employee::ASSIGNABLE_ROLES)->orderBy('full_name')->get()->map(function (Employee $e) use ($live) {
            $mine = (clone $live)->where('employee_id', $e->id);

            return [
                'employeeId' => $e->id,
                'fullName' => $e->full_name,
                'roleLabel' => $e->roleLabel(),
                'status' => $e->status,
                'pending' => (clone $mine)->where('status', 'pending')->count(),
                'inProgress' => (clone $mine)->where('status', 'in_progress')->count(),
                'completed' => (clone $mine)->where('status', 'completed')->count(),
                'lastCompletedAt' => (clone $mine)->where('status', 'completed')->max('completed_at'),
            ];
        })->filter(fn ($r) => $r['status'] === 'active' || $r['pending'] + $r['inProgress'] + $r['completed'] > 0)->values();

        return response()->json([
            'success' => true,
            'data' => $rows->map(fn (BookingAssignment $a) => AssignmentService::present($a) + [
                'booking' => [
                    'id' => $a->booking->id,
                    'bookingCode' => $a->booking->booking_code,
                    'customerName' => $a->booking->customer_name,
                    'phone' => $a->booking->phone,
                    'packageName' => $a->booking->package_name_snapshot,
                    'eventDate' => $a->booking->event_date->toDateString(),
                    'period' => $a->booking->period,
                    'status' => $a->booking->status,
                ],
            ])->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'hasMore' => $page * $perPage < $total],
            'summary' => [
                'pending' => (int) ($counts['pending'] ?? 0),
                'inProgress' => (int) ($counts['in_progress'] ?? 0),
                'completed' => (int) ($counts['completed'] ?? 0),
                'completedThisMonth' => (clone $live)->where('status', 'completed')->where('completed_at', '>=', $monthStart)->count(),
                'unassignedUpcoming' => Booking::active()->whereDate('event_date', '>=', StudioClock::today())->whereDoesntHave('assignments')->count(),
            ],
            'employees' => $byEmployee,
        ]);
    }
}
