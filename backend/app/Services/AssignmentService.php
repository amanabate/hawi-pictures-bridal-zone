<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Booking;
use App\Models\BookingAssignment;
use App\Models\Employee;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Who works on which booking, and their progress.
 *
 * - Only active camera men and makeup artists can be assigned.
 * - One person cannot work two active bookings at the same time (same date and overlapping period;
 *   a full-day booking overlaps everything that day).
 * - Completed work is history: it cannot be unassigned, and only the assigned employee can move
 *   their own assignment forward (pending → in progress → completed).
 */
class AssignmentService
{
    public function __construct(
        private readonly ActivityLogger $logger,
        private readonly StudioNotifier $notifier,
    ) {}

    /**
     * Sets the booking's team to exactly these employees (adds the new ones, removes the others).
     * Keeps `assigned_staff_names` in step for screens that show names only.
     *
     * @param  array<int|string>  $employeeIds
     */
    public function sync(Booking $booking, array $employeeIds, User $actor): Booking
    {
        $ids = collect($employeeIds)->map(fn ($id) => (int) $id)->filter()->unique()->values();
        $employees = Employee::whereIn('id', $ids)->get()->keyBy('id');

        foreach ($ids as $id) {
            $e = $employees->get($id);
            if (! $e || $e->status !== 'active' || ! $e->isAssignable()) {
                throw new ApiException('EMPLOYEE_NOT_ASSIGNABLE', 'Only active camera men and makeup artists can be assigned to bookings.', 400, 'validation.invalid_input');
            }
        }
        if ($booking->isClosed() && $ids->isNotEmpty()) {
            throw new ApiException('BOOKING_CLOSED', 'This booking is '.$booking->status.'; nobody can be assigned to it.', 409, 'errors.invalid_action');
        }

        return DB::transaction(function () use ($booking, $ids, $employees, $actor) {
            $current = $booking->assignments()->lockForUpdate()->get()->keyBy('employee_id');
            $added = $ids->diff($current->keys())->map(fn ($id) => $employees->get($id));
            $removed = $current->except($ids->all());

            if ($done = $removed->firstWhere('status', 'completed')) {
                throw new ApiException('ASSIGNMENT_COMPLETED', 'Completed work stays on the booking; it cannot be unassigned.', 409, 'errors.invalid_action');
            }

            foreach ($added as $employee) {
                if ($clash = $this->conflictFor($employee, $booking)) {
                    throw new ApiException(
                        'ASSIGNMENT_CONFLICT',
                        sprintf('%s is already assigned to %s on %s (%s). Choose someone else or change that booking first.',
                            $employee->full_name, $clash->booking_code, $clash->event_date->toDateString(), str_replace('_', ' ', $clash->period)),
                        409,
                        'errors.invalid_action'
                    );
                }
            }

            foreach ($removed as $assignment) {
                $assignment->delete();
            }
            foreach ($added as $employee) {
                $booking->assignments()->create([
                    'employee_id' => $employee->id,
                    'role' => $employee->role,
                    'status' => 'pending',
                    'assigned_by' => $actor->id,
                ]);
            }

            $team = $booking->assignments()->with('employee')->get();
            $booking->assigned_staff_names = $team->map(fn ($a) => $a->employee->full_name)->values()->all();
            $booking->save();

            if ($added->isNotEmpty() || $removed->isNotEmpty()) {
                $this->logger->log(
                    'BOOKING_ASSIGN_STAFF', 'Staff Assigned', 'bookings', 'bookings', $booking->id,
                    sprintf('%s: team is now [%s].', $booking->booking_code, implode(', ', $booking->assigned_staff_names) ?: 'nobody'),
                    ['employees' => $current->keys()->values()->all()], ['employees' => $ids->all()]
                );
            }

            foreach ($added as $employee) {
                $this->notifier->send(
                    $employee->user()->get(), 'assignment_new', 'New assignment',
                    sprintf('You are assigned to %s (%s).', StudioNotifier::bookingLine($booking), $booking->package_name_snapshot),
                    StudioNotifier::bookingExtra($booking)
                );
            }
            foreach ($removed as $assignment) {
                $this->notifier->send(
                    User::whereKey($assignment->employee?->user_id)->get(), 'assignment_removed', 'Assignment removed',
                    sprintf('You are no longer assigned to %s.', StudioNotifier::bookingLine($booking)),
                    StudioNotifier::bookingExtra($booking)
                );
            }

            return $booking->fresh(['payments', 'assignments.employee', 'assignments.completer']);
        });
    }

