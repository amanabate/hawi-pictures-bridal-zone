<?php

namespace App\Http\Presenters;

use App\Models\Booking;
use App\Services\MediaStorage;

/**
 * Admin view of a booking: the stored row plus its payments and a viewable
 * screenshot URL (signed, short-lived for private uploads).
 */
class BookingPresenter
{
    public function __construct(private readonly MediaStorage $media) {}

    public function present(Booking $booking): array
    {
        $booking->loadMissing('payments');
        $withScreenshot = $booking->payments->firstWhere(fn ($p) => $p->screenshot_path);

        return $booking->toArray() + [
            'screenshot_url' => $withScreenshot ? $this->media->screenshotUrl($withScreenshot) : null,
        ];
    }
}
