<?php

namespace App\Http\Controllers\Api\PublicApi;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Services\DayAvailability;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Per-day booking status for the booking-form calendar. Counts only, no customer data. */
class AvailabilityController extends Controller
{
    public function __invoke(Request $request, DayAvailability $availability): JsonResponse
    {
        $month = (string) $request->query('month', '');
        if (! preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
            throw new ApiException('INVALID_MONTH_FORMAT', 'Month must be in YYYY-MM format.', 400, 'errors.invalidDate');
        }

        return response()->json(['success' => true, 'data' => [
            'month' => $month,
            'limit' => $availability->limit(),
            'days' => $availability->month($month),
        ]]);
    }
}
