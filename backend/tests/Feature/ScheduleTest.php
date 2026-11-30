<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\ClosedDate;
use Tests\TestCase;

class ScheduleTest extends TestCase
{
    public function test_owner_sets_daily_limit_and_receptionist_cannot(): void
    {
        $this->actAsReceptionist();
        $this->assertApiError($this->putJson('/api/admin/schedule/limit', ['limit' => 3]), 403, 'FORBIDDEN');

        $this->actAsOwner();
        $this->putJson('/api/admin/schedule/limit', ['limit' => 0])->assertStatus(400);
        $this->putJson('/api/admin/schedule/limit', ['limit' => 21])->assertStatus(400);
        $this->putJson('/api/admin/schedule/limit', ['limit' => 3])->assertOk()->assertJsonPath('data.limit', 3);
        $this->getJson('/api/public/availability?month=2026-12')->assertJsonPath('data.limit', 3);
        $this->assertTrue(ActivityLog::where('title', 'Daily Booking Limit Updated')->exists());

        // Three customer bookings now fit on one day.
        $this->app['auth']->forgetGuards();
        foreach (['0911000111', '0911000222', '0911000333'] as $i => $phone) {
            $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => $phone, 'referenceNumber' => "TXN-$i"]))->assertOk();
        }
        $this->assertApiError(
            $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '0911000444', 'referenceNumber' => 'TXN-9'])),
            409, 'DATE_FULL'
        );
    }

    public function test_receptionist_closes_and_reopens_a_day(): void
    {
        $this->actAsReceptionist();
        $this->postJson('/api/admin/schedule/closed-dates', ['date' => '2026-12-25', 'reason' => 'Christmas'])->assertOk()
            ->assertJsonPath('data.closedDates.0', ['date' => '2026-12-25', 'reason' => 'Christmas']);
        $this->assertApiError($this->postJson('/api/admin/schedule/closed-dates', ['date' => '2026-11-01']), 400, 'DATE_IN_PAST');

        $this->deleteJson('/api/admin/schedule/closed-dates/2026-12-25')->assertOk()->assertJsonCount(0, 'data.closedDates');
        $this->assertFalse(ClosedDate::whereDate('date', '2026-12-25')->exists());
        $this->assertTrue(ActivityLog::where('title', 'Day Closed')->exists());
        $this->assertTrue(ActivityLog::where('title', 'Day Reopened')->exists());
    }

    public function test_studio_bookings_are_not_limited(): void
    {
        ClosedDate::create(['date' => '2026-12-15', 'reason' => 'Private shoot']);
        $this->actAsReceptionist();
        $this->postJson('/api/admin/bookings', [
            'customerName' => 'Walk-in', 'phone' => '0922000111', 'packageId' => 'special-package',
            'eventDate' => '2026-12-15', 'status' => 'confirmed',
        ])->assertOk();
    }

    public function test_schedule_requires_staff_login(): void
    {
        $this->assertApiError($this->getJson('/api/admin/schedule'), 401, 'UNAUTHENTICATED');
        $this->assertApiError($this->postJson('/api/admin/schedule/closed-dates', ['date' => '2026-12-25']), 401, 'UNAUTHENTICATED');
    }

    public function test_owner_sets_a_day_limit_that_overrides_the_daily_limit(): void
    {
        $this->actAsOwner();
        $this->putJson('/api/admin/schedule/day-limits/2026-12-15', ['limit' => 3])->assertOk()
            ->assertJsonPath('data.dayLimits.0', ['date' => '2026-12-15', 'limit' => 3]);
        $this->putJson('/api/admin/schedule/day-limits/2026-12-15', ['limit' => 0])->assertStatus(400);
        $this->assertApiError($this->putJson('/api/admin/schedule/day-limits/2026-11-01', ['limit' => 2]), 400, 'DATE_IN_PAST');
        $this->assertTrue(ActivityLog::where('title', 'Day Limit Set')->exists());

        $this->app['auth']->forgetGuards();
        $day = collect($this->getJson('/api/public/availability?month=2026-12')->json('data.days'))->firstWhere('date', '2026-12-15');
        $this->assertSame([3, true], [$day['limit'], $day['customLimit']]);
        $other = collect($this->getJson('/api/public/availability?month=2026-12')->json('data.days'))->firstWhere('date', '2026-12-16');
        $this->assertSame([2, false], [$other['limit'], $other['customLimit']]);

        // three fit on the 15th (daily limit is 2), the fourth is refused
        foreach (['0911000111', '0911000222', '0911000333'] as $i => $phone) {
            $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => $phone, 'referenceNumber' => "TXN-$i"]))->assertOk();
        }
        $this->assertApiError(
            $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '0911000444', 'referenceNumber' => 'TXN-9'])),
            409, 'DATE_FULL'
        );
    }

    public function test_a_lower_day_limit_fills_the_day_sooner_and_reset_restores_the_default(): void
    {
        $this->actAsOwner();
        $this->putJson('/api/admin/schedule/day-limits/2026-12-15', ['limit' => 1])->assertOk();
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/public/bookings', $this->bookingPayload())->assertOk();
        $this->assertApiError(
            $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '0911000222', 'referenceNumber' => 'TXN-2'])),
            409, 'DATE_FULL'
        );

        $this->actAsOwner();
        $this->deleteJson('/api/admin/schedule/day-limits/2026-12-15')->assertOk()->assertJsonCount(0, 'data.dayLimits');
        $this->assertTrue(ActivityLog::where('title', 'Day Limit Reset')->exists());
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '0911000222', 'referenceNumber' => 'TXN-2']))->assertOk();
    }

    public function test_receptionist_cannot_change_day_limits(): void
    {
        $this->actAsReceptionist();
        $this->assertApiError($this->putJson('/api/admin/schedule/day-limits/2026-12-15', ['limit' => 5]), 403, 'FORBIDDEN');
        $this->assertApiError($this->deleteJson('/api/admin/schedule/day-limits/2026-12-15'), 403, 'FORBIDDEN');
    }
}
