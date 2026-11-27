<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Booking;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class AdminBookingTest extends TestCase
{
    public function test_index_lists_with_payments_filters_and_paging(): void
    {
        $this->actAsReceptionist();

        $this->getJson('/api/admin/bookings')->assertOk()
            ->assertJsonCount(7, 'data')
            ->assertJsonPath('meta.total', 7)
            ->assertJsonPath('data.0.booking_code', 'HAWI-2026-6412') // newest first
            ->assertJsonStructure(['data' => [['id', 'payments', 'screenshot_url', 'assigned_staff_names']]]);

        $this->getJson('/api/admin/bookings?status=pending')->assertJsonPath('meta.total', 2);
        $this->getJson('/api/admin/bookings?search=skylight')->assertJsonPath('meta.total', 1);
        $this->getJson('/api/admin/bookings?notNotified=true')->assertJsonPath('meta.total', 5);
        $this->getJson('/api/admin/bookings?startDate=2026-11-10&endDate=2026-11-30')->assertJsonPath('meta.total', 2);
        $this->getJson('/api/admin/bookings?limit=3&page=3')->assertJsonCount(1, 'data')->assertJsonPath('meta.hasMore', false);
    }

    public function test_manual_confirmed_booking_by_receptionist(): void
    {
        $this->actAsReceptionist();

        $res = $this->postJson('/api/admin/bookings', [
            'customerName' => 'Walk-in Couple', 'phone' => '0922000111', 'packageId' => 'special-package',
            'eventDate' => '2026-12-19', 'timeOfDay' => 'Evening (6:00 PM - 11:00 PM)', 'venue' => 'Studio',
            'status' => 'confirmed', 'assignedStaff' => ['Meron Tadesse'], 'paymentMethodLabel' => 'In-Studio Cash Deposit',
        ])->assertOk()
            ->assertJsonPath('data.status', 'confirmed')
            ->assertJsonPath('data.period', 'evening')
            ->assertJsonPath('data.payment_status', 'deposit_paid')
            ->assertJsonPath('data.assigned_staff_names', ['Meron Tadesse'])
            ->assertJsonPath('data.payments.0.status', 'verified');

        $this->assertTrue(ActivityLog::where('entity_id', $res->json('data.id'))->where('title', 'Direct Booking Created')->exists());
    }

    public function test_capacity_override_is_owner_only_and_needs_reason(): void
    {
        $payload = ['customerName' => 'VIP', 'phone' => '0922000222', 'packageId' => 'special-package', 'eventDate' => '2026-11-28', 'period' => 'full_day'];

        $this->actAsReceptionist();
        $this->assertApiError($this->postJson('/api/admin/bookings', $payload), 409, 'DATE_UNAVAILABLE');
        $this->assertApiError($this->postJson('/api/admin/bookings', $payload + ['isOwnerOverride' => true, 'overrideReason' => 'x']), 403, 'FORBIDDEN');

        $this->actAsOwner();
        $this->assertApiError($this->postJson('/api/admin/bookings', $payload + ['isOwnerOverride' => true]), 400, 'REASON_REQUIRED');
        $this->postJson('/api/admin/bookings', $payload + ['isOwnerOverride' => true, 'overrideReason' => 'Family friend'])
            ->assertOk()->assertJsonPath('data.is_overridden_by_owner', true);
        $this->assertApiError($this->postJson('/api/admin/bookings', array_merge($payload, ['eventDate' => '2026-11-01', 'isOwnerOverride' => true, 'overrideReason' => 'x'])), 400, 'DATE_IN_PAST');
    }

    public function test_status_actions(): void
    {
        $this->actAsReceptionist();
        $url = '/api/admin/bookings/HAWI-2026-8319';

        $this->patchJson($url, ['action' => 'confirm', 'adminNotes' => 'Confirmed by Receptionist'])->assertOk()
            ->assertJsonPath('data.status', 'confirmed')
            ->assertJsonPath('data.payment_status', 'deposit_paid')
            ->assertJsonPath('data.admin_private_notes', 'Confirmed by Receptionist')
            ->assertJsonPath('data.payments.0.status', 'verified');

        $this->patchJson($url, ['action' => 'mark_notified', 'notifiedBy' => 'Receptionist', 'method' => 'phone_call'])->assertOk()
            ->assertJsonPath('data.notified_by', 'Receptionist')
            ->assertJsonPath('data.notification_method', 'phone_call');

        $this->patchJson($url, ['action' => 'admin_notes', 'notes' => 'Bring drone'])->assertOk()->assertJsonPath('data.admin_private_notes', 'Bring drone');

        $this->assertApiError($this->patchJson($url, ['action' => 'cancel']), 400, 'REASON_REQUIRED');
        $this->patchJson($url, ['action' => 'cancel', 'reason' => 'Client requested cancellation', 'refundStatus' => 'refunded'])->assertOk()
            ->assertJsonPath('data.status', 'cancelled')
            ->assertJsonPath('data.cancellation_reason', 'Client requested cancellation')
            ->assertJsonPath('data.payment_status', 'refunded')
            ->assertJsonPath('data.notified_at', null);

        $this->patchJson('/api/admin/bookings/HAWI-2026-6412', ['action' => 'reject', 'reason' => 'Payment unverified', 'reasonNotes' => 'No transfer'])->assertOk()
            ->assertJsonPath('data.status', 'rejected')
            ->assertJsonPath('data.rejection_reason', 'Payment unverified - No transfer');

        $this->patchJson('/api/admin/bookings/HAWI-2026-9142', ['action' => 'mark_completed'])->assertOk()->assertJsonPath('data.status', 'completed');
        $this->assertApiError($this->patchJson($url, ['action' => 'teleport']), 400, 'INVALID_ACTION');
        $this->assertApiError($this->patchJson('/api/admin/bookings/NOPE', ['action' => 'confirm']), 404, 'NOT_FOUND');
    }

    public function test_reschedule_checks_new_date_capacity(): void
    {
        $this->actAsReceptionist();
        $url = '/api/admin/bookings/HAWI-2026-9142';

        $this->assertApiError($this->patchJson($url, ['action' => 'reschedule']), 400, 'MISSING_DATE');
        $this->assertApiError($this->patchJson($url, ['action' => 'reschedule', 'newDate' => '2026-11-28']), 409, 'DATE_UNAVAILABLE');
        $this->assertApiError($this->patchJson($url, ['action' => 'reschedule', 'newDate' => '2026-11-01']), 400, 'DATE_IN_PAST');

        $this->patchJson($url, ['action' => 'reschedule', 'newDate' => '2026-12-12', 'newPeriod' => 'afternoon'])->assertOk()
            ->assertJsonPath('data.event_date', '2026-12-12')
            ->assertJsonPath('data.period', 'afternoon')
            ->assertJsonPath('data.status', 'pending');
    }

    public function test_balance_payments_update_payment_status(): void
    {
        $this->actAsReceptionist();
        $url = '/api/admin/bookings/HAWI-2026-9142'; // 60,000 package, 18,000 deposit verified

        $this->assertApiError($this->patchJson($url, ['action' => 'record_balance', 'amount' => 0]), 400, 'INVALID_AMOUNT');
        $this->patchJson($url, ['action' => 'record_balance', 'amount' => 20000])->assertOk()->assertJsonPath('data.payment_status', 'deposit_paid');
        $this->patchJson($url, ['action' => 'record_balance', 'amount' => 22000, 'method' => 'cbe'])->assertOk()
            ->assertJsonPath('data.payment_status', 'fully_paid')
            ->assertJsonCount(3, 'data.payments');
    }

    public function test_assign_staff_warns_on_conflicts(): void
    {
        // 2026-11-28 is fully taken by a full-day booking, so the owner overrides capacity.
        $this->actAsOwner();
        $this->postJson('/api/admin/bookings', [
            'customerName' => 'Second', 'phone' => '0922000333', 'packageId' => 'paakeejii-1ffaa',
            'eventDate' => '2026-11-28', 'period' => 'afternoon', 'status' => 'confirmed',
            'isOwnerOverride' => true, 'overrideReason' => 'Second crew available',
        ])->assertOk();
        $id = Booking::where('customer_name', 'Second')->value('id');

        $this->patchJson("/api/admin/bookings/$id", ['action' => 'assign_staff', 'staffNames' => ['Abebe Kebede']])->assertOk()
            ->assertJsonPath('data.assigned_staff_names', ['Abebe Kebede'])
            ->assertJsonPath('warning', 'Staff member is already assigned to booking HAWI-2026-7840 during the same period (afternoon).');

        $this->patchJson("/api/admin/bookings/$id", ['action' => 'assign_staff', 'staffNames' => ['Henok Fisseha']])->assertOk()
            ->assertJsonMissingPath('warning');
    }

    public function test_screenshot_link_is_signed_and_short_lived(): void
    {
        Storage::fake('local');
        $this->post('/api/public/bookings', $this->bookingPayload(['screenshot' => UploadedFile::fake()->image('r.jpg')]), ['Accept' => 'application/json'])->assertOk();
        $booking = Booking::where('phone', '0911000111')->firstOrFail();

        $this->actAsReceptionist();
        $url = $this->getJson("/api/admin/bookings/{$booking->id}/screenshot")->assertOk()
            ->assertJsonPath('data.expires_in_seconds', 900)->json('data.screenshot_url');
        $this->assertStringStartsWith('/api/files/screenshots/', $url);

        $this->get($url)->assertOk()->assertHeader('Content-Type', 'image/jpeg');
        $this->get(preg_replace('/signature=[^&]+/', 'signature=forged', $url))->assertForbidden();
        $this->travel(16)->minutes();
        $this->get($url)->assertForbidden();

        // Bundled demo screenshots are public site images.
        $this->getJson('/api/admin/bookings/HAWI-2026-9142/screenshot')->assertJsonPath('data.screenshot_url', '/images/hawi_bridal_makeup_1793302556782.jpg');
        $this->assertApiError($this->getJson('/api/admin/bookings/HAWI-2026-3044/screenshot'), 404, 'NO_SCREENSHOT');
    }

    public function test_delete_is_owner_only(): void
    {
        $this->actAsReceptionist();
        $this->assertApiError($this->deleteJson('/api/admin/bookings/HAWI-2026-7201'), 403, 'FORBIDDEN');

        $this->actAsOwner();
        $this->deleteJson('/api/admin/bookings/HAWI-2026-7201')->assertOk();
        $this->assertNull(Booking::find('HAWI-2026-7201'));
        $this->assertDatabaseMissing('payments', ['booking_id' => 'HAWI-2026-7201']);
        $this->assertTrue(ActivityLog::where('action', 'BOOKING_DELETED')->exists());
    }

    public function test_expire_releases_stale_pending_holds(): void
    {
        $this->actAsReceptionist();
        $this->postJson('/api/public/bookings', $this->bookingPayload())->assertOk(); // fresh 48h hold

        $this->postJson('/api/admin/bookings/expire')->assertOk()
            ->assertJsonPath('data.expiredCount', 2)
            ->assertJsonPath('data.remindersDue', 0);

        $expired = Booking::find('HAWI-2026-8319');
        $this->assertSame('expired', $expired->status);
        $this->assertStringContainsString('Payment window exceeded (48 hours elapsed).', $expired->rejection_reason);
        $this->assertSame('pending', Booking::where('phone', '0911000111')->value('status'));

        $this->travel(25)->hours();
        $this->postJson('/api/admin/bookings/expire')->assertJsonPath('data.remindersDue', 1)->assertJsonPath('data.expiredCount', 0);
        $this->travel(24)->hours();
        $this->postJson('/api/admin/bookings/expire')->assertJsonPath('data.expiredCount', 1);
    }

    public function test_demo_reset_requires_demo_mode(): void
    {
        $this->actAsOwner();
        $this->assertApiError($this->postJson('/api/admin/bookings/reset-demo'), 403, 'DEMO_MODE_DISABLED');

        config(['hawi.demo_mode' => true]);
        $this->deleteJson('/api/admin/bookings/HAWI-2026-7201')->assertOk();
        $this->postJson('/api/admin/bookings/reset-demo')->assertOk();
        $this->assertSame(7, Booking::count());
    }
}
