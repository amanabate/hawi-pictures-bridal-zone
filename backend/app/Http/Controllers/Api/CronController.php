<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Services\HoldExpiry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CronController extends Controller
{
    /**
     * For external schedulers. Requires "Authorization: Bearer <CRON_SECRET>";
     * disabled when no secret is configured (use `php artisan schedule:work` instead).
     */
    public function __invoke(Request $request, HoldExpiry $expiry): JsonResponse
    {
        $secret = config('hawi.cron_secret');
        if (! is_string($secret) || $secret === '' || ! hash_equals($secret, (string) $request->bearerToken())) {
            throw new ApiException('UNAUTHORIZED_CRON', 'Invalid or missing cron secret.', 401, 'errors.unauthenticated');
        }

        return response()->json(['success' => true, 'data' => $expiry->run()]);
    }
}
