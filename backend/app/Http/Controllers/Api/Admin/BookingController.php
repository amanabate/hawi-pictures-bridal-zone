<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Http\Presenters\BookingPresenter;
use App\Models\Booking;
use App\Services\ActivityLogger;
use App\Services\BookingService;
use App\Services\MediaStorage;
use Database\Seeders\DemoDataSeeder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class BookingController extends Controller
{
    public function __construct(
        private readonly BookingService $bookings,
        private readonly BookingPresenter $presenter,
        private readonly ActivityLogger $logger,
    ) {}

    /**
     * Filters: search, status, notNotified, startDate, endDate; paging: page, limit (max 500).
     * Owner and receptionist only: employees see their own work through /api/admin/me/assignments.
     */
    public function index(Request $request): JsonResponse
    {
        $page = max(1, (int) $request->query('page', 1));
        $limit = min(500, max(1, (int) $request->query('limit', 50)));
        $search = trim((string) $request->query('search', ''));
        $status = strtolower((string) $request->query('status', ''));

        $query = Booking::query()
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                ->where('customer_name', 'like', "%{$search}%")
                ->orWhere('booking_code', 'like', "%{$search}%")
                ->orWhere('phone', 'like', "%{$search}%")
                ->orWhere('telegram_username', 'like', "%{$search}%")
                ->orWhere('venue', 'like', "%{$search}%")))
            ->when($status !== '' && $status !== 'all', fn ($q) => $q->where('status', $status))
            ->when($request->query('notNotified') === 'true', fn ($q) => $q->whereNull('notified_at'))
            ->when($request->query('startDate'), fn ($q, $d) => $q->where('event_date', '>=', $d))
            ->when($request->query('endDate'), fn ($q, $d) => $q->where('event_date', '<=', $d));

        $total = (clone $query)->count();
        $rows = $query->with(['payments', 'assignments.employee', 'assignments.completer'])->latest()->forPage($page, $limit)->get();

        return response()->json([
            'success' => true,
            'data' => $rows->map(fn (Booking $b) => $this->presenter->present($b))->values(),
            'meta' => ['page' => $page, 'limit' => $limit, 'total' => $total, 'hasMore' => $page * $limit < $total],
        ]);
    }

    /** Manual booking by studio staff. */
    public function store(Request $request): JsonResponse
    {
        $request->validate([
            'customerName' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:20'],
            'telegramUsername' => ['nullable', 'string', 'max:64'],
            'phoneOnly' => ['nullable', 'boolean'],
            'packageId' => ['required', 'string', 'max:64'],
            'eventDate' => ['required', 'string'],
            'period' => ['nullable', 'in:morning,afternoon,evening,full_day'],
            'timeOfDay' => ['nullable', 'string', 'max:255'],
            'venue' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'language' => ['nullable', 'in:en,om,am'],
            'paymentMethod' => ['nullable', 'string', 'max:32'],
            'paymentMethodLabel' => ['nullable', 'string', 'max:255'],
            'referenceNumber' => ['nullable', 'string', 'max:128'],
            'status' => ['nullable', 'in:pending,confirmed'],
            'assignedStaff' => ['nullable', 'array'],
            'assignedStaff.*' => ['string', 'max:255'],
            'assignedEmployeeIds' => ['nullable', 'array', 'max:20'],
            'assignedEmployeeIds.*' => ['integer'],
            'depositPaid' => ['nullable', 'numeric', 'min:0', 'max:100000000'],
        ]);

        $result = $this->bookings->create($request->all(), $request->user());

        return response()->json(['success' => true, 'data' => $this->presenter->present($result['booking'])]);
    }

    /**
     * Action-based update: confirm, reject, cancel, reschedule, record_balance, assign_staff
     * (employeeIds, or legacy staffNames), mark_notified, admin_notes, mark_completed,
     * update_details (venue, city, timeOfDay, notes).
     */
    public function update(Request $request, Booking $booking): JsonResponse
    {
        $request->validate([
            'action' => ['required', 'string'],
            'reason' => ['nullable', 'string', 'max:1000'],
            'reasonNotes' => ['nullable', 'string', 'max:1000'],
            'notes' => ['nullable', 'string', 'max:5000'],
            'adminNotes' => ['nullable', 'string', 'max:5000'],
            'staffNames' => ['nullable', 'array'],
            'staffNames.*' => ['string', 'max:255'],
            'employeeIds' => ['nullable', 'array', 'max:20'],
            'employeeIds.*' => ['integer'],
            'venue' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:255'],
            'timeOfDay' => ['nullable', 'string', 'max:255'],
            'newDate' => ['nullable', 'string'],
            'newPeriod' => ['nullable', 'in:morning,afternoon,evening,full_day'],
            'amount' => ['nullable', 'numeric'],
            'refundAmount' => ['nullable', 'numeric', 'min:0'],
            'method' => ['nullable', 'string', 'max:32'],
            'referenceNumber' => ['nullable', 'string', 'max:128'],
            'notifiedBy' => ['nullable', 'string', 'max:255'],
        ]);

        $result = $this->bookings->applyAction($booking, $request->input('action'), $request->all(), $request->user());

        return response()->json(array_filter([
            'success' => true,
            'data' => $this->presenter->present($result['booking']),
            'warning' => $result['warning'],
        ], fn ($v) => $v !== null));
    }

    /** Permanently removes a booking with its payments and uploaded receipts (owner only). */
    public function destroy(Booking $booking): JsonResponse
    {
        $paths = $booking->payments()->pluck('screenshot_path')->filter(fn ($p) => $p && str_starts_with($p, 'receipts/'));
        $snapshot = $booking->only(['booking_code', 'customer_name', 'event_date', 'status', 'package_id']);

        DB::transaction(function () use ($booking, $snapshot) {
            $booking->delete();
            $this->logger->log(
                'BOOKING_DELETED', 'Booking Deleted', 'bookings', 'bookings', $booking->id,
                "Permanently deleted booking {$snapshot['booking_code']} ({$snapshot['customer_name']}).",
                $snapshot
            );
        });
        Storage::disk('local')->delete($paths->all());

        return response()->json(['success' => true, 'data' => ['message' => 'Booking record removed.']]);
    }

    /** Short-lived link to the payment screenshot (15 minutes). */
    public function screenshot(Booking $booking, MediaStorage $media): JsonResponse
    {
        $payment = $booking->payments()->whereNotNull('screenshot_path')->latest()->first();
        if (! $payment) {
            throw new ApiException('NO_SCREENSHOT', 'No payment screenshot is attached to this booking.', 404, 'errors.screenshot_not_found');
        }

        return response()->json([
            'success' => true,
            'data' => [
                'screenshot_url' => $media->screenshotUrl($payment),
                'expires_in_seconds' => config('hawi.uploads.screenshot_url_ttl_seconds'),
            ],
        ]);
    }

    /** Expire stale holds now (the dashboard calls this when it opens). */
    public function expire(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->bookings->expireStale()]);
    }

    /** Replace all bookings with the demo set. Only available when HAWI_DEMO_MODE=true. */
    public function resetDemo(): JsonResponse
    {
        if (! config('hawi.demo_mode')) {
            throw new ApiException(
                'DEMO_MODE_DISABLED',
                'Resetting to demo bookings is disabled on this installation.',
                403,
                'errors.forbidden'
            );
        }

        DB::transaction(function () {
            Booking::query()->delete();
            app(DemoDataSeeder::class)->seedBookings();
            $this->logger->log('BOOKINGS_RESET_DEMO', 'Demo Bookings Restored', 'bookings', 'bookings', '*', 'All bookings were replaced with the demo set.');
        });

        return response()->json(['success' => true, 'data' => ['message' => 'Demo bookings restored.']]);
    }
}
