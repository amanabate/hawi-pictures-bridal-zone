<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\BlockedDate;
use App\Models\CapacityOverride;
use App\Models\CapacityRule;
use Illuminate\Support\Facades\Http;
use LogicException;
use Tests\TestCase;

class AdminSettingsTest extends TestCase
{
    public function test_capacity_show_returns_ui_settings_shape(): void
    {
        $this->actAsReceptionist();

        $this->getJson('/api/admin/capacity')->assertOk()
            ->assertJsonPath('data.settings.defaultMaxEventsPerDay', 3)
            ->assertJsonPath('data.settings.defaultPeriodLimits.morning', 1)
            ->assertJsonPath('data.settings.weekdayLimits.6', 4)
            ->assertJsonPath('data.settings.dateOverrides.2026-11-14.maxEvents', 3)
            ->assertJsonPath('data.settings.blockedDates.2026-12-25.reason', 'Christmas Holiday - Studio Closed')
            ->assertJsonPath('data.settings.expirationHours', 48)
            ->assertJsonPath('data.rules.default_per_period', 1)
            ->assertJsonCount(3, 'data.blockedDates');
    }

    public function test_capacity_permissions_per_action(): void
    {
        $this->actAsReceptionist();
        $this->assertApiError($this->postJson('/api/admin/capacity', ['action' => 'update_rules', 'defaultPerDay' => 9]), 403, 'FORBIDDEN');
        $this->assertApiError($this->postJson('/api/admin/capacity', ['action' => 'set_override', 'date' => '2026-12-31', 'maxPerDay' => 5]), 403, 'FORBIDDEN');

        $this->postJson('/api/admin/capacity', ['action' => 'block_date', 'date' => '2026-12-31', 'reason' => 'New year'])->assertOk()
            ->assertJsonPath('data.settings.blockedDates.2026-12-31.reason', 'New year');
        $this->postJson('/api/admin/capacity', ['action' => 'unblock_date', 'date' => '2026-12-31'])->assertOk();
        $this->assertFalse(BlockedDate::where('date', '2026-12-31')->exists());

        $this->postJson('/api/admin/capacity', ['action' => 'update_templates', 'telegramTemplates' => ['en' => 'Hi [Name]']])->assertOk()
            ->assertJsonPath('data.settings.telegramTemplates.en', 'Hi [Name]');
        $this->assertStringStartsWith('Akkam', CapacityRule::current()->telegram_templates['om']);
    }

    public function test_owner_updates_rules_and_overrides(): void
    {
        $this->actAsOwner();

        $this->postJson('/api/admin/capacity', [
            'action' => 'update_rules', 'defaultPerDay' => 5,
            'defaultPeriodLimits' => ['morning' => 2, 'afternoon' => 2, 'evening' => 3],
            'perWeekday' => ['0' => 3, '1' => 1, '2' => 2, '3' => 1, '4' => 2, '5' => 3, '6' => 6],
            'expirationHours' => 24, 'serviceLimits' => ['photographyTeams' => 4],
        ])->assertOk()
            ->assertJsonPath('data.settings.defaultPeriodLimits.evening', 3)
            ->assertJsonPath('data.settings.weekdayLimits.2', 2)
            ->assertJsonPath('data.settings.expirationHours', 24)
            ->assertJsonPath('data.settings.serviceLimits.photographyTeams', 4)
            ->assertJsonPath('data.settings.serviceLimits.makeupArtists', 2);

        $this->postJson('/api/admin/capacity', ['action' => 'set_override', 'date' => '2026-12-15', 'maxPerDay' => 2, 'note' => 'Extra crew'])->assertOk();
        $day = collect($this->getJson('/api/public/availability?month=2026-12')->json('data.days'))->firstWhere('date', '2026-12-15');
        $this->assertSame(2, $day['maxCapacity']);
        $this->assertSame('Extra crew', $day['overrideNote']);

        $this->postJson('/api/admin/capacity', ['action' => 'delete_override', 'date' => '2026-12-15'])->assertOk();
        $this->assertNull(CapacityOverride::find('2026-12-15'));

        $this->assertApiError($this->postJson('/api/admin/capacity', ['action' => 'update_rules', 'defaultPerDay' => 0]), 400, 'VALIDATION_ERROR');
        $this->assertApiError($this->postJson('/api/admin/capacity', ['action' => 'nope']), 400, 'INVALID_ACTION');
    }