    /** Another active booking of this employee at the same date and overlapping period, if any. */
    public function conflictFor(Employee $employee, Booking $booking): ?Booking
    {
        return $this->busyBookings($employee->id, $booking->event_date->toDateString(), $booking->period, $booking->id)->first();
    }

    /** Active bookings that keep an employee busy on a date/period (excluding one booking). */
    public function busyBookings(int $employeeId, string $date, string $period, ?string $exceptBookingId = null): Collection
    {
        return Booking::active()
            ->when($exceptBookingId, fn ($q) => $q->where('id', '!=', $exceptBookingId))
            ->whereDate('event_date', $date)
            ->when($period !== 'full_day', fn ($q) => $q->whereIn('period', [$period, 'full_day']))
            ->whereHas('assignments', fn ($q) => $q->where('employee_id', $employeeId)->where('status', '!=', 'completed'))
            ->orderBy('booking_code')
            ->get();
    }

    /**
     * The assigned employee reports progress on their own assignment.
     *
     * @param  'in_progress'|'completed'  $status
     */
    public function progress(BookingAssignment $assignment, User $user, string $status, ?string $note): BookingAssignment
    {
        $employee = $user->employee;
        if (! $employee || $assignment->employee_id !== $employee->id) {
            throw new ApiException('FORBIDDEN', 'You can only update your own assignments.', 403, 'errors.forbidden');
        }

        return DB::transaction(function () use ($assignment, $user, $employee, $status, $note) {
            $locked = BookingAssignment::whereKey($assignment->id)->lockForUpdate()->firstOrFail();
            $booking = $locked->booking;

            if ($booking->isClosed()) {
                throw new ApiException('BOOKING_CLOSED', 'This booking was '.$booking->status.'; its work can no longer be updated.', 409, 'errors.invalid_action');
            }
            if ($locked->status === 'completed') {
                throw new ApiException('ALREADY_COMPLETED', 'This work is already marked as completed.', 409, 'errors.invalid_action');
            }
            if ($status === 'in_progress' && $locked->status === 'in_progress') {
                return $locked->load(['booking', 'completer']);
            }

            $note = trim((string) $note);
            if ($status === 'in_progress') {
                $locked->fill(['status' => 'in_progress', 'started_at' => now()]);
            } else {
                $locked->fill([
                    'status' => 'completed',
                    'started_at' => $locked->started_at ?? now(),
                    'completed_at' => now(),
                    'completed_by' => $user->id,
                    'completion_note' => $note !== '' ? $note : null,
                ]);
            }
            $locked->save();

            $what = $locked->role === 'makeup_artist' ? 'makeup' : 'photography';
            $verb = $status === 'completed' ? 'completed' : 'started';
            $this->logger->log(
                $status === 'completed' ? 'ASSIGNMENT_COMPLETED' : 'ASSIGNMENT_STARTED',
                $status === 'completed' ? 'Assigned Work Completed' : 'Assigned Work Started',
                'bookings', 'booking_assignments', (string) $locked->id,
                sprintf('%s (%s) %s the %s work for %s.%s', $employee->full_name, $employee->roleLabel(), $verb, $what, $booking->booking_code,
                    $locked->completion_note ? ' Note: '.$locked->completion_note : ''),
                null, ['status' => $locked->status, 'employee' => $employee->employee_code],
                $employee->full_name
            );

            if ($status === 'completed') {
                $this->notifier->send(
                    $this->notifier->bookingDesk(), 'assignment_completed', 'Assigned work completed',
                    sprintf('%s (%s) completed the %s work for %s.%s', $employee->full_name, $employee->roleLabel(), $what,
                        StudioNotifier::bookingLine($booking), $locked->completion_note ? ' Note: '.$locked->completion_note : ''),
                    StudioNotifier::bookingExtra($booking, ['assignmentId' => $locked->id, 'employeeName' => $employee->full_name])
                );
            }

            return $locked->load(['booking', 'completer']);
        });
    }

    /** Admin/receptionist view of one assignment. */
    public static function present(BookingAssignment $a): array
    {
        return [
            'id' => $a->id,
            'employeeId' => $a->employee_id,
            'employeeName' => $a->employee?->full_name,
            'employeeCode' => $a->employee?->employee_code,
            'role' => $a->role,
            'roleLabel' => Employee::ROLE_LABELS[$a->role] ?? $a->role,
            'status' => $a->status,
            'assignedAt' => $a->created_at?->toIso8601ZuluString(),
            'startedAt' => $a->started_at?->toIso8601ZuluString(),
            'completedAt' => $a->completed_at?->toIso8601ZuluString(),
            'completedBy' => $a->completer?->name,
            'completionNote' => $a->completion_note,
        ];
    }
}
