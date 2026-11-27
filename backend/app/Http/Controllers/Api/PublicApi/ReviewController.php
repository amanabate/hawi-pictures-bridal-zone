<?php

namespace App\Http\Controllers\Api\PublicApi;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\Review;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ReviewController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => Review::where('status', 'approved')->latest()->get(),
        ]);
    }

    /** New reviews stay pending until moderated. */
    public function store(Request $request): JsonResponse
    {
        $request->validate([
            'customerName' => ['nullable', 'string', 'max:255'],
            'text' => ['nullable', 'string', 'max:5000'],
            'bookingCode' => ['nullable', 'string', 'max:40'],
        ]);

        if (! $request->filled('customerName') || ! $request->filled('rating') || ! $request->filled('text')) {
            throw new ApiException(
                'MISSING_FIELDS',
                'Customer name, rating (1-5), and review text are required.',
                400,
                'validation.missing_fields'
            );
        }

        $rating = $request->input('rating');
        if (! is_numeric($rating) || $rating < 1 || $rating > 5) {
            throw new ApiException('INVALID_RATING', 'Rating must be an integer between 1 and 5.', 400, 'validation.invalid_rating');
        }

        Review::create([
            'booking_id' => $request->filled('bookingCode')
                ? Booking::where('booking_code', strtoupper(trim($request->input('bookingCode'))))->value('id')
                : null,
            'customer_name' => trim($request->input('customerName')),
            'rating' => (int) round($rating),
            'text' => trim($request->input('text')),
            'status' => 'pending',
        ]);

        return response()->json([
            'success' => true,
            'data' => ['message' => 'Thank you! Your review has been submitted and will be published once reviewed.'],
        ]);
    }
}
