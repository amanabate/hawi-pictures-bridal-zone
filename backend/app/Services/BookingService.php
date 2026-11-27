<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Booking;
use App\Models\CapacityRule;
use App\Models\Package;
use App\Models\Payment;
use App\Models\User;
use App\Support\ContactInput;
use App\Support\StudioClock;
use Closure;
use Illuminate\Support\Facades\DB;

class BookingService
{
    public function __construct(
        private readonly CapacityService $capacity,
        private readonly DateRules $dates,
        private readonly ActivityLogger $logger,
    ) {}

    /**
     * Creates a booking and its deposit payment atomically.
     *
     * $input keys: customerName, phone, telegramUsername, phoneOnly, packageId,
     * eventDate, period, timeOfDay, venue, city, notes, language, paymentMethod,
     * paymentMethodLabel, referenceNumber, screenshotPath; admin-only:
     * status, assignedStaff, isOwnerOverride, overrideReason.
     *
     * @return array{booking: Booking, payment: Payment, isDuplicateRef: bool}
     */
    public function create(array $input, ?User $admin = null): array
    {
        $isOverride = $admin?->isOwner() && ! empty($input['isOwnerOverride']);
        if (! empty($input['isOwnerOverride']) && ! $admin?->isOwner()) {
            throw new ApiException('FORBIDDEN', 'Only the Studio Owner can override capacity limits.', 403, 'errors.forbidden');
        }
        if ($isOverride && empty($input['overrideReason'])) {
            throw new ApiException(
                'REASON_REQUIRED',
                'A mandatory reason is required to add a booking over the capacity limit.',
                400,
                'validation.override_reason_required'
            );
        }

        $customerName = trim((string) ($input['customerName'] ?? ''));
        if ($customerName === '') {
            throw new ApiException('MISSING_FIELDS', 'Customer name is required.', 400, 'validation.missing_fields');
        }
        $phone = ContactInput::phone($input['phone'] ?? null);
        $phoneOnly = (bool) ($input['phoneOnly'] ?? false);
        $telegram = $phoneOnly ? null : ContactInput::telegram($input['telegramUsername'] ?? null);

        $period = in_array($input['period'] ?? null, Booking::PERIODS, true)
            ? $input['period']
            : Booking::periodFromLabel($input['timeOfDay'] ?? null);

        $eventDate = $input['eventDate'] ?? null;
        if ($admin) {
            $this->dates->assertNotPast(
                $eventDate,
                $isOverride ? 'Owner override cannot book past dates. Please choose today or a future date.' : 'This date has passed. Please choose a future date.'
            );
        } else {
            $this->dates->assertBookable($eventDate, (int) $this->dates->policies()['booking_min_days_ahead'], $period);
        }

        $package = Package::find($input['packageId'] ?? '') ?? throw new ApiException(
            'PACKAGE_NOT_FOUND',
            'The selected wedding package is not available.',
            400,
            'validation.package_not_found'
        );

        return $this->withDateLock($eventDate, function () use ($input, $admin, $isOverride, $customerName, $phone, $phoneOnly, $telegram, $period, $eventDate, $package) {
            if (! $isOverride) {
                $this->capacity->assertFits($eventDate, $period);
            }

            $reference = trim((string) ($input['referenceNumber'] ?? ''));
            $isDuplicateRef = $reference !== '' && Payment::whereRaw('LOWER(TRIM(reference_number)) = ?', [mb_strtolower($reference)])->exists();
            $deposit = $package->depositAmount();
            $status = $admin && ($input['status'] ?? null) === 'confirmed' ? 'confirmed' : 'pending';
            $expiryHours = CapacityRule::current()->expiration_hours;

            $booking = Booking::create([
                'booking_code' => $this->nextBookingCode(),
                'customer_name' => $customerName,
                'phone' => $phone,
                'telegram_username' => $telegram,
                'phone_only' => $phoneOnly || $telegram === null,
                'language' => in_array($input['language'] ?? null, ['en', 'om', 'am'], true) ? $input['language'] : 'om',
                'package_id' => $package->id,
                'package_name_snapshot' => ($package->name['om'] ?? '') ?: $package->display_name,
                'package_price_snapshot' => $package->price_birr,
                'package_price_display' => $package->price_display,
                'deposit_amount_snapshot' => $deposit,
                'deposit_display' => $package->deposit_display,
                'event_date' => $eventDate,
                'period' => $period,
                'time_of_day' => $input['timeOfDay'] ?? null,
                'venue' => trim((string) ($input['venue'] ?? '')),
                'city' => trim((string) ($input['city'] ?? '')) ?: 'Addis Ababa',
                'notes' => trim((string) ($input['notes'] ?? '')) ?: null,
                'status' => $status,
                'payment_status' => $status === 'confirmed' ? 'deposit_paid' : 'deposit_submitted',
                'payment_method' => $input['paymentMethod'] ?? ($admin ? 'cash' : 'telebirr'),
                'payment_method_label' => $input['paymentMethodLabel'] ?? null,
                'hold_expires_at' => $status === 'pending' ? now()->addHours($expiryHours) : null,
                'created_by' => $admin?->id,
                'assigned_staff_names' => $input['assignedStaff'] ?? null,
                'is_overridden_by_owner' => $isOverride,
                'override_reason' => $isOverride ? $input['overrideReason'] : null,
            ]);

            $payment = $booking->payments()->create([
                'kind' => 'deposit',
                'amount' => $deposit,
                'method' => $booking->payment_method,
                'reference_number' => $reference !== '' ? $reference : 'MANUAL-'.now()->getTimestampMs(),
                'screenshot_path' => $input['screenshotPath'] ?? null,
                'status' => $status === 'confirmed' ? 'verified' : 'submitted',
                'is_duplicate_ref' => $isDuplicateRef,
                'recorded_by' => $admin?->id,
                'verified_by' => $status === 'confirmed' ? $admin?->id : null,
                'verified_at' => $status === 'confirmed' ? now() : null,
            ]);

            $snapshot = [
                'booking_code' => $booking->booking_code,
                'customer_name' => $customerName,
                'event_date' => $eventDate,
                'package_id' => $package->id,
                'is_duplicate_ref' => $isDuplicateRef,
                'is_owner_override' => $isOverride,
            ];

            if ($admin) {
                $this->logger->log(
                    $isOverride ? 'BOOKING_OVERRIDE_CREATED' : 'BOOKING_CREATED',
                    $isOverride ? 'Capacity Override Booking Created' : 'Direct Booking Created',
                    'bookings', 'bookings', $booking->id,
                    sprintf('%s added reservation %s for %s (%s).', $admin->roleLabel(), $booking->booking_code, $eventDate, $isOverride ? 'OVER CAPACITY' : 'Normal capacity'),
                    null, $snapshot
                );
            } else {
                $this->logger->log(
                    'BOOKING_CREATED', 'New Booking Received', 'bookings', 'bookings', $booking->id,
                    sprintf('Reservation %s submitted by %s for %s.', $booking->booking_code, $customerName, $eventDate),
                    null, $snapshot, 'Customer'
                );
            }

            return ['booking' => $booking, 'payment' => $payment, 'isDuplicateRef' => $isDuplicateRef];
        });
    }

