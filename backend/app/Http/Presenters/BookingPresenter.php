<?php

namespace App\Http\Presenters;

use App\Models\Booking;
use App\Services\AssignmentService;
use App\Services\MediaStorage;

/**
 * Admin view of a booking: the stored row plus its payments, its assigned team
 * and a viewable screenshot URL (signed, short-lived for private uploads).
 */
class BookingPresenter
{
    public function __construct(private readonly MediaStorage $media) {}

    public function present(Booking $booking): array
    {
        $booking->loadMissing(['payments', 'assignments.employee', 'assignments.completer']);
        $withScreenshot = $booking->payments->firstWhere(fn ($p) => $p->screenshot_path);

        return array_merge($booking->toArray(), [
            'screenshot_url' => $withScreenshot ? $this->media->screenshotUrl($withScreenshot) : null,
            // Who works on it and how far each person got (pending / in progress / completed, by whom, when).
            'assignments' => $booking->assignments->sortBy('id')->map(fn ($a) => AssignmentService::present($a))->values()->all(),
        ]);
    }
}
