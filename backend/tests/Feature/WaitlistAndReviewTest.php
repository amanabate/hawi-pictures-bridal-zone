<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Review;
use App\Models\WaitlistEntry;
use Tests\TestCase;

class WaitlistAndReviewTest extends TestCase
{
    public function test_joins_waitlist_with_details(): void
    {
        $this->postJson('/api/public/waitlist', [
            'name' => 'Lensa D.', 'phone' => '0912 345 999', 'desiredDate' => '2026-12-25',
            'telegramUsername' => '@lensa_d', 'packageId' => 'special-package', 'packageName' => 'Special Package',
            'timeOfDay' => 'Afternoon (1:00 PM - 5:00 PM)', 'notes' => 'Any slot',
        ])->assertOk()->assertJsonPath('success', true);

        $entry = WaitlistEntry::where('customer_name', 'Lensa D.')->firstOrFail();
        $this->assertSame('0912345999', $entry->phone);
        $this->assertSame('afternoon', $entry->preferred_period);
        $this->assertSame('waiting', $entry->status);
    }

    public function test_waitlist_validation(): void
    {
        $this->assertApiError($this->postJson('/api/public/waitlist', ['name' => 'X']), 400, 'MISSING_FIELDS');
        $this->assertApiError($this->postJson('/api/public/waitlist', ['name' => 'X', 'phone' => '123', 'desiredDate' => '2026-12-25']), 400, 'INVALID_PHONE');
        $this->assertApiError($this->postJson('/api/public/waitlist', ['name' => 'X', 'phone' => '0912345999', 'desiredDate' => '2026-01-01']), 400, 'DATE_IN_PAST');
    }

    public function test_review_submission_is_pending_and_linked_to_booking(): void
    {
        $this->postJson('/api/public/reviews', [
            'customerName' => 'Selam', 'rating' => 5, 'text' => 'Wonderful', 'bookingCode' => 'hawi-2026-9142',
        ])->assertOk();

        $review = Review::where('customer_name', 'Selam')->firstOrFail();
        $this->assertSame('pending', $review->status);
        $this->assertSame(Booking::where('booking_code', 'HAWI-2026-9142')->value('id'), $review->booking_id);
        $this->getJson('/api/public/reviews')->assertJsonCount(2, 'data'); // not public until approved
    }

    public function test_review_validation(): void
    {
        $this->assertApiError($this->postJson('/api/public/reviews', ['customerName' => 'A', 'text' => 'B']), 400, 'MISSING_FIELDS');
        $this->assertApiError($this->postJson('/api/public/reviews', ['customerName' => 'A', 'text' => 'B', 'rating' => 6]), 400, 'INVALID_RATING');
    }
}
