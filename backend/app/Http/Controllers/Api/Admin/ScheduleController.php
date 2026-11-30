<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\ClosedDate;
use App\Models\SiteSetting;
use App\Services\ActivityLogger;
use App\Services\DateRules;
use App\Services\DayAvailability;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Daily booking limit (owner) and closed days (owner and receptionist).
 * The month view itself comes from GET /api/public/availability.
 */
class ScheduleController extends Controller
{
    public function __construct(private readonly ActivityLogger $logger) {}

    public function show(DayAvailability $availability): JsonResponse
    {
        return $this->ok($availability);
    }

    public function updateLimit(Request $request, DayAvailability $availability): JsonResponse
    {
        if (! $request->user()->isOwner()) {
            throw new ApiException('FORBIDDEN', 'Only the Studio Owner can change the daily booking limit.', 403, 'errors.forbidden');
        }
        $data = $request->validate([
            'limit' => ['required', 'integer', 'min:1', 'max:'.DayAvailability::MAX_LIMIT],
        ], ['limit.*' => 'The daily limit must be a whole number from 1 to '.DayAvailability::MAX_LIMIT.'.']);

        $before = $availability->limit();
        SiteSetting::put(DayAvailability::LIMIT_KEY, $data['limit'], $request->user()->id);
        $this->logger->log(
            'DAILY_LIMIT_UPDATED', 'Daily Booking Limit Updated', 'system', 'site_settings', DayAvailability::LIMIT_KEY,
            "Bookings per day changed from {$before} to {$data['limit']}.",
            ['limit' => $before], ['limit' => $data['limit']]
        );

        return $this->ok($availability);
    }

    public function close(Request $request, DateRules $dates, DayAvailability $availability): JsonResponse
    {
        $data = $request->validate([
            'date' => ['required', 'string'],
            'reason' => ['nullable', 'string', 'max:255'],
        ]);
        $dates->assertNotPast($data['date'], 'Past dates cannot be closed.');

        ClosedDate::updateOrCreate(
            ['date' => $data['date']],
            ['reason' => trim((string) ($data['reason'] ?? '')) ?: null, 'closed_by' => $request->user()->id]
        );
        $this->logger->log(
            'DATE_CLOSED', 'Day Closed', 'system', 'closed_dates', $data['date'],
            "Closed {$data['date']} to customer bookings".(($data['reason'] ?? '') ? " ({$data['reason']})." : '.'),
            null, ['date' => $data['date'], 'reason' => $data['reason'] ?? null]
        );

        return $this->ok($availability);
    }

    public function reopen(string $date, DayAvailability $availability): JsonResponse
    {
        $closed = ClosedDate::whereDate('date', $date)->first();
        if ($closed) {
            $closed->delete();
            $this->logger->log(
                'DATE_REOPENED', 'Day Reopened', 'system', 'closed_dates', $date,
                "Reopened {$date} for customer bookings.",
                ['date' => $date, 'reason' => $closed->reason], null
            );
        }

        return $this->ok($availability);
    }

    private function ok(DayAvailability $availability): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'limit' => $availability->limit(),
            'maxLimit' => DayAvailability::MAX_LIMIT,
            'closedDates' => ClosedDate::orderBy('date')->get()->map(fn ($c) => [
                'date' => $c->date->toDateString(),
                'reason' => $c->reason,
            ])->values(),
        ]]);
    }
}
