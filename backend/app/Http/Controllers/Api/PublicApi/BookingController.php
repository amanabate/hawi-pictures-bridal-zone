<?php

namespace App\Http\Controllers\Api\PublicApi;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Services\BookingService;
use App\Services\MediaStorage;
use App\Services\PushNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;

use function Illuminate\Support\defer;

class BookingController extends Controller
{
    /** Customer booking submission (multipart with optional screenshot, or JSON). */
    public function store(Request $request, BookingService $bookings, MediaStorage $media, PushNotifier $push): JsonResponse
    {
        // Honeypot: bots fill hidden fields; answer like a success without saving.
        if ($request->filled('website') || $request->filled('hp_field')) {
            return response()->json(['success' => true, 'booking_code' => 'HAWI-0000']);
        }

        $request->validate([
            'customerName' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:20'],
            'telegramUsername' => ['nullable', 'string', 'max:64'],
            'packageId' => ['required', 'string', 'max:64'],
            'eventDate' => ['required', 'string'],
            'period' => ['nullable', 'in:morning,afternoon,evening,full_day'],
            'timeOfDay' => ['nullable', 'string', 'max:255'],
            'venue' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'language' => ['nullable', 'in:en,om,am'],
            'paymentMethod' => ['nullable', 'in:telebirr,cbe,abyssinia,dashen,awash,boa,cash'],
            'paymentMethodLabel' => ['nullable', 'string', 'max:255'],
            'referenceNumber' => ['nullable', 'string', 'max:128'],
            'screenshot' => ['nullable', 'file'],
        ]);

        // Second limiter keyed by phone, on top of the per-IP route throttle.
        $phoneKey = 'booking-phone:'.preg_replace('/\D/', '', $request->input('phone'));
        if (RateLimiter::tooManyAttempts($phoneKey, config('hawi.booking.rate_limit_per_minute'))) {
            throw new ApiException(
                'RATE_LIMIT_EXCEEDED',
                'Too many booking attempts for this phone number. Please wait a moment.',
                429,
                'errors.rate_limit'
            );
        }
        RateLimiter::hit($phoneKey, 60);

        $input = $request->only([
            'customerName', 'phone', 'telegramUsername', 'packageId', 'eventDate', 'period', 'timeOfDay',
            'venue', 'city', 'notes', 'language', 'paymentMethod', 'paymentMethodLabel', 'referenceNumber',
        ]);
        $input['phoneOnly'] = $request->boolean('phoneOnly');
        if ($request->hasFile('screenshot')) {
            $input['screenshotPath'] = $media->storeScreenshot($request->file('screenshot'));
        }

        $result = $bookings->create($input);
        $booking = $result['booking'];

        // Alert the studio's devices after the response is sent, so the customer doesn't wait on push services.
        defer(fn () => $push->notifyNewBooking($booking));

        return response()->json([
            'success' => true,
            'data' => [
                'booking_code' => $booking->booking_code,
                'customer_name' => $booking->customer_name,
                'package_name' => $booking->package_name_snapshot,
                'event_date' => $booking->event_date->toDateString(),
                'period' => $booking->period,
                'venue' => $booking->venue,
                'status' => $booking->status,
                'payment_status' => $booking->payment_status,
                'deposit_amount' => (float) $booking->deposit_amount_snapshot,
                'hold_expires_at' => $booking->hold_expires_at?->toIso8601ZuluString(),
                'is_duplicate_ref' => $result['isDuplicateRef'],
            ],
        ]);
    }

    /** Status lookup; needs both booking code and phone, returns no private data. */
    public function check(Request $request): JsonResponse
    {
        $code = strtoupper(trim((string) $request->query('code', '')));
        $phone = preg_replace('/[\s-]/', '', (string) $request->query('phone', ''));

        if ($code === '' || $phone === '') {
            throw new ApiException(
                'MISSING_CREDENTIALS',
                'Both booking code and phone number are required to check booking status.',
                400,
                'validation.code_and_phone_required'
            );
        }

        $booking = Booking::where('booking_code', $code)->first();
        // Phones are stored as 09xxxxxxxx; compare the last 8 digits so +2519... also matches.
        if (! $booking || strlen($phone) < 8 || substr($booking->phone, -8) !== substr($phone, -8)) {
            throw new ApiException(
                'BOOKING_NOT_FOUND',
                'No booking was found matching the provided code and phone number.',
                404,
                'errors.booking_not_found'
            );
        }

        return response()->json([
            'success' => true,
            'data' => [
                'booking_code' => $booking->booking_code,
                'customer_name' => $booking->customer_name,
                'status' => $booking->status,
                'payment_status' => $booking->payment_status,
                'package_name' => $booking->package_name_snapshot,
                'event_date' => $booking->event_date->toDateString(),
                'period' => $booking->period,
                'venue' => $booking->venue,
                'status_reason' => $booking->status_reason,
                'hold_expires_at' => $booking->hold_expires_at?->toIso8601ZuluString(),
            ],
        ]);
    }
}
