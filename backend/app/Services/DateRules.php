<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\SiteSetting;
use App\Support\StudioClock;

/**
 * Event-date validation evaluated in studio time.
 */
class DateRules
{
    public const POLICY_KEY = 'booking_policies';

    public const DEFAULT_POLICIES = [
        'booking_min_days_ahead' => 0,
        'period_end_times' => ['morning' => '12:00', 'afternoon' => '17:00', 'evening' => '23:59'],
    ];

    public function policies(): array
    {
        $stored = SiteSetting::get(self::POLICY_KEY, []);

        return array_replace_recursive(self::DEFAULT_POLICIES, is_array($stored) ? $stored : []);
    }

    /**
     * @param  int  $minDaysAhead  advance notice required (0 = today allowed)
     * @param  string|null  $period  when booking today, the period must not have ended yet
     */
    public function assertBookable(?string $date, int $minDaysAhead = 0, ?string $period = null): void
    {
        $this->assertNotPast($date);

        if ($minDaysAhead > 0 && $date < StudioClock::addDays(StudioClock::today(), $minDaysAhead)) {
            throw new ApiException(
                'TOO_SOON',
                sprintf('Bookings require at least %d day%s advance notice.', $minDaysAhead, $minDaysAhead > 1 ? 's' : ''),
                400,
                'errors.invalidDate'
            );
        }

        if ($period !== null && $date === StudioClock::today()) {
            $endTimes = $this->policies()['period_end_times'];
            $end = $endTimes[$period === 'full_day' ? 'evening' : $period] ?? null;
            if ($end && StudioClock::hasTimePassed($end)) {
                throw new ApiException(
                    'PERIOD_PASSED',
                    'This time period has already ended today. Please choose a later period or date.',
                    400,
                    'errors.periodPassed'
                );
            }
        }
    }

    public function assertNotPast(?string $date, string $pastMessage = 'This date has passed. Please choose a future date.'): void
    {
        if (! is_string($date) || ! StudioClock::isValidDate($date)) {
            throw new ApiException('INVALID_FORMAT', 'Date must be in YYYY-MM-DD format', 400, 'errors.invalidDate');
        }

        if ($date < StudioClock::today()) {
            throw new ApiException('DATE_IN_PAST', $pastMessage, 400, 'errors.dateInPast');
        }
    }
}