    /**
     * Applies an admin action from PATCH /api/admin/bookings/{id}.
     *
     * @return array{booking: Booking, warning: ?string}
     */
    public function applyAction(Booking $booking, string $action, array $data, User $admin): array
    {
        $before = $booking->only(['status', 'payment_status', 'event_date', 'period', 'status_reason', 'assigned_staff_names', 'notified_at', 'admin_private_notes']);
        $warning = null;
        $reasonText = fn () => trim(implode(' - ', array_filter([$data['reason'] ?? null, $data['reasonNotes'] ?? null])));

        return DB::transaction(function () use ($booking, $action, $data, $admin, $before, &$warning, $reasonText) {
            [$title, $details] = match ($action) {
                'confirm' => $this->confirm($booking, $admin),
                'reject' => $this->close($booking, 'rejected', $reasonText()),
                'cancel' => $this->close($booking, 'cancelled', $reasonText(), $data['refundStatus'] ?? null),
                'reschedule' => $this->reschedule($booking, $data),
                'record_balance' => $this->recordBalance($booking, $data, $admin),
                'assign_staff' => $this->assignStaff($booking, $data, $warning),
                'mark_notified' => $this->markNotified($booking, $data, $admin),
                'admin_notes' => $this->saveNotes($booking, $data['notes'] ?? null),
                'mark_completed' => $this->complete($booking),
                default => throw new ApiException('INVALID_ACTION', 'Unknown action specified.', 400, 'errors.invalid_action'),
            };

            // Status actions may carry an updated internal note in the same request.
            if ($action !== 'admin_notes' && array_key_exists('adminNotes', $data)) {
                $booking->admin_private_notes = $data['adminNotes'] ?: null;
            }

            $booking->save();

            $this->logger->log(
                'BOOKING_'.strtoupper($action), $title, 'bookings', 'bookings', $booking->id, $details,
                $before, $booking->only(array_keys($before)) + ($warning ? ['warning' => $warning] : [])
            );

            return ['booking' => $booking->fresh('payments'), 'warning' => $warning];
        });
    }

