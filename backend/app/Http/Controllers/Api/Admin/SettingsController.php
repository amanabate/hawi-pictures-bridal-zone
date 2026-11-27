<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\SiteSetting;
use App\Services\ActivityLogger;
use App\Services\DateRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SettingsController extends Controller
{
    /** Booking policies: {booking_min_days_ahead, period_end_times{morning, afternoon, evening}}. */
    public function show(DateRules $dates): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $dates->policies()]);
    }

    public function update(Request $request, DateRules $dates, ActivityLogger $logger): JsonResponse
    {
        $time = ['regex:/^([01]\d|2[0-3]):[0-5]\d$/'];
        $data = $request->validate([
            'booking_min_days_ahead' => ['sometimes', 'integer', 'min:0', 'max:365'],
            'period_end_times' => ['sometimes', 'array'],
            'period_end_times.morning' => ['sometimes', 'nullable', ...$time],
            'period_end_times.afternoon' => ['sometimes', 'nullable', ...$time],
            'period_end_times.evening' => ['sometimes', 'nullable', ...$time],
        ], [
            'booking_min_days_ahead.*' => 'Minimum days ahead must be between 0 and 365',
            'period_end_times.*.regex' => 'Period end times must be in HH:mm format',
        ]);

        $before = $dates->policies();
        $updated = $before;
        if (array_key_exists('booking_min_days_ahead', $data)) {
            $updated['booking_min_days_ahead'] = $data['booking_min_days_ahead'];
        }
        foreach ($data['period_end_times'] ?? [] as $period => $value) {
            if ($value) {
                $updated['period_end_times'][$period] = $value;
            }
        }

        SiteSetting::put(DateRules::POLICY_KEY, $updated, $request->user()->id);
        $logger->log(
            'BOOKING_POLICIES_UPDATED', 'Booking Policies Updated', 'system', 'site_settings', DateRules::POLICY_KEY,
            "Minimum notice {$updated['booking_min_days_ahead']} day(s); period end times "
                .implode(' / ', $updated['period_end_times']).'.',
            $before, $updated
        );

        return response()->json(['success' => true, 'data' => $updated]);
    }
}
