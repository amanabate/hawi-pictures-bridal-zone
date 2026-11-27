<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/**
 * Current date/time in the studio's timezone (Africa/Addis_Ababa).
 */
final class StudioClock
{
    public static function now(): CarbonImmutable
    {
        return CarbonImmutable::now(config('hawi.timezone'));
    }

    public static function today(): string
    {
        return self::now()->toDateString();
    }

    public static function addDays(string $date, int $days): string
    {
        return CarbonImmutable::parse($date, config('hawi.timezone'))->addDays($days)->toDateString();
    }

    public static function isValidDate(string $date): bool
    {
        if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
            return false;
        }
        [$y, $m, $d] = array_map('intval', explode('-', $date));

        return checkdate($m, $d, $y);
    }

    /** Whether HH:mm has already passed today in studio time. */
    public static function hasTimePassed(string $time): bool
    {
        [$h, $m] = array_map('intval', explode(':', $time));
        $now = self::now();

        return $now->greaterThanOrEqualTo($now->setTime($h, $m));
    }

    /** Payload for GET /api/server-date. */
    public static function info(): array
    {
        $now = self::now();

        return [
            'today' => $now->toDateString(),
            'time' => $now->format('H:i:s'),
            'timezone' => config('hawi.timezone'),
            'timestamp' => (int) $now->getTimestampMs(),
        ];
    }
}
