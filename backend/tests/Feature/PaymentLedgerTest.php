<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\User;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** Finance → Pending Payments / Completed Payments. */
class PaymentLedgerTest extends TestCase
{
    /** Studio booking for the 60,000 Special Package with `$paid` received up front (0 = nothing). */
    private function booking(string $name, float $paid, string $status = 'confirmed', string $date = '2026-12-19'): Booking
    {
        $this->actAsOwner();
        $res = $this->postJson('/api/admin/bookings', [
            'customerName' => $name, 'phone' => '0922'.str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT),
            'packageId' => 'special-package', 'eventDate' => $date, 'status' => $status,
            'paymentMethod' => 'cash', 'depositPaid' => $paid,
        ])->assertOk();

        return Booking::findOrFail($res->json('data.id'));
    }

    private function ledger(array $query = []): array
    {
        $this->actAsOwner();

        return $this->getJson('/api/admin/finance/payments?'.http_build_query($query))->assertOk()->json();
    }

    private function row(string $tab, string $name): ?array
    {
        return collect($this->ledger(['tab' => $tab, 'search' => $name, 'perPage' => 50])['data'])->firstWhere('customerName', $name);
    }

    private function pay(Booking $b, float $amount, array $extra = [])
    {
        $this->actAsOwner();

        return $this->patchJson("/api/admin/bookings/{$b->id}", ['action' => 'record_balance', 'amount' => $amount, 'method' => 'cbe'] + $extra);
    }

    public function test_classifies_unpaid_partial_paid_and_overpaid(): void
    {
        $this->booking('Ledger Unpaid', 0);
        $this->booking('Ledger Partial', 18000);
        $this->booking('Ledger Paid', 60000);
        $over = $this->booking('Ledger Over', 60000);
        $this->pay($over, 5000)->assertOk();

        $unpaid = $this->row('pending', 'Ledger Unpaid');
        $this->assertSame(['unpaid', 0.0, 60000.0], [$unpaid['state'], (float) $unpaid['received'], (float) $unpaid['remaining']]);

        $partial = $this->row('pending', 'Ledger Partial');
        $this->assertSame(['partial', 18000.0, 18000.0, 42000.0], [$partial['state'], (float) $partial['deposited'], (float) $partial['received'], (float) $partial['remaining']]);
        $this->assertNull($this->row('completed', 'Ledger Partial'), 'a deposit alone is never completed');

        $paid = $this->row('completed', 'Ledger Paid');
        $this->assertSame(['paid', 60000.0, 0.0], [$paid['state'], (float) $paid['received'], (float) $paid['remaining']]);
        $this->assertNotNull($paid['paidInFullAt']);
        $this->assertCount(1, $paid['transactions']);

        $overRow = $this->row('completed', 'Ledger Over');
        $this->assertSame(['overpaid', 65000.0, 5000.0], [$overRow['state'], (float) $overRow['received'], (float) $overRow['overpaid']]);
    }

    public function test_additional_and_final_payments_move_a_booking_to_completed_and_a_refund_moves_it_back(): void
    {
        $b = $this->booking('Ledger Mover', 18000);
        $this->assertNotNull($this->row('pending', 'Ledger Mover'));

        $this->pay($b, 20000)->assertOk()->assertJsonPath('data.payment_status', 'deposit_paid');
        $row = $this->row('pending', 'Ledger Mover');
        $this->assertSame([38000.0, 22000.0], [(float) $row['received'], (float) $row['remaining']]);

        $this->pay($b, 22000)->assertOk()->assertJsonPath('data.payment_status', 'fully_paid');
        $this->assertNull($this->row('pending', 'Ledger Mover'));
        $done = $this->row('completed', 'Ledger Mover');
        $this->assertSame('paid', $done['state']);
        $this->assertCount(3, $done['transactions']);

        // money given back re-opens the balance
        $b->payments()->create(['kind' => 'refund', 'amount' => 1000, 'method' => 'cash', 'reference_number' => 'R-1', 'status' => 'verified', 'verified_at' => now()]);
        $this->assertNull($this->row('completed', 'Ledger Mover'));
        $this->assertSame(1000.0, (float) $this->row('pending', 'Ledger Mover')['remaining']);
    }

    public function test_customer_deposit_counts_only_after_confirmation(): void
    {
        $this->app['auth']->forgetGuards();
        $code = $this->postJson('/api/public/bookings', $this->bookingPayload(['customerName' => 'Ledger Online', 'eventDate' => '2026-12-22']))
            ->assertOk()->json('data.booking_code');
        $b = Booking::where('booking_code', $code)->firstOrFail();

        $row = $this->row('pending', 'Ledger Online');
        $this->assertSame(['unpaid', 'pending'], [$row['state'], $row['bookingStatus']]);
        $this->assertGreaterThan(0, $row['awaitingVerification']);

        // recording money on an unconfirmed booking would double count its deposit
        $this->assertApiError($this->pay($b, 1000), 409, 'BOOKING_NOT_CONFIRMED');

        $this->patchJson("/api/admin/bookings/{$b->id}", ['action' => 'confirm'])->assertOk();
        $row = $this->row('pending', 'Ledger Online');
        $this->assertSame(['partial', 0.0], [$row['state'], (float) $row['awaitingVerification']]);
    }

    public function test_duplicate_payment_references_and_bad_amounts_are_refused(): void
    {
        $b = $this->booking('Ledger Dupes', 18000);
        $this->pay($b, 1000, ['referenceNumber' => 'FT-777'])->assertOk();
        $this->assertApiError($this->pay($b, 1000, ['referenceNumber' => ' ft-777 ']), 409, 'DUPLICATE_PAYMENT');
        $this->assertApiError($this->pay($b, 0), 400, 'INVALID_AMOUNT');
        $this->assertSame(19000.0, (float) $this->row('pending', 'Ledger Dupes')['received']);
    }

    public function test_search_filters_pagination_and_counts(): void
    {
        foreach (range(1, 12) as $i) {
            $this->booking("Ledger Page $i", $i <= 3 ? 0 : 18000, 'confirmed', $i <= 6 ? '2026-12-19' : '2027-01-20');
        }
        $this->booking('Ledger Done', 60000);

        $page1 = $this->ledger(['tab' => 'pending', 'search' => 'Ledger Page', 'perPage' => 10]);
        $this->assertSame(['pending' => 12, 'completed' => 0], $page1['counts']);
        $this->assertSame([1, 10, 12, 2], [$page1['meta']['page'], $page1['meta']['perPage'], $page1['meta']['total'], $page1['meta']['lastPage']]);
        $this->assertCount(10, $page1['data']);
        $page2 = $this->ledger(['tab' => 'pending', 'search' => 'Ledger Page', 'page' => 2]);
        $this->assertCount(2, $page2['data']);
        $this->assertEmpty(array_intersect(array_column($page1['data'], 'bookingId'), array_column($page2['data'], 'bookingId')));

        $this->assertSame(3, $this->ledger(['tab' => 'pending', 'search' => 'Ledger Page', 'state' => 'unpaid'])['meta']['total']);
        $this->assertSame(9, $this->ledger(['tab' => 'pending', 'search' => 'Ledger Page', 'state' => 'partial'])['meta']['total']);
        $this->assertSame(6, $this->ledger(['tab' => 'pending', 'search' => 'Ledger Page', 'from' => '2027-01-01'])['meta']['total']);
        $this->assertSame(0, $this->ledger(['tab' => 'pending', 'search' => 'Ledger Page', 'bookingStatus' => 'completed'])['meta']['total']);
        $this->assertSame(['pending' => 0, 'completed' => 1], $this->ledger(['search' => 'Ledger Done'])['counts']);
        $this->assertSame(1, $this->ledger(['tab' => 'completed', 'search' => 'Ledger Done', 'method' => 'cash'])['meta']['total']);
        $this->assertSame(0, $this->ledger(['tab' => 'completed', 'search' => 'Ledger Done', 'method' => 'telebirr'])['meta']['total']);

        // cancelled bookings owe nothing and are not listed
        $gone = $this->booking('Ledger Cancelled', 18000);
        $this->patchJson("/api/admin/bookings/{$gone->id}", ['action' => 'cancel', 'reason' => 'Client cancelled'])->assertOk();
        $this->assertSame(['pending' => 0, 'completed' => 0], $this->ledger(['search' => 'Ledger Cancelled'])['counts']);

        $this->actAsOwner();
        $this->getJson('/api/admin/finance/payments?tab=nope')->assertStatus(400);
        $this->getJson('/api/admin/finance/payments?perPage=7')->assertStatus(400);
    }

    public function test_authorization(): void
    {
        $this->assertApiError($this->getJson('/api/admin/finance/payments'), 401, 'UNAUTHENTICATED');

        $b = $this->booking('Ledger Auth', 18000);
        $this->actAsReceptionist();
        $this->getJson('/api/admin/finance/payments')->assertOk();
        $this->patchJson("/api/admin/bookings/{$b->id}", ['action' => 'record_balance', 'amount' => 100])->assertOk();

        $staff = User::create(['name' => 'Staff', 'username' => 'staff-ledger', 'email' => 'staff-ledger@example.com', 'role' => User::ROLE_STAFF, 'is_active' => true, 'password' => 'secret-pass']);
        Sanctum::actingAs($staff, ['staff']);
        $this->getJson('/api/admin/finance/payments')->assertStatus(403);
        $this->patchJson("/api/admin/bookings/{$b->id}", ['action' => 'record_balance', 'amount' => 100])->assertStatus(403);
    }
}
