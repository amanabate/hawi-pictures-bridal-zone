<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Booking;
use App\Models\ClosedDate;
use App\Models\DayLimit;
use App\Models\SiteSetting;
use Carbon\CarbonImmutable;

/**
 * Which days customers can book: each day takes up to the owner's daily
 * limit of pending + confirmed bookings (or that day's own limit when one is
 * set), and closed days take none.
 */
class DayAvailability
{
    public const LIMIT_KEY = 'daily_booking_limit';

    public const DEFAULT_LIMIT = 2;

    public const MAX_LIMIT = 20;

    public function limit(): int
    {
        $value = (int) SiteSetting::get(self::LIMIT_KEY, self::DEFAULT_LIMIT);

        return $value >= 1 ? $value : self::DEFAULT_LIMIT;
    }

    /** Limit for one date: its own limit if the owner set one, otherwise the daily limit. */
    public function limitFor(string $date): int
    {
        return DayLimit::whereDate('date', $date)->value('max_bookings') ?? $this->limit();
    }

    /**
     * Every day of a month with its booked count, limit and status.
     *
     * @return list<array{date: string, booked: int, limit: int, customLimit: bool, status: 'available'|'full'|'closed', reason: ?string}>
     */
    public function month(string $month): array
    {
        $start = CarbonImmutable::createFromFormat('!Y-m', $month);
        $end = $start->endOfMonth();
        $limit = $this->limit();

        $booked = Booking::active()
            ->whereBetween('event_date', [$start->toDateString(), $end->toDateString()])
            ->selectRaw('DATE(event_date) as day, COUNT(*) as total')
            ->groupBy('day')
            ->pluck('total', 'day');

        $closed = ClosedDate::whereBetween('date', [$start->toDateString(), $end->toDateString()])
            ->get()
            ->keyBy(fn ($c) => $c->date->toDateString());

        $custom = DayLimit::whereBetween('date', [$start->toDateString(), $end->toDateString()])
            ->get()
            ->mapWithKeys(fn ($l) => [$l->date->toDateString() => $l->max_bookings]);

        $days = [];
        for ($day = $start; $day <= $end; $day = $day->addDay()) {
            $date = $day->toDateString();
            $count = (int) ($booked[$date] ?? 0);
            $dayLimit = $custom[$date] ?? $limit;
            $days[] = [
                'date' => $date,
                'booked' => $count,
                'limit' => $dayLimit,
                'customLimit' => isset($custom[$date]),
                'status' => isset($closed[$date]) ? 'closed' : ($count >= $dayLimit ? 'full' : 'available'),
                'reason' => $closed[$date]->reason ?? null,
            ];
        }

        return $days;
    }

    /** Refuses a customer booking on a closed or full day. Call inside the date lock. */
    public function assertOpen(string $date): void
    {
        if (ClosedDate::whereDate('date', $date)->exists()) {
            throw new ApiException(
                'DATE_CLOSED',
                'The studio is closed on this date. Please choose another day.',
                409,
                'errors.dateClosed'
            );
        }

        if (Booking::active()->whereDate('event_date', $date)->count() >= $this->limitFor($date)) {
            throw new ApiException(
                'DATE_FULL',
                'This date is fully booked. Please choose another day.',
                409,
                'errors.dateFull'
            );
        }
    }
}
