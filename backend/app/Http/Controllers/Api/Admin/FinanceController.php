<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Services\FinanceReport;
use Illuminate\Http\JsonResponse;

/** Revenue received today / this week / month / year, with history for charts. */
class FinanceController extends Controller
{
    public function __invoke(FinanceReport $report): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $report->build()]);
    }
}
