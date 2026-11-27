<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\BlockedDate;
use App\Models\Booking;
use App\Models\CapacityOverride;
use App\Models\CapacityRule;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Date capacity evaluation.
 *
 * Priority: blocked date > per-date override > weekday limit > default per day.
 * Pending and confirmed bookings hold a slot; a full-day booking occupies the
 * morning, afternoon and evening periods.
 */
class CapacityService
{
    private const PERIODS = ['morning', 'afternoon', 'evening'];

    /** Capacity for one date. */
    public function forDate(string $date, ?string $excludeBookingId = null): array
    {
        return $this->evaluateRange($date, $date, $excludeBookingId)[$date];
    }

    /** Capacity for every day of a YYYY-MM month, in date order. */
    public function forMonth(string $month): array
    {
        $start = CarbonImmutable::createFromFormat('!Y-m', $month);

        return array_values($this->evaluateRange($start->toDateString(), $start->endOfMonth()->toDateString()));
    }

    /**
     * Throws DATE_BLOCKED / DATE_UNAVAILABLE when a new booking does not fit.
     * Call inside the per-date lock so the counts cannot change underneath.
     */
    public function assertFits(string $date, string $period, ?string $excludeBookingId = null): void
    {
        $day = $this->forDate($date, $excludeBookingId);

        if ($day['isBlocked']) {
            throw new ApiException(
                'DATE_BLOCKED',
                'This date is blocked for studio bookings: '.$day['blockedReason'],
                409,
                'errors.date_blocked'
            );
        }

        if ($day['isFull']) {
            throw new ApiException(
                'DATE_UNAVAILABLE',
                'This date just became unavailable, please choose another.',
                409,
                'errors.date_unavailable'
            );
        }

        // Mirrors the booking form: full day needs room in the morning and afternoon.
        $needed = $period === 'full_day' ? ['morning', 'afternoon'] : [$period];
        foreach ($needed as $p) {
            if ($day['periodStats'][$p]['isFull']) {
                throw new ApiException(
                    'DATE_UNAVAILABLE',
                    'The selected time period is already fully booked for this date.',
                    409,
                    'errors.period_unavailable'
                );
            }
        }
    }

    /** @return array<string, array> keyed by YYYY-MM-DD */
    private function evaluateRange(string $from, string $to, ?string $excludeBookingId = null): array
    {
        $rules = CapacityRule::current();
        $overrides = CapacityOverride::whereBetween('date', [$from, $to])->get()->keyBy(fn ($o) => (string) $o->date);
        $blocked = BlockedDate::whereBetween('date', [$from, $to])->get()->keyBy(fn ($b) => (string) $b->date);

        /** @var Collection<string, Collection> $bookings */
        $bookings = Booking::active()
            ->whereBetween('event_date', [$from, $to])
            ->when($excludeBookingId, fn ($q) => $q->where('id', '!=', $excludeBookingId))
            ->get(['id', 'event_date', 'period'])
            ->groupBy(fn (Booking $b) => $b->event_date->toDateString());

        $result = [];
        for ($d = CarbonImmutable::parse($from); $d->lte(CarbonImmutable::parse($to)); $d = $d->addDay()) {
            $date = $d->toDateString();
            $result[$date] = $this->evaluateDay(
                $date,
                (int) $d->dayOfWeek,
                $rules,
                $overrides->get($date),
                $blocked->get($date),
                $bookings->get($date, collect())
            );
        }

        return $result;
    }

    private function evaluateDay(
        string $date,
        int $weekday,
        CapacityRule $rules,
        ?CapacityOverride $override,
        ?BlockedDate $blocked,
        Collection $bookings,
    ): array {
        $maxCapacity = $override?->max_per_day
            ?? (int) ($rules->per_weekday[(string) $weekday] ?? $rules->default_per_day);

        $periodCounts = ['morning' => 0, 'afternoon' => 0, 'evening' => 0, 'full_day' => 0];
        foreach ($bookings as $booking) {
            $periodCounts[$booking->period]++;
        }

        $bookedCount = $bookings->count();
        $isBlocked = $blocked !== null;
        $isFull = $isBlocked || $bookedCount >= $maxCapacity;
        $remaining = max(0, $maxCapacity - $bookedCount);
        $isLimited = ! $isFull && $remaining <= 1;

        $periodStats = [];
        $fullPeriods = [];
        foreach (self::PERIODS as $period) {
            $count = $periodCounts[$period] + $periodCounts['full_day'];
            $limit = $override?->max_per_period ?? $rules->periodLimit($period);
            $periodFull = $isFull || $count >= $limit;
            $periodStats[$period] = ['count' => $count, 'max' => $limit, 'isFull' => $periodFull];
            if ($periodFull) {
                $fullPeriods[] = $period;
            }
        }
        if ($isFull) {
            $fullPeriods[] = 'full_day';
        }

        return [
            'date' => $date,
            'status' => $isBlocked ? 'blocked' : ($isFull ? 'full' : ($isLimited ? 'limited' : 'available')),
            'isBlocked' => $isBlocked,
            'blockedReason' => $blocked?->reason,
            'bookedCount' => $bookedCount,
            'maxCapacity' => $isBlocked ? 0 : $maxCapacity,
            'remainingSlots' => $isBlocked ? 0 : $remaining,
            'isFull' => $isFull,
            'isLimited' => $isLimited,
            'isAvailable' => ! $isFull && ! $isLimited,
            'hasOverride' => $override !== null,
            'overrideNote' => $override?->note,
            'fullPeriods' => $fullPeriods,
            'periodCounts' => $periodCounts,
            'periodStats' => $periodStats,
        ];
    }

    /** Capacity configuration in the shape the admin UI edits (CapacitySettings). */
    public function settings(): array
    {
        $rules = CapacityRule::current();

        return [
            'defaultMaxEventsPerDay' => $rules->default_per_day,
            'defaultPeriodLimits' => [
                'morning' => $rules->morning_limit,
                'afternoon' => $rules->afternoon_limit,
                'evening' => $rules->evening_limit,
            ],
            'weekdayLimits' => (object) array_map('intval', $rules->per_weekday),
            'dateOverrides' => (object) CapacityOverride::orderBy('date')->get()->mapWithKeys(fn ($o) => [
                (string) $o->date => array_filter([
                    'date' => (string) $o->date,
                    'maxEvents' => $o->max_per_day,
                    'notes' => $o->note,
                ], fn ($v) => $v !== null),
            ])->all(),
            'blockedDates' => (object) BlockedDate::orderBy('date')->get()->mapWithKeys(fn ($b) => [
                (string) $b->date => [
                    'date' => (string) $b->date,
                    'reason' => $b->reason,
                    'blockedAt' => $b->created_at?->toIso8601ZuluString(),
                ],
            ])->all(),
            'serviceLimits' => $rules->service_limits,
            'expirationHours' => $rules->expiration_hours,
            'telegramTemplates' => $rules->telegram_templates,
        ];
    }
}
