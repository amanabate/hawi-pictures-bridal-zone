<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\User;
use Carbon\CarbonImmutable;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** "Now" in tests is 2026-11-20 09:00 Addis Ababa (a Friday). */
class FinanceTest extends TestCase
{
    private function pay(float $amount, string $verifiedAtAddis, string $kind = 'deposit', string $method = 'cbe', string $status = 'verified', ?Booking $booking = null): void
    {
        $booking ??= Booking::first();
        $booking->payments()->create([
            'kind' => $kind,
            'amount' => $amount,
            'method' => $method,
            'reference_number' => 'FIN-'.uniqid(),
            'status' => $status,
            'verified_at' => $status === 'verified' ? CarbonImmutable::parse($verifiedAtAddis, 'Africa/Addis_Ababa')->utc() : null,
        ]);
    }

    private function finance(): array
    {
        $this->actAsOwner();

        return $this->getJson('/api/admin/finance')->assertOk()->json('data');
    }

    public function test_periods_count_verified_payments_in_addis_time(): void
    {
        $base = $this->finance()['periods'];

        $this->pay(1000, '2026-11-20 01:30');   // today (22:30 UTC the day before)
        $this->pay(2000, '2026-11-19 23:59');   // yesterday; same week (Mon 16th)
        $this->pay(4000, '2026-11-12 10:00');   // last week; this month
        $this->pay(8000, '2026-10-05 10:00');   // last month; this year
        $this->pay(16000, '2025-06-01 10:00');  // last year
        $this->pay(500, '2026-11-20 08:00', 'deposit', 'cbe', 'submitted'); // not received yet
        $this->pay(300, '2026-11-20 08:30', 'refund');                       // money returned today

        $p = $this->finance()['periods'];
        $this->assertEquals($base['today']['total'] + 1000 - 300, $p['today']['total']);
        $this->assertEquals($base['today']['previous'] + 2000, $p['today']['previous']);
        $this->assertEquals($base['week']['total'] + 1000 + 2000 - 300, $p['week']['total']);
        $this->assertEquals($base['week']['previous'] + 4000, $p['week']['previous']);
        $this->assertEquals($base['month']['total'] + 1000 + 2000 + 4000 - 300, $p['month']['total']);
        $this->assertEquals($base['month']['previous'] + 8000, $p['month']['previous']);
        $this->assertEquals($base['year']['total'] + 1000 + 2000 + 4000 + 8000 - 300, $p['year']['total']);
        $this->assertEquals($base['year']['previous'] + 16000, $p['year']['previous']);
        $this->assertSame('2026-11-16', $p['week']['from']);
    }

    public function test_series_shapes_and_bucketing(): void
    {
        $this->pay(1234, '2026-11-20 01:30');
        $d = $this->finance();

        $this->assertCount(30, $d['series']['daily']);
        $this->assertCount(12, $d['series']['weekly']);
        $this->assertCount(12, $d['series']['monthly']);
        $this->assertCount(5, $d['series']['yearly']);

        $this->assertSame('2026-11-20', end($d['series']['daily'])['key']);
        $this->assertSame('2026-11-16', end($d['series']['weekly'])['key']);
        $this->assertSame('2026-11', end($d['series']['monthly'])['key']);
        $this->assertSame('2026', end($d['series']['yearly'])['key']);
        $this->assertSame('2022', $d['series']['yearly'][0]['key']);
        $this->assertEquals($d['periods']['today']['total'], end($d['series']['daily'])['total']);
        $this->assertEquals($d['periods']['year']['total'], end($d['series']['yearly'])['total']);
    }

    public function test_awaiting_and_to_collect(): void
    {
        $before = $this->finance();
        // a submitted deposit on a booking that is still pending
        $this->pay(700, '2026-11-20 08:00', 'deposit', 'telebirr', 'submitted', Booking::where('status', 'pending')->firstOrFail());
        $after = $this->finance();

        $this->assertEquals($before['awaitingVerification']['total'] + 700, $after['awaitingVerification']['total']);
        $this->assertSame($before['awaitingVerification']['count'] + 1, $after['awaitingVerification']['count']);

        $expected = Booking::whereIn('status', ['confirmed', 'completed'])->get()->sum(function ($b) {
            $received = $b->payments()->where('status', 'verified')->whereIn('kind', ['deposit', 'balance'])->sum('amount')
                - $b->payments()->where('status', 'verified')->where('kind', 'refund')->sum('amount');

            return max(0, $b->package_price_snapshot - $received);
        });
        $this->assertEquals(round($expected, 2), $after['toCollect']['total']);
    }

    public function test_access(): void
    {
        $this->assertApiError($this->getJson('/api/admin/finance'), 401, 'UNAUTHENTICATED');

        // Business finance is owner only; receptionists see customer payments (the ledger).
        $this->actAsReceptionist();
        $this->assertApiError($this->getJson('/api/admin/finance'), 403, 'FORBIDDEN');
        $this->getJson('/api/admin/finance/payments')->assertOk();
        $this->actAsOwner();
        $this->getJson('/api/admin/finance')->assertOk();

        $randomPassword = bin2hex(random_bytes(16));
        $staff = User::create([
            'name' => 'Staff',
            'username' => 'staff-fin-' . bin2hex(random_bytes(4)),
            'email' => 'staff-fin-' . bin2hex(random_bytes(4)) . '@example.com',
            'role' => User::ROLE_STAFF,
            'is_active' => true,
            'password' => $randomPassword
        ]);
        Sanctum::actingAs($staff, ['staff']);
        $this->getJson('/api/admin/finance')->assertStatus(403);
    }

