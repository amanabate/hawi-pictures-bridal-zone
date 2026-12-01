<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Booking;
use App\Models\Package;
use App\Models\Payment;
use App\Models\User;
use App\Support\ContactInput;
use App\Support\StaffPermissions;
use App\Support\StudioClock;
use Closure;
use Illuminate\Support\Facades\DB;

class BookingService
{
    public function __construct(
        private readonly DateRules $dates,
        private readonly DayAvailability $availability,
        private readonly ActivityLogger $logger,
        private readonly AssignmentService $assignments,
        private readonly StudioNotifier $notifier,
    ) {}

    /**
     * Creates a booking and its deposit payment atomically.
     *
     * $input keys: customerName, phone, telegramUsername, phoneOnly, packageId,
     * eventDate, period, timeOfDay, venue, city, notes, language, paymentMethod,
     * paymentMethodLabel, referenceNumber, screenshotPath; admin-only:
     * status, assignedStaff (names), assignedEmployeeIds (camera men / makeup artists).
     *
     * @return array{booking: Booking, payment: ?Payment, isDuplicateRef: bool}
     */
    public function create(array $input, ?User $admin = null): array
    {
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
            $this->dates->assertNotPast($eventDate);
        } else {
            $this->dates->assertBookable($eventDate, (int) $this->dates->policies()['booking_min_days_ahead'], $period);
        }

        $package = Package::find($input['packageId'] ?? '') ?? throw new ApiException(
            'PACKAGE_NOT_FOUND',
            'The selected wedding package is not available.',
            400,
            'validation.package_not_found'
        );

