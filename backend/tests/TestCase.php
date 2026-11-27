<?php

namespace Tests;

use App\Models\User;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\TestCase as BaseTestCase;
use Laravel\Sanctum\Sanctum;

abstract class TestCase extends BaseTestCase
{
    use RefreshDatabase;

    /** Seed the full migrated dataset (catalog, settings, capacity, demo bookings). */
    protected bool $seed = true;

    /** Fixed "now" for every test: 2026-11-20 09:00 in Addis Ababa. */
    public const NOW = '2026-11-20 09:00:00';

    protected function setUp(): void
    {
        $now = CarbonImmutable::parse(self::NOW, 'Africa/Addis_Ababa');
        Carbon::setTestNow($now);
        CarbonImmutable::setTestNow($now);

        parent::setUp();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    protected function owner(): User
    {
        return User::where('role', 'owner')->firstOrFail();
    }

    protected function receptionist(): User
    {
        return User::where('role', 'receptionist')->firstOrFail();
    }

    protected function actAsOwner(): User
    {
        return Sanctum::actingAs($this->owner(), ['owner']);
    }

    protected function actAsReceptionist(): User
    {
        return Sanctum::actingAs($this->receptionist(), ['receptionist']);
    }

    /** Minimal valid public-booking payload. */
    protected function bookingPayload(array $overrides = []): array
    {
        return array_merge([
            'customerName' => 'Hanna Girma',
            'phone' => '0911000111',
            'telegramUsername' => 'hanna_girma',
            'phoneOnly' => false,
            'packageId' => 'paakeejii-2ffaa',
            'eventDate' => '2026-12-15', // Tuesday: weekday limit 1
            'period' => 'morning',
            'timeOfDay' => 'Morning (8:00 AM - 12:00 PM)',
            'language' => 'om',
            'paymentMethod' => 'telebirr',
            'paymentMethodLabel' => 'Telebirr',
            'referenceNumber' => 'TXN-UNIQUE-1',
        ], $overrides);
    }

    protected function assertApiError($response, int $status, string $code): void
    {
        $response->assertStatus($status)->assertJsonPath('success', false)->assertJsonPath('error.code', $code);
    }
}
