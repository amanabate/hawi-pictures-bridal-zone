<?php

namespace App\Http\Controllers\Api\PublicApi;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\WaitlistEntry;
use App\Services\ActivityLogger;
use App\Services\DateRules;
use App\Support\ContactInput;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class WaitlistController extends Controller
{
    /** Join the waitlist for a full date. */
    public function __invoke(Request $request, DateRules $dates, ActivityLogger $logger): JsonResponse
    {
        $request->validate([
            'name' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:20'],
            'desiredDate' => ['nullable', 'string'],
            'telegramUsername' => ['nullable', 'string', 'max:64'],
            'packageId' => ['nullable', 'string', 'max:64'],
            'packageName' => ['nullable', 'string', 'max:255'],
            'timeOfDay' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:5000'],
        ]);

        if (! $request->filled('name') || ! $request->filled('phone') || ! $request->filled('desiredDate')) {
            throw new ApiException(
                'MISSING_FIELDS',
                'Name, Ethiopian phone number, and desired date are required for the waitlist.',
                400,
                'validation.missing_fields'
            );
        }

        $dates->assertNotPast($request->input('desiredDate'));

        $entry = WaitlistEntry::create([
            'customer_name' => trim($request->input('name')),
            'phone' => ContactInput::phone($request->input('phone')),
            'telegram_username' => ContactInput::telegram($request->input('telegramUsername')),
            'preferred_date' => $request->input('desiredDate'),
            'preferred_period' => Booking::periodFromLabel($request->input('timeOfDay')),
            'package_id' => $request->input('packageId'),
            'package_name' => $request->input('packageName'),
            'notes' => $request->input('notes') ?: null,
        ]);

        $logger->log(
            'WAITLIST_JOINED', 'Waitlist Joined', 'bookings', 'waitlist', $entry->id,
            "Client {$entry->customer_name} joined waitlist for {$request->input('desiredDate')}.",
            null, ['name' => $entry->customer_name, 'desired_date' => $request->input('desiredDate')],
            'Customer'
        );

        return response()->json([
            'success' => true,
            'data' => ['message' => 'You have been added to the waitlist. We will notify you if a slot opens up!'],
        ]);
    }
}
