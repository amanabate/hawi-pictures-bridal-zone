<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Booking;
use App\Models\ClosedDate;
use App\Models\SiteSetting;
use App\Services\DateRules;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class PublicBookingTest extends TestCase
{
    public function test_creates_pending_booking_with_snapshot_payment_and_audit_entry(): void
    {
        $res = $this->postJson('/api/public/bookings', $this->bookingPayload())->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.payment_status', 'deposit_submitted')
            ->assertJsonPath('data.event_date', '2026-12-15')
            ->assertJsonPath('data.is_duplicate_ref', false);

        $code = $res->json('data.booking_code');
        $this->assertMatchesRegularExpression('/^HAWI-2026-\d{4}$/', $code);

        $booking = Booking::where('booking_code', $code)->firstOrFail();
        $this->assertSame('Package 2 (Paakeejii 2ffaa)', $booking->package_name_snapshot);
        $this->assertSame(36000.0, $booking->package_price_snapshot);
        $this->assertSame(10800.0, $booking->deposit_amount_snapshot); // 30% default deposit
        $this->assertSame('2026-11-22 09:00:00', $booking->hold_expires_at->setTimezone('Africa/Addis_Ababa')->format('Y-m-d H:i:s'));
        $this->assertSame(1, $booking->payments()->count());
        $this->assertSame('TXN-UNIQUE-1', $booking->payments()->first()->reference_number);
        $this->assertTrue(ActivityLog::where('entity_id', $booking->id)->where('title', 'New Booking Received')->exists());
    }

    public function test_normalises_international_phone_and_strips_telegram_at(): void
    {
        $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '+251 911-000-222', 'telegramUsername' => '@hanna_g']))->assertOk();

        $booking = Booking::latest()->first();
        $this->assertSame('0911000222', $booking->phone);
        $this->assertSame('hanna_g', $booking->telegram_username);
    }

    public function test_full_day_label_is_stored_as_full_day(): void
    {
        $this->postJson('/api/public/bookings', $this->bookingPayload([
            'period' => null, 'timeOfDay' => 'Full Day (All Day & Evening)', 'eventDate' => '2026-12-16',
        ]))->assertOk()->assertJsonPath('data.period', 'full_day');
    }

    public function test_multipart_booking_stores_screenshot_privately(): void
    {
        Storage::fake('local');

        $this->post('/api/public/bookings', $this->bookingPayload([
            'phoneOnly' => 'false',
            'screenshot' => UploadedFile::fake()->image('receipt.png', 40, 40),
        ]), ['Accept' => 'application/json'])->assertOk();

        $path = Booking::latest()->first()->payments()->first()->screenshot_path;
        $this->assertMatchesRegularExpression('#^receipts/[0-9a-f-]{36}\.png$#', $path);
        Storage::disk('local')->assertExists($path);
    }

    public function test_rejects_non_image_screenshot_by_content(): void
    {
        $fake = UploadedFile::fake()->createWithContent('receipt.png', str_repeat('<?php echo 1; ?>', 10));

        $this->assertApiError(
            $this->post('/api/public/bookings', $this->bookingPayload(['screenshot' => $fake]), ['Accept' => 'application/json']),
            400, 'INVALID_FILE_TYPE'
        );
    }

    public function test_rejects_oversized_screenshot(): void
    {
        $big = UploadedFile::fake()->image('big.jpg')->size(11 * 1024);

        $this->assertApiError(
            $this->post('/api/public/bookings', $this->bookingPayload(['screenshot' => $big]), ['Accept' => 'application/json']),
            400, 'FILE_TOO_LARGE'
        );
    }

    public function test_validation_errors(): void
    {
        config(['hawi.booking.rate_limit_per_minute' => 100]);
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '12345'])), 400, 'INVALID_PHONE');
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['telegramUsername' => '1bad'])), 400, 'INVALID_TELEGRAM');
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['eventDate' => '2026-11-19'])), 400, 'DATE_IN_PAST');
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['eventDate' => '15/12/2026'])), 400, 'INVALID_FORMAT');
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['packageId' => 'nope'])), 400, 'PACKAGE_NOT_FOUND');
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['customerName' => ''])), 400, 'VALIDATION_ERROR');
        $this->assertSame(7, Booking::count());
    }

    public function test_phone_only_booking_ignores_telegram(): void
    {
        $this->postJson('/api/public/bookings', $this->bookingPayload(['phoneOnly' => true, 'telegramUsername' => '1bad']))->assertOk();
        $this->assertNull(Booking::latest()->first()->telegram_username);
    }

    public function test_daily_limit_fills_a_day_and_released_bookings_free_it(): void
    {
        // Default limit: 2 customer bookings per day (pending + confirmed).
        $this->postJson('/api/public/bookings', $this->bookingPayload())->assertOk();
        $second = $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '0911000333', 'referenceNumber' => 'TXN-2']))->assertOk();
        $this->assertApiError(
            $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '0911000444', 'referenceNumber' => 'TXN-3'])),
            409, 'DATE_FULL'
        );

        $day = collect($this->getJson('/api/public/availability?month=2026-12')->assertOk()->json('data.days'))->firstWhere('date', '2026-12-15');
        $this->assertSame(['date' => '2026-12-15', 'booked' => 2, 'limit' => 2, 'customLimit' => false, 'status' => 'full', 'reason' => null], $day);

        // A rejected booking releases its place.
        Booking::where('booking_code', $second->json('data.booking_code'))->update(['status' => 'rejected']);
        $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '0911000444', 'referenceNumber' => 'TXN-3']))->assertOk();
    }

    public function test_closed_day_is_refused_and_shown(): void
    {
        ClosedDate::create(['date' => '2026-12-15', 'reason' => 'Holiday']);

        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload()), 409, 'DATE_CLOSED');
        $day = collect($this->getJson('/api/public/availability?month=2026-12')->json('data.days'))->firstWhere('date', '2026-12-15');
        $this->assertSame('closed', $day['status']);
        $this->assertSame('Holiday', $day['reason']);
    }

    public function test_availability_validates_month_and_has_no_customer_data(): void
    {
        $this->assertApiError($this->getJson('/api/public/availability?month=2026-13'), 400, 'INVALID_MONTH_FORMAT');
        $res = $this->getJson('/api/public/availability?month=2026-12')->assertOk()
            ->assertJsonPath('data.limit', 2)
            ->assertJsonCount(31, 'data.days');
        $this->assertStringNotContainsString('09', json_encode(array_column($res->json('data.days'), 'booked')));
        $this->assertStringNotContainsStringIgnoringCase('customer', $res->getContent());
    }

    public function test_flags_duplicate_payment_reference(): void
    {
        $this->postJson('/api/public/bookings', $this->bookingPayload(['referenceNumber' => 'REF-777']))->assertOk();
        $this->postJson('/api/public/bookings', $this->bookingPayload([
            'referenceNumber' => ' ref-777 ', 'phone' => '0911000777', 'eventDate' => '2026-12-19',
        ]))->assertOk()->assertJsonPath('data.is_duplicate_ref', true);
    }

    public function test_minimum_notice_policy_and_today_period_cutoff(): void
    {
        SiteSetting::put(DateRules::POLICY_KEY, ['booking_min_days_ahead' => 7] + DateRules::DEFAULT_POLICIES);
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['eventDate' => '2026-11-25'])), 400, 'TOO_SOON');

        SiteSetting::put(DateRules::POLICY_KEY, DateRules::DEFAULT_POLICIES);
        $this->travelTo(now()->setTime(13, 0));
        // Friday 2026-11-20 at 13:00: morning (ends 12:00) is over, evening is not.
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload(['eventDate' => '2026-11-20'])), 400, 'PERIOD_PASSED');
        $this->postJson('/api/public/bookings', $this->bookingPayload(['eventDate' => '2026-11-20', 'period' => 'evening']))->assertOk();
    }

    public function test_honeypot_pretends_success_without_saving(): void
    {
        $this->postJson('/api/public/bookings', $this->bookingPayload(['website' => 'http://spam']))
            ->assertOk()->assertJsonPath('booking_code', 'HAWI-0000');
        $this->assertSame(7, Booking::count());
    }

    public function test_rate_limits_by_ip(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/public/bookings', $this->bookingPayload(['phone' => '091100010'.$i, 'eventDate' => '2026-12-19']));
        }
        $this->assertApiError($this->postJson('/api/public/bookings', $this->bookingPayload()), 429, 'RATE_LIMIT_EXCEEDED');
    }

    public function test_status_check_requires_matching_code_and_phone(): void
    {
        $this->getJson('/api/public/bookings/check?code=hawi-2026-9142&phone=+251911245892')->assertOk()
            ->assertJsonPath('data.status', 'confirmed')
            ->assertJsonPath('data.event_date', '2026-11-14')
            ->assertJsonMissingPath('data.phone');

        $this->assertApiError($this->getJson('/api/public/bookings/check?code=HAWI-2026-9142&phone=0900000000'), 404, 'BOOKING_NOT_FOUND');
        $this->assertApiError($this->getJson('/api/public/bookings/check?code=HAWI-2026-9142'), 400, 'MISSING_CREDENTIALS');
    }
}
