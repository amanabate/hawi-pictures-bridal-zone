<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\Payment;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ReportController extends Controller
{
    /** JSON summary, or ?export=csv|excel for a CSV download of all bookings. */
    public function __invoke(Request $request): JsonResponse|StreamedResponse
    {
        if (in_array($request->query('export'), ['csv', 'excel'], true)) {
            return $this->csv();
        }

        $statusCounts = Booking::selectRaw('status, COUNT(*) AS total')->groupBy('status')->pluck('total', 'status');

        return response()->json([
            'success' => true,
            'data' => [
                'summary' => [
                    'totalBookings' => (int) $statusCounts->sum(),
                    'confirmedCount' => (int) ($statusCounts['confirmed'] ?? 0),
                    'pendingCount' => (int) ($statusCounts['pending'] ?? 0),
                    'completedCount' => (int) ($statusCounts['completed'] ?? 0),
                    'totalIncomeBirr' => (float) Payment::where('status', 'verified')->sum('amount'),
                    'pendingDepositBirr' => (float) Payment::where('status', 'submitted')->sum('amount'),
                ],
                'popularPackages' => Booking::selectRaw('package_id AS id, MAX(package_name_snapshot) AS name, COUNT(*) AS count')
                    ->groupBy('package_id')
                    ->orderByDesc('count')
                    ->get()
                    ->map(fn ($row) => ['id' => $row->id, 'name' => $row->name, 'count' => (int) $row->count]),
            ],
        ]);
    }

    private function csv(): StreamedResponse
    {
        $filename = 'hawi_bookings_report_'.StudioClock::today().'.csv';

        return response()->streamDownload(function () {
            $out = fopen('php://output', 'w');
            fputcsv($out, ['Booking Code', 'Customer Name', 'Phone', 'Telegram', 'Package', 'Price (ETB)', 'Deposit (ETB)', 'Event Date', 'Period', 'Venue', 'Status', 'Payment Status', 'Created At'], escape: '');
            Booking::orderByDesc('created_at')->chunk(500, function ($bookings) use ($out) {
                foreach ($bookings as $b) {
                    fputcsv($out, array_map([$this, 'safeCell'], [
                        $b->booking_code, $b->customer_name, $b->phone,
                        $b->telegram_username ? '@'.$b->telegram_username : '',
                        $b->package_name_snapshot, $b->package_price_snapshot, $b->deposit_amount_snapshot ?? 0,
                        $b->event_date->toDateString(), $b->period, $b->venue, $b->status, $b->payment_status,
                        $b->created_at?->toIso8601ZuluString(),
                    ]), escape: '');
                }
            });
            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv; charset=utf-8']);
    }

    /** Neutralise spreadsheet formula injection in customer-entered text. */
    private function safeCell(mixed $value): mixed
    {
        return is_string($value) && $value !== '' && in_array($value[0], ['=', '+', '-', '@'], true) && ! is_numeric($value)
            ? "'".$value
            : $value;
    }
}
