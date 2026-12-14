<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use Illuminate\Support\Facades\Http;
use LogicException;
use Tests\TestCase;

class AdminSettingsTest extends TestCase
{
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
        // Business reports are owner only.
        $this->actAsReceptionist();
        $this->assertApiError($this->getJson('/api/admin/reports'), 403, 'FORBIDDEN');
        $this->actAsOwner();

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
        $this->assertApiError($this->getJson('/api/admin/activity-log'), 403, 'FORBIDDEN'); // owner only
        $this->actAsOwner();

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
