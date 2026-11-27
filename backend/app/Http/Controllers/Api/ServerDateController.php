<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;

class ServerDateController extends Controller
{
    /** Current date/time in Africa/Addis_Ababa, used by the frontend calendar. */
    public function __invoke(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => StudioClock::info()]);
    }
}