    /** Expires pending bookings whose hold ran out or whose event date passed. */
    public function expireStale(): array
    {
        $now = now();
        $today = StudioClock::today();

        $remindersDue = Booking::where('status', 'pending')
            ->where('created_at', '<=', $now->copy()->subHours(config('hawi.booking.reminder_after_hours')))
            ->where(fn ($q) => $q->whereNull('hold_expires_at')->orWhere('hold_expires_at', '>', $now))
            ->where('event_date', '>=', $today)
            ->count();

        $expiredCodes = [];
        $stale = Booking::where('status', 'pending')
            ->where(fn ($q) => $q->where('hold_expires_at', '<=', $now)->orWhere('event_date', '<', $today))
            ->orderBy('created_at')
            ->get();

        foreach ($stale as $booking) {
            $reason = $booking->event_date->toDateString() < $today
                ? 'Event date passed without confirmation deposit verification.'
                : sprintf('Payment window exceeded (%d hours elapsed).', CapacityRule::current()->expiration_hours);

            DB::transaction(function () use ($booking, $reason) {
                $booking->update([
                    'status' => 'expired',
                    'status_reason' => $reason,
                    'rejection_reason' => $reason,
                    'notified_at' => null,
                    'notified_by' => null,
                    'notification_method' => null,
                    'admin_private_notes' => $booking->admin_private_notes
                        ? "{$booking->admin_private_notes} · Auto-expired: {$reason}"
                        : "Auto-expired: {$reason}",
                ]);

                $this->logger->log(
                    'BOOKING_EXPIRED', 'Booking Auto-Expired', 'bookings', 'bookings', $booking->id,
                    "{$booking->booking_code} expired and released its date: {$reason}",
                    ['status' => 'pending'], ['status' => 'expired', 'hold_expires_at' => $booking->hold_expires_at?->toIso8601ZuluString()],
                    'System Cron'
                );
            });

            $expiredCodes[] = $booking->booking_code;
        }

        return [
            'expiredCount' => count($expiredCodes),
            'remindersDue' => $remindersDue,
            'expiredCodes' => $expiredCodes,
        ];
    }

    private function confirm(Booking $booking, User $admin): array
    {
        $booking->status = 'confirmed';
        $booking->payment_status = 'deposit_paid';
        $booking->hold_expires_at = null;
        $booking->payments()->where('kind', 'deposit')->update([
            'status' => 'verified', 'verified_by' => $admin->id, 'verified_at' => now(),
        ]);

        return ['Booking Confirmed', "Booking {$booking->booking_code} marked Confirmed by {$admin->roleLabel()}."];
    }

    private function close(Booking $booking, string $status, string $reason, ?string $refundStatus = null): array
    {
        if ($reason === '') {
            throw new ApiException(
                'REASON_REQUIRED',
                $status === 'rejected' ? 'A rejection reason is required.' : 'A cancellation reason is required.',
                400,
                'validation.reason_required'
            );
        }

        $booking->status = $status;
        $booking->status_reason = $reason;
        $booking->{$status === 'rejected' ? 'rejection_reason' : 'cancellation_reason'} = $reason;
        $booking->notified_at = null;
        $booking->notified_by = null;
        $booking->notification_method = null;
        $booking->hold_expires_at = null;

        if ($status === 'rejected') {
            $booking->payments()->where('kind', 'deposit')->update(['status' => 'rejected']);
        }
        if ($refundStatus !== null) {
            if (! in_array($refundStatus, ['unpaid', 'deposit_submitted', 'deposit_paid', 'fully_paid', 'refunded'], true)) {
                throw new ApiException('INVALID_REFUND_STATUS', 'Unknown refund status.', 400, 'validation.invalid_input');
            }
            $booking->payment_status = $refundStatus;
        }

        $label = ucfirst($status);

        return ["Booking $label", "Booking {$booking->booking_code} changed to $label (Reason: $reason). Date capacity released."];
    }

    private function reschedule(Booking $booking, array $data): array
    {
        $newDate = $data['newDate'] ?? null;
        if (! $newDate) {
            throw new ApiException('MISSING_DATE', 'New event date is required.', 400, 'validation.new_date_required');
        }
        $this->dates->assertNotPast($newDate);
        $newPeriod = in_array($data['newPeriod'] ?? null, Booking::PERIODS, true) ? $data['newPeriod'] : $booking->period;

        $this->withDateLock($newDate, fn () => $this->capacity->assertFits($newDate, $newPeriod, $booking->id));

        $oldDate = $booking->event_date->toDateString();
        $booking->event_date = $newDate;
        $booking->period = $newPeriod;
        $booking->status = 'pending'; // must be re-confirmed for the new date
        $booking->hold_expires_at = now()->addHours(CapacityRule::current()->expiration_hours);

        return ['Booking Rescheduled', "Booking {$booking->booking_code} moved from $oldDate to $newDate."];
    }

