<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\Review;
use Tests\TestCase;

class ReviewTest extends TestCase
{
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
