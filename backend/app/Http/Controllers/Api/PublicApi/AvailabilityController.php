<?php

namespace App\Http\Controllers\Api\PublicApi;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Services\CapacityService;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AvailabilityController extends Controller
{
    /** GET ?month=YYYY-MM: per-day status, counts and period limits (no customer data). */
    public function __invoke(Request $request, CapacityService $capacity): JsonResponse
    {
        $month = (string) $request->query('month', substr(StudioClock::today(), 0, 7));
        if (! preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
            throw new ApiException('INVALID_MONTH_FORMAT', 'Month must be in YYYY-MM format.', 400, 'validation.invalid_month');
        }

        return response()->json([
            'success' => true,
            'data' => ['month' => $month, 'days' => $capacity->forMonth($month)],
        ]);
    }
}