        return $this->withDateLock($eventDate, function () use ($input, $admin, $customerName, $phone, $phoneOnly, $telegram, $period, $eventDate, $package) {
            // Customers can't book closed or full days; bookings the studio adds itself are not limited.
            if (! $admin) {
                $this->availability->assertOpen($eventDate);
            }

            $reference = trim((string) ($input['referenceNumber'] ?? ''));
            $isDuplicateRef = $reference !== '' && Payment::whereRaw('LOWER(TRIM(reference_number)) = ?', [mb_strtolower($reference)])->exists();
            $deposit = $package->depositAmount();
            $status = $admin && ($input['status'] ?? null) === 'confirmed' ? 'confirmed' : 'pending';

            $booking = Booking::create([
                'booking_code' => $this->nextBookingCode(),
                'customer_name' => $customerName,
                'phone' => $phone,
                'telegram_username' => $telegram,
                'phone_only' => $phoneOnly || $telegram === null,
                'language' => in_array($input['language'] ?? null, ['en', 'om', 'am'], true) ? $input['language'] : 'en',
                'package_id' => $package->id,
                'package_name_snapshot' => ($package->name['en'] ?? '') ?: (($package->name['om'] ?? '') ?: $package->display_name),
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
                'payment_status' => $admin ? 'unpaid' : 'deposit_submitted', // studio bookings: set from real payments below
                'payment_method' => $input['paymentMethod'] ?? ($admin ? 'cash' : 'telebirr'),
                'payment_method_label' => $input['paymentMethodLabel'] ?? null,
                'hold_expires_at' => $status === 'pending' ? now()->addHours($this->holdHours()) : null,
                'created_by' => $admin?->id,
                'assigned_staff_names' => $input['assignedStaff'] ?? null,
            ]);

            // Customers submit a deposit to be checked. The studio records what was actually paid:
            // a confirmed studio booking records `depositPaid` (default: the package deposit, 0 = nothing yet);
            // a pending one records nothing until the deposit arrives (see confirm()).
            $paidNow = $admin
                ? ($status === 'confirmed' ? (float) ($input['depositPaid'] ?? $deposit) : 0.0)
                : $deposit;
            $payment = null;
            if ($paidNow > 0) {
                $payment = $booking->payments()->create([
                    'kind' => 'deposit',
                    'amount' => $paidNow,
                    'method' => $booking->payment_method,
                    'reference_number' => $reference !== '' ? $reference : 'MANUAL-'.now()->getTimestampMs(),
                    'screenshot_path' => $input['screenshotPath'] ?? null,
                    'status' => $admin ? 'verified' : 'submitted',
                    'is_duplicate_ref' => $isDuplicateRef,
                    'recorded_by' => $admin?->id,
                    'verified_by' => $admin?->id,
                    'verified_at' => $admin ? now() : null,
                ]);
            }
            if ($admin) {
                $booking->payment_status = $this->paymentStatusFor($booking);
                $booking->save();
            }

            $snapshot = [
                'booking_code' => $booking->booking_code,
                'customer_name' => $customerName,
                'event_date' => $eventDate,
                'package_id' => $package->id,
                'is_duplicate_ref' => $isDuplicateRef,
            ];

            // Team chosen on the form: checked for clashes; any clash cancels the whole booking.
            if ($admin && ! empty($input['assignedEmployeeIds'])) {
                $booking = $this->assignments->sync($booking, (array) $input['assignedEmployeeIds'], $admin);
            }

            $this->notifier->send(
                $this->notifier->bookingDesk($admin), 'new_booking', 'New booking',
                sprintf('%s · %s%s', StudioNotifier::bookingLine($booking), $booking->package_name_snapshot, $admin ? ' (added by '.$admin->name.')' : ''),
                StudioNotifier::bookingExtra($booking),
                // customer bookings already push through PushNotifier::notifyNewBooking (once per device)
                push: (bool) $admin,
            );

            if ($admin) {
                $this->logger->log(
                    'BOOKING_CREATED', 'Direct Booking Created', 'bookings', 'bookings', $booking->id,
                    sprintf('%s added reservation %s for %s.', $admin->roleLabel(), $booking->booking_code, $eventDate),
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
        // Assigning employees (by id) has its own rules, log and notifications.
        if ($action === 'assign_staff' && array_key_exists('employeeIds', $data)) {
            return ['booking' => $this->assignments->sync($booking, (array) ($data['employeeIds'] ?? []), $admin), 'warning' => null];
        }
        // Money in or out: owner, or a receptionist the owner authorized.
        if ($action === 'record_balance' || ($action === 'cancel' && (float) ($data['refundAmount'] ?? 0) > 0)) {
            StaffPermissions::assertCanRecordPayments($admin);
        }

        $before = $booking->only(['status', 'payment_status', 'event_date', 'period', 'status_reason', 'assigned_staff_names', 'notified_at', 'admin_private_notes']);
        $warning = null;
        $reasonText = fn () => trim(implode(' - ', array_filter([$data['reason'] ?? null, $data['reasonNotes'] ?? null])));

        return DB::transaction(function () use ($booking, $action, $data, $admin, $before, &$warning, $reasonText) {
            [$title, $details] = match ($action) {
                'confirm' => $this->confirm($booking, $admin),
                'reject' => $this->close($booking, 'rejected', $reasonText()),
                'cancel' => $this->close($booking, 'cancelled', $reasonText(), $data['refundStatus'] ?? null, $data, $admin),
                'reschedule' => $this->reschedule($booking, $data),
                'record_balance' => $this->recordBalance($booking, $data, $admin),
                'assign_staff' => $this->assignStaff($booking, $data, $warning),
                'mark_notified' => $this->markNotified($booking, $data, $admin),
                'admin_notes' => $this->saveNotes($booking, $data['notes'] ?? null),
                'mark_completed' => $this->complete($booking),
                'update_details' => $this->updateDetails($booking, $data),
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

            $this->notifyChange($booking, $action, $details, $admin, $warning);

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
                : sprintf('Payment window exceeded (%d hours elapsed).', $this->holdHours());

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
                    "{$booking->booking_code} expired: {$reason}",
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
        $booking->hold_expires_at = null;
        $deposits = $booking->payments()->where('kind', 'deposit');
        if ($deposits->exists()) {
            // The customer's submitted deposit is now checked: it becomes revenue today.
            $deposits->where('status', '!=', 'verified')->update([
                'status' => 'verified', 'verified_by' => $admin->id, 'verified_at' => now(),
            ]);
        } elseif ((float) $booking->deposit_amount_snapshot > 0) {
            // Studio booking registered as pending: confirming means the deposit was received.
            $booking->payments()->create([
                'kind' => 'deposit',
                'amount' => $booking->deposit_amount_snapshot,
                'method' => $booking->payment_method ?: 'cash',
                'reference_number' => 'CONFIRM-'.now()->getTimestampMs(),
                'status' => 'verified',
                'recorded_by' => $admin->id,
                'verified_by' => $admin->id,
                'verified_at' => now(),
            ]);
        }
        $booking->payment_status = $this->paymentStatusFor($booking);

        return ['Booking Confirmed', "Booking {$booking->booking_code} marked Confirmed by {$admin->roleLabel()}."];
    }

    private function close(Booking $booking, string $status, string $reason, ?string $refundStatus = null, array $data = [], ?User $admin = null): array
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

        // Money given back to the client is recorded as a refund, so revenue goes down by that amount.
        $refund = round((float) ($data['refundAmount'] ?? 0), 2);
        $refundNote = '';
        if ($status === 'cancelled' && $refund > 0) {
            $received = $this->receivedTotal($booking);
            if ($refund > $received) {
                throw new ApiException(
                    'REFUND_TOO_LARGE',
                    sprintf('The refund cannot be more than the %s Birr received for this booking.', number_format($received)),
                    400,
                    'validation.invalid_amount'
                );
            }
            $booking->payments()->create([
                'kind' => 'refund',
                'amount' => $refund,
                'method' => $data['method'] ?? ($booking->payment_method ?: 'cash'),
                'reference_number' => $data['referenceNumber'] ?? 'REFUND-'.now()->getTimestampMs(),
                'status' => 'verified',
                'recorded_by' => $admin?->id,
                'verified_by' => $admin?->id,
                'verified_at' => now(),
            ]);
            $booking->payment_status = $this->paymentStatusFor($booking);
            $refundNote = sprintf(' Refunded %s Birr.', number_format($refund));
        }

        $label = ucfirst($status);

        return ["Booking $label", "Booking {$booking->booking_code} changed to $label (Reason: $reason).$refundNote"];
    }

    private function reschedule(Booking $booking, array $data): array
    {
        $newDate = $data['newDate'] ?? null;
        if (! $newDate) {
            throw new ApiException('MISSING_DATE', 'New event date is required.', 400, 'validation.new_date_required');
        }
        $this->dates->assertNotPast($newDate);
        $newPeriod = in_array($data['newPeriod'] ?? null, Booking::PERIODS, true) ? $data['newPeriod'] : $booking->period;

        $oldDate = $booking->event_date->toDateString();
        $booking->event_date = $newDate;
        $booking->period = $newPeriod;
        $booking->status = 'pending'; // must be re-confirmed for the new date
        $booking->hold_expires_at = now()->addHours($this->holdHours());

        return ['Booking Rescheduled', "Booking {$booking->booking_code} moved from $oldDate to $newDate."];
    }

    private function recordBalance(Booking $booking, array $data, User $admin): array
    {
        $amount = round((float) ($data['amount'] ?? 0), 2);
        if ($amount <= 0) {
            throw new ApiException('INVALID_AMOUNT', 'Payment amount must be greater than zero.', 400, 'validation.invalid_amount');
        }
        // A pending booking's deposit is still being checked; confirming it records that money.
        // Recording more before then would count the deposit twice.
        if (! in_array($booking->status, ['confirmed', 'completed'], true)) {
            throw new ApiException(
                'BOOKING_NOT_CONFIRMED',
                'Confirm the booking first. Payments can be recorded for confirmed or completed bookings only.',
                409,
                'errors.invalid_action'
            );
        }
        // The same transaction must not be recorded twice.
        $reference = trim((string) ($data['referenceNumber'] ?? ''));
        if ($reference !== '' && Payment::whereRaw('LOWER(TRIM(reference_number)) = ?', [mb_strtolower($reference)])
            ->where('status', '!=', 'rejected')->exists()) {
            throw new ApiException(
                'DUPLICATE_PAYMENT',
                "A payment with reference {$reference} is already recorded.",
                409,
                'validation.duplicate_reference'
            );
        }

        $booking->payments()->create([
            'kind' => 'balance',
            'amount' => $amount,
            'method' => $data['method'] ?? 'cash',
            'reference_number' => $reference !== '' ? $reference : 'BAL-'.now()->getTimestampMs(),
            'status' => 'verified',
            'recorded_by' => $admin->id,
            'verified_by' => $admin->id,
            'verified_at' => now(),
        ]);

        $booking->payment_status = $this->paymentStatusFor($booking);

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

    /** Booking information the desk can correct: venue, city, time of day and the client's requirements. */
    private function updateDetails(Booking $booking, array $data): array
    {
        $changes = [];
        foreach (['venue' => 'venue', 'city' => 'city', 'timeOfDay' => 'time_of_day', 'notes' => 'notes'] as $key => $column) {
            if (array_key_exists($key, $data)) {
                $value = trim((string) $data[$key]);
                $value = $value === '' ? ($column === 'venue' ? '' : ($column === 'city' ? 'Addis Ababa' : null)) : $value;
                if ((string) $booking->{$column} !== (string) $value) {
                    $booking->{$column} = $value;
                    $changes[] = str_replace('_', ' ', $column);
                }
            }
        }
        if ($changes === []) {
            throw new ApiException('NOTHING_CHANGED', 'Nothing was changed.', 400, 'validation.invalid_input');
        }

        return ['Booking Details Updated', sprintf('Updated %s for %s.', implode(', ', $changes), $booking->booking_code)];
    }

    /** Tells the assigned employees and the rest of the desk what changed. */
    private function notifyChange(Booking $booking, string $action, string $details, User $actor, ?string &$warning): void
    {
        $line = StudioNotifier::bookingLine($booking);
        $extra = StudioNotifier::bookingExtra($booking);
        [$kind, $title, $toTeam] = match ($action) {
            'reschedule' => ['booking_rescheduled', 'Booking date changed', "{$line}: the date or time changed. {$details}"],
            'cancel' => ['booking_cancelled', 'Booking cancelled', "{$line} was cancelled. Reason: {$booking->cancellation_reason}"],
            'reject' => ['booking_cancelled', 'Booking cancelled', "{$line} was rejected and will not go ahead."],
            'update_details' => ['assignment_changed', 'Assignment details changed', "{$line}: {$details}"],
            'confirm' => ['booking_changed', 'Booking confirmed', "{$line} is confirmed."],
            default => [null, null, null],
        };
        if ($kind === null) {
            return;
        }

        $this->notifier->send($this->notifier->assignedUsers($booking), $kind, $title, $toTeam, $extra);
        if ($action !== 'confirm') {
            $this->notifier->send($this->notifier->bookingDesk($actor), 'booking_changed', $title, "{$details} (by {$actor->name})", $extra);
        }

        // Moved to a time when someone on the team is already busy elsewhere: say so.
        if ($action === 'reschedule') {
            foreach ($booking->assignments()->with('employee')->where('status', '!=', 'completed')->get() as $a) {
                if ($a->employee && ($clash = $this->assignments->conflictFor($a->employee, $booking))) {
                    $warning = trim(($warning ? $warning.' ' : '')."{$a->employee->full_name} is also assigned to {$clash->booking_code} at that time; change the team if needed.");
                }
            }
        }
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
     * Serialises customer bookings for one date (MySQL named lock + transaction),
     * so two customers cannot both take the last place on a day.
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

    /** Verified deposits + balance payments minus verified refunds. */
    private function receivedTotal(Booking $booking): float
    {
        $rows = $booking->payments()->where('status', 'verified')->get(['kind', 'amount']);

        return round(
            $rows->whereIn('kind', ['deposit', 'balance'])->sum('amount') - $rows->where('kind', 'refund')->sum('amount'),
            2
        );
    }

    /** unpaid / deposit_submitted / deposit_paid / fully_paid / refunded, from the booking's real payments. */
    private function paymentStatusFor(Booking $booking): string
    {
        $verified = $booking->payments()->where('status', 'verified');
        $refunded = (float) (clone $verified)->where('kind', 'refund')->sum('amount');
        $received = $this->receivedTotal($booking);

        if ($refunded > 0 && $received <= 0) {
            return 'refunded';
        }
        if ($received >= (float) $booking->package_price_snapshot && $received > 0) {
            return 'fully_paid';
        }
        if ($received > 0) {
            return 'deposit_paid';
        }

        return $booking->payments()->where('status', 'submitted')->exists() ? 'deposit_submitted' : 'unpaid';
    }

    /** Hours an unpaid booking is held before it expires (config hawi.booking.hold_hours). */
    private function holdHours(): int
    {
        return max(1, (int) config('hawi.booking.hold_hours', 48));
    }
}