    public function test_booking_policies_are_owner_only_and_validated(): void
    {
        $this->actAsReceptionist();
        $this->assertApiError($this->putJson('/api/admin/settings', ['booking_min_days_ahead' => 3]), 403, 'FORBIDDEN');

        $this->actAsOwner();
        $this->putJson('/api/admin/settings', ['booking_min_days_ahead' => 3, 'period_end_times' => ['morning' => '11:30']])->assertOk()
            ->assertJsonPath('data.booking_min_days_ahead', 3)
            ->assertJsonPath('data.period_end_times.morning', '11:30')
            ->assertJsonPath('data.period_end_times.evening', '23:59');
        $this->getJson('/api/admin/settings')->assertJsonPath('data.booking_min_days_ahead', 3);

        $this->assertApiError($this->putJson('/api/admin/settings', ['booking_min_days_ahead' => 400]), 400, 'VALIDATION_ERROR');
        $this->assertApiError($this->putJson('/api/admin/settings', ['period_end_times' => ['evening' => '25:00']]), 400, 'VALIDATION_ERROR');
    }

    public function test_reports_summary_and_csv_export(): void
    {
        $this->actAsReceptionist();

        $this->getJson('/api/admin/reports')->assertOk()
            ->assertJsonPath('data.summary.totalBookings', 7)
            ->assertJsonPath('data.summary.confirmedCount', 2)
            ->assertJsonPath('data.summary.pendingCount', 2)
            ->assertJsonPath('data.summary.completedCount', 1)
            ->assertJsonCount(7, 'data.popularPackages');

        $this->postJson('/api/public/bookings', $this->bookingPayload(['customerName' => '=HYPERLINK("http://evil")']))->assertOk();
        $csv = $this->get('/api/admin/reports?export=csv')->assertOk()->assertHeader('Content-Type', 'text/csv; charset=utf-8')->streamedContent();
        $this->assertStringStartsWith('"Booking Code","Customer Name"', $csv);
        $this->assertStringContainsString('"\'=HYPERLINK(""http://evil"")"', $csv);
        $this->assertSame(9, substr_count(trim($csv), "\n") + 1); // header + 8 bookings
    }

    public function test_activity_log_lists_entries_and_is_immutable(): void
    {
        $this->actAsReceptionist();
        $this->patchJson('/api/admin/bookings/HAWI-2026-8319', ['action' => 'confirm'])->assertOk();

        $entry = $this->getJson('/api/admin/activity-log?limit=1')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.title', 'Booking Confirmed')
            ->assertJsonPath('data.0.category', 'bookings')
            ->assertJsonPath('data.0.actor_name', 'Receptionist')
            ->assertJsonPath('data.0.before.status', 'pending')
            ->assertJsonPath('data.0.after.status', 'confirmed')
            ->json('data.0');

        $log = ActivityLog::find($entry['id']);
        $this->expectException(LogicException::class);
        $log->update(['details' => 'tampered']);
    }

    public function test_cron_requires_secret_and_alerts_owner(): void
    {
        $this->assertApiError($this->postJson('/api/cron/expire-bookings'), 401, 'UNAUTHORIZED_CRON');

        config(['hawi.cron_secret' => 'cron-s3cret', 'hawi.telegram.bot_token' => 'BOT', 'hawi.telegram.owner_chat_id' => '42']);
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true])]);

        $this->assertApiError($this->postJson('/api/cron/expire-bookings', [], ['Authorization' => 'Bearer wrong']), 401, 'UNAUTHORIZED_CRON');
        $this->getJson('/api/cron/expire-bookings', ['Authorization' => 'Bearer cron-s3cret'])->assertOk()
            ->assertJsonPath('data.expiredCount', 2)
            ->assertJsonPath('data.expiredCodes', ['HAWI-2026-8319', 'HAWI-2026-6412']);

        Http::assertSent(fn ($req) => $req->url() === 'https://api.telegram.org/botBOT/sendMessage'
            && $req['chat_id'] === '42' && str_contains($req['text'], 'Expired holds (48h): 2'));
    }
}
