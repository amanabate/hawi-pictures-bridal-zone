<?php

namespace Tests\Feature;

use App\Models\Booking;
use Tests\TestCase;

class AvailabilityTest extends TestCase
{
    private function day(string $date): array
    {
        $days = $this->getJson('/api/public/availability?month='.substr($date, 0, 7))->assertOk()->json('data.days');

        return collect($days)->firstWhere('date', $date);
    }

    public function test_rejects_bad_month_format(): void
    {
        $this->assertApiError($this->getJson('/api/public/availability?month=2026-13'), 400, 'INVALID_MONTH_FORMAT');
    }

    public function test_returns_every_day_of_the_month(): void
    {
        $this->getJson('/api/public/availability?month=2026-12')->assertOk()
            ->assertJsonPath('data.month', '2026-12')
            ->assertJsonCount(31, 'data.days');
    }

    public function test_blocked_date(): void
    {
        $day = $this->day('2026-12-25');
        $this->assertSame('blocked', $day['status']);
        $this->assertTrue($day['isBlocked']);
        $this->assertSame('Christmas Holiday - Studio Closed', $day['blockedReason']);
    }

    public function test_weekday_limit_and_override(): void
    {
        $tuesday = $this->day('2026-12-15');
        $this->assertSame(1, $tuesday['maxCapacity']);
        $this->assertSame('limited', $tuesday['status']); // one slot left

        // 2026-12-05 has an override of 4 and one pending full-day demo booking.
        $override = $this->day('2026-12-05');
        $this->assertTrue($override['hasOverride']);
        $this->assertSame(4, $override['maxCapacity']);
        $this->assertSame(1, $override['bookedCount']);
        $this->assertSame(1, $override['periodCounts']['full_day']);
    }

    public function test_full_day_booking_fills_every_period_and_released_statuses_do_not_count(): void
    {
        $day = $this->day('2026-11-28'); // Saturday, confirmed "3 Full Days" demo booking
        $this->assertSame(4, $day['maxCapacity']);
        $this->assertSame(['morning', 'afternoon', 'evening'], $day['fullPeriods']);
        $this->assertTrue($day['periodStats']['morning']['isFull']);

        Booking::where('booking_code', 'HAWI-2026-7840')->update(['status' => 'cancelled']);
        $day = $this->day('2026-11-28');
        $this->assertSame(0, $day['bookedCount']);
        $this->assertSame('available', $day['status']);
    }

    public function test_response_contains_no_customer_data(): void
    {
        $json = $this->getJson('/api/public/availability?month=2026-11')->getContent();
        $this->assertStringNotContainsString('Selam', $json);
        $this->assertStringNotContainsString('0911245892', $json);
    }
}