    public function test_full_money_flow_from_booking_to_refund(): void
    {
        $f0 = $this->finance();

        // 1. Customer books online: deposit waits for verification, no revenue yet.
        $this->app['auth']->forgetGuards();
        $res = $this->postJson('/api/public/bookings', $this->bookingPayload(['eventDate' => '2026-12-22']))->assertOk();
        $booking = Booking::where('booking_code', $res->json('data.booking_code'))->firstOrFail();
        $deposit = (float) $booking->deposit_amount_snapshot;
        $price = (float) $booking->package_price_snapshot;
        $f1 = $this->finance();
        $this->assertEquals($f0['awaitingVerification']['total'] + $deposit, $f1['awaitingVerification']['total']);
        $this->assertEquals($f0['periods']['today']['total'], $f1['periods']['today']['total']);

        // 2. Admin confirms: the deposit becomes today's revenue; the rest is to collect.
        $url = "/api/admin/bookings/{$booking->id}";
        $this->patchJson($url, ['action' => 'confirm'])->assertOk()->assertJsonPath('data.payment_status', 'deposit_paid');
        $f2 = $this->finance();
        $this->assertEquals($f0['periods']['today']['total'] + $deposit, $f2['periods']['today']['total']);
        $this->assertEquals($f0['awaitingVerification']['total'], $f2['awaitingVerification']['total']);
        $this->assertEquals($f0['toCollect']['total'] + $price - $deposit, $f2['toCollect']['total']);

        // 3. Balance payment recorded.
        $this->patchJson($url, ['action' => 'record_balance', 'amount' => 1000, 'method' => 'telebirr'])->assertOk();
        $f3 = $this->finance();
        $this->assertEquals($f2['periods']['today']['total'] + 1000, $f3['periods']['today']['total']);
        $this->assertEquals($f2['toCollect']['total'] - 1000, $f3['toCollect']['total']);

        // 4. Cancel with a refund: revenue goes down by the refund; a too-large refund is refused.
        $this->assertApiError(
            $this->patchJson($url, ['action' => 'cancel', 'reason' => 'Client cancelled', 'refundAmount' => $deposit + 1001]),
            400, 'REFUND_TOO_LARGE'
        );
        $this->patchJson($url, ['action' => 'cancel', 'reason' => 'Client cancelled', 'refundAmount' => 500])->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.payment_status', 'deposit_paid');
        $f4 = $this->finance();
        $this->assertEquals($f3['periods']['today']['total'] - 500, $f4['periods']['today']['total']);
        $this->assertEquals($f0['toCollect']['total'], $f4['toCollect']['total']);
    }

    public function test_studio_bookings_record_what_was_actually_paid(): void
    {
        $f0 = $this->finance();
        $make = fn (array $extra) => $this->postJson('/api/admin/bookings', array_merge([
            'customerName' => 'Walk-in', 'phone' => '0922000111', 'packageId' => 'special-package', 'eventDate' => '2026-12-19',
            'paymentMethod' => 'cash',
        ], $extra))->assertOk();

        // paid in full
        $full = $make(['status' => 'confirmed', 'depositPaid' => 60000])->assertJsonPath('data.payment_status', 'fully_paid');
        $this->assertSame(1, Booking::find($full->json('data.id'))->payments()->count());
        // confirmed but nothing paid yet
        $make(['status' => 'confirmed', 'depositPaid' => 0, 'phone' => '0922000222'])->assertJsonPath('data.payment_status', 'unpaid');
        // pending studio booking: no fake "submitted" deposit
        $pending = $make(['status' => 'pending', 'phone' => '0922000333'])->assertJsonPath('data.payment_status', 'unpaid');
        $this->assertSame(0, Booking::find($pending->json('data.id'))->payments()->count());

        $f1 = $this->finance();
        $this->assertEquals($f0['periods']['today']['total'] + 60000, $f1['periods']['today']['total']);
        $this->assertEquals($f0['awaitingVerification']['total'], $f1['awaitingVerification']['total']);

        // confirming the pending one records its deposit as received
        $this->patchJson('/api/admin/bookings/'.$pending->json('data.id'), ['action' => 'confirm'])->assertOk()
            ->assertJsonPath('data.payment_status', 'deposit_paid');
        $f2 = $this->finance();
        $this->assertEquals($f1['periods']['today']['total'] + 18000, $f2['periods']['today']['total']);
    }

    public function test_expired_bookings_leave_awaiting_verification(): void
    {
        $this->app['auth']->forgetGuards();
        $res = $this->postJson('/api/public/bookings', $this->bookingPayload(['eventDate' => '2026-12-23']))->assertOk();
        $before = $this->finance()['awaitingVerification'];
        Booking::where('booking_code', $res->json('data.booking_code'))->update(['status' => 'expired']);
        $after = $this->finance()['awaitingVerification'];
        $this->assertSame($before['count'] - 1, $after['count']);
    }
}