    private function recordBalance(Booking $booking, array $data, User $admin): array
    {
        $amount = (float) ($data['amount'] ?? 0);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'Payment amount must be greater than zero.', 400, 'validation.invalid_amount');
        }

        $booking->payments()->create([
            'kind' => 'balance',
            'amount' => $amount,
            'method' => $data['method'] ?? 'telebirr',
            'reference_number' => $data['referenceNumber'] ?? 'BAL-'.now()->getTimestampMs(),
            'status' => 'verified',
            'recorded_by' => $admin->id,
            'verified_by' => $admin->id,
            'verified_at' => now(),
        ]);

        $paid = $booking->payments()->whereIn('status', ['verified', 'submitted'])->whereIn('kind', ['deposit', 'balance'])->sum('amount');
        $booking->payment_status = $paid >= $booking->package_price_snapshot ? 'fully_paid' : 'deposit_paid';

        return ['Balance Payment Recorded', sprintf('Recorded %s ETB balance payment for %s.', number_format($amount), $booking->booking_code)];
    }

    private function assignStaff(Booking $booking, array $data, ?string &$warning): array
    {
        $names = array_values(array_unique(array_filter(array_map('strval', (array) ($data['staffNames'] ?? [])))));
        $booking->assigned_staff_names = $names;
        if (array_key_exists('staffId', $data)) {
            $booking->assigned_staff_id = User::whereKey($data['staffId'])->value('id');
        }

        if ($names !== []) {
            $conflict = Booking::active()
                ->where('id', '!=', $booking->id)
                ->whereDate('event_date', $booking->event_date)
                ->where(fn ($q) => $q->where('period', $booking->period)->orWhere('period', 'full_day'))
                ->get(['booking_code', 'assigned_staff_names'])
                ->first(fn ($b) => array_intersect($b->assigned_staff_names ?? [], $names) !== []);

            if ($conflict) {
                $warning = "Staff member is already assigned to booking {$conflict->booking_code} during the same period ({$booking->period}).";
            }
        }

        return ['Staff Assigned', sprintf('Assigned staff [%s] to booking %s.', implode(', ', $names), $booking->booking_code)];
    }

    private function markNotified(Booking $booking, array $data, User $admin): array
    {
        $method = in_array($data['method'] ?? null, ['telegram', 'phone_call', 'copied'], true) ? $data['method'] : 'telegram';
        $booking->notified_at = now();
        $booking->notified_by = $data['notifiedBy'] ?? $admin->roleLabel();
        $booking->notification_method = $method;

        $how = ['telegram' => 'on Telegram', 'phone_call' => 'by phone call', 'copied' => 'via copied message'][$method];

        return ['Client Notified', "Client {$booking->customer_name} ({$booking->booking_code}) notified $how by {$booking->notified_by}."];
    }

    private function saveNotes(Booking $booking, ?string $notes): array
    {
        $booking->admin_private_notes = $notes ?: null;

        return ['Internal Note Saved', "Updated internal notes for {$booking->booking_code}."];
    }

    private function complete(Booking $booking): array
    {
        $booking->status = 'completed';

        return ['Booking Completed', "Booking {$booking->booking_code} marked Completed."];
    }

    /**
     * HAWI-<year>-<4+ digit sequence>, allocated under a row lock. Skips codes
     * already taken (older records used random 4-digit suffixes).
     */
    private function nextBookingCode(): string
    {
        DB::table('sequences')->insertOrIgnore(['name' => 'booking_code', 'value' => 0]);
        $value = (int) DB::table('sequences')->where('name', 'booking_code')->lockForUpdate()->value('value');
        $year = StudioClock::now()->format('Y');

        do {
            $value++;
            $code = sprintf('HAWI-%s-%04d', $year, $value);
        } while (Booking::where('booking_code', $code)->exists());

        DB::table('sequences')->where('name', 'booking_code')->update(['value' => $value]);

        return $code;
    }

    /**
     * Serialises bookings for one date: MySQL named lock + transaction, so two
     * customers cannot both take the last slot.
     */
    private function withDateLock(string $date, Closure $callback): mixed
    {
        $isMysql = DB::getDriverName() === 'mysql';
        $lock = 'hawi_booking_date_'.$date;

        if ($isMysql && ! DB::selectOne('SELECT GET_LOCK(?, 10) AS acquired', [$lock])->acquired) {
            throw new ApiException('BUSY', 'The booking system is busy. Please try again.', 503, 'errors.server_busy');
        }

        try {
            return DB::transaction($callback);
        } finally {
            if ($isMysql) {
                DB::selectOne('SELECT RELEASE_LOCK(?) AS released', [$lock]);
            }
        }
    }
}
