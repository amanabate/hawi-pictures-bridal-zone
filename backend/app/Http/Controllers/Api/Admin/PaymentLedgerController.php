<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Services\PaymentLedger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** Finance → Pending Payments / Completed Payments (owner and receptionist). */
class PaymentLedgerController extends Controller
{
    public function __invoke(Request $request, PaymentLedger $ledger): JsonResponse
    {
        $filters = $request->validate([
            'tab' => ['nullable', Rule::in(['pending', 'completed'])],
            'search' => ['nullable', 'string', 'max:100'],
            'bookingStatus' => ['nullable', Rule::in(PaymentLedger::BOOKING_STATUSES)],
            'state' => ['nullable', Rule::in(['unpaid', 'partial', 'paid', 'overpaid'])],
            'method' => ['nullable', 'string', 'max:32'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'page' => ['nullable', 'integer', 'min:1'],
            'perPage' => ['nullable', 'integer', Rule::in(PaymentLedger::PER_PAGE_OPTIONS)],
        ]);

        return response()->json(['success' => true] + $ledger->list($filters));
    }
}
