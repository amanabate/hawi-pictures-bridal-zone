<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ActivityLogController extends Controller
{
    /** Newest first; ?limit= (default 100, max 500). */
    public function __invoke(Request $request): JsonResponse
    {
        $limit = min(500, max(1, (int) $request->query('limit', 100)));

        return response()->json([
            'success' => true,
            'data' => ActivityLog::latest('created_at')->limit($limit)->get(),
        ]);
    }
}
