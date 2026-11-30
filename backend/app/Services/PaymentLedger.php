<?php

namespace App\Services;

use App\Models\Booking;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

/**
 * Pending vs completed payments, computed from the payments table on every
 * request (nothing is stored or cached):
 *
 *   received = verified deposits + verified balance payments − verified refunds
 *   Pending   : received <  package price   (unpaid when received <= 0, else partially paid)
 *   Completed : received >= package price   (overpaid when received > price)
 *
 * Only bookings that still carry an obligation are listed: pending (awaiting
 * confirmation), confirmed and completed. Rejected, cancelled and expired
 * bookings are not owed anything.
 */
class PaymentLedger
{
    public const BOOKING_STATUSES = ['pending', 'confirmed', 'completed'];

    public const PER_PAGE_OPTIONS = [10, 25, 50];

    /**
     * @param  array{tab?: string, search?: string, bookingStatus?: string, state?: string, method?: string, from?: string, to?: string, page?: int, perPage?: int}  $filters
     */
    public function list(array $filters): array
    {
        $tab = ($filters['tab'] ?? 'pending') === 'completed' ? 'completed' : 'pending';
        $perPage = (int) ($filters['perPage'] ?? 10);
        $perPage = in_array($perPage, self::PER_PAGE_OPTIONS, true) ? $perPage : 10;
        $page = max(1, (int) ($filters['page'] ?? 1));

        $base = $this->filtered($filters);
        $counts = [
            'pending' => (clone $base)->whereRaw('COALESCE(pay.received, 0) < bookings.package_price_snapshot')->count(),
            'completed' => (clone $base)->whereRaw('COALESCE(pay.received, 0) >= bookings.package_price_snapshot')->count(),
        ];

        $query = (clone $base)->whereRaw(
            $tab === 'pending'
                ? 'COALESCE(pay.received, 0) < bookings.package_price_snapshot'
                : 'COALESCE(pay.received, 0) >= bookings.package_price_snapshot'
        );
        $state = $filters['state'] ?? '';
        if ($tab === 'pending' && $state === 'unpaid') {
            $query->whereRaw('COALESCE(pay.received, 0) <= 0');
        } elseif ($tab === 'pending' && $state === 'partial') {
            $query->whereRaw('COALESCE(pay.received, 0) > 0');
        } elseif ($tab === 'completed' && $state === 'paid') {
            $query->whereRaw('COALESCE(pay.received, 0) = bookings.package_price_snapshot');
        } elseif ($tab === 'completed' && $state === 'overpaid') {
            $query->whereRaw('COALESCE(pay.received, 0) > bookings.package_price_snapshot');
        }

        // Pending: soonest event first (what to chase next). Completed: most recently paid first.
        $tab === 'pending'
            ? $query->orderBy('bookings.event_date')->orderBy('bookings.booking_code')
            : $query->orderByDesc('pay.last_paid_at')->orderByDesc('bookings.booking_code');

        $total = (clone $query)->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min($page, $lastPage);

        $rows = $query
            ->select('bookings.*', DB::raw('COALESCE(pay.received, 0) AS received_total'), 'pay.deposited', 'pay.awaiting', 'pay.last_paid_at')
            ->with(['payments' => fn ($q) => $q->orderBy('created_at')])
            ->forPage($page, $perPage)
            ->get()
            ->map(fn (Booking $b) => $this->row($b));

        return [
            'data' => $rows->values(),
            'meta' => ['tab' => $tab, 'page' => $page, 'perPage' => $perPage, 'total' => $total, 'lastPage' => $lastPage],
            'counts' => $counts,
        ];
    }

    /** Bookings in scope, joined with their payment totals, with search and filters applied. */
    private function filtered(array $filters): Builder
    {
        $totals = DB::table('payments')
            ->selectRaw("booking_id,
                SUM(CASE WHEN status = 'verified' AND kind IN ('deposit', 'balance') THEN amount
                         WHEN status = 'verified' AND kind = 'refund' THEN -amount ELSE 0 END) AS received,
                SUM(CASE WHEN status = 'verified' AND kind = 'deposit' THEN amount ELSE 0 END) AS deposited,
                SUM(CASE WHEN status = 'submitted' AND kind IN ('deposit', 'balance') THEN amount ELSE 0 END) AS awaiting,
                MAX(CASE WHEN status = 'verified' AND kind IN ('deposit', 'balance') THEN COALESCE(verified_at, created_at) END) AS last_paid_at")
            ->groupBy('booking_id');

        $search = trim((string) ($filters['search'] ?? ''));
        $digits = preg_replace('/\D/', '', $search); // phone search ignores spaces and +251
        $digits = str_starts_with($digits, '251') ? '0'.substr($digits, 3) : $digits;
        $status = $filters['bookingStatus'] ?? '';
        $method = $filters['method'] ?? '';

        return Booking::query()
            ->leftJoinSub($totals, 'pay', 'pay.booking_id', '=', 'bookings.id')
            ->whereIn('bookings.status', in_array($status, self::BOOKING_STATUSES, true) ? [$status] : self::BOOKING_STATUSES)
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                ->where('bookings.customer_name', 'like', "%{$search}%")
                ->orWhere('bookings.booking_code', 'like', "%{$search}%")
                ->when(strlen($digits) >= 3, fn ($q) => $q->orWhere('bookings.phone', 'like', "%{$digits}%"))
                ->orWhere('bookings.telegram_username', 'like', '%'.ltrim($search, '@').'%')
                ->orWhere('bookings.package_name_snapshot', 'like', "%{$search}%")))
            ->when($method !== '', fn ($q) => $q->whereExists(fn ($e) => $e->selectRaw('1')->from('payments as pm')
                ->whereColumn('pm.booking_id', 'bookings.id')
                ->where('pm.method', $method)
                ->where('pm.status', '!=', 'rejected')))
            ->when($filters['from'] ?? null, fn ($q, $d) => $q->where('bookings.event_date', '>=', $d))
            ->when($filters['to'] ?? null, fn ($q, $d) => $q->where('bookings.event_date', '<=', $d));
    }

    private function row(Booking $b): array
    {
        $price = (float) $b->package_price_snapshot;
        $received = round((float) $b->received_total, 2);
        $tz = config('hawi.timezone');

        // When did the booking become fully paid? Walk its verified payments in time order.
        $paidInFullAt = null;
        if ($received >= $price) {
            $running = 0.0;
            $verified = $b->payments
                ->where('status', 'verified')
                ->sortBy(fn ($p) => ($p->verified_at ?? $p->created_at)?->getTimestamp());
            foreach ($verified as $p) {
                $running += $p->kind === 'refund' ? -(float) $p->amount : (float) $p->amount;
                if ($paidInFullAt === null && $running >= $price) {
                    $paidInFullAt = $p->verified_at ?? $p->created_at;
                }
                if ($running < $price) {
                    $paidInFullAt = null; // a later refund re-opened the balance
                }
            }
        }

        $state = $received >= $price
            ? ($received > $price ? 'overpaid' : 'paid')
            : ($received > 0 ? 'partial' : 'unpaid');

        return [
            'bookingId' => $b->id,
            'bookingCode' => $b->booking_code,
            'customerName' => $b->customer_name,
            'phone' => $b->phone,
            'telegramUsername' => $b->telegram_username,
            'packageName' => $b->package_name_snapshot,
            'eventDate' => $b->event_date->toDateString(),
            'bookingStatus' => $b->status,
            'total' => $price,
            'deposited' => round((float) $b->deposited, 2),
            'received' => $received,
            'remaining' => round(max(0, $price - $received), 2),
            'overpaid' => round(max(0, $received - $price), 2),
            'awaitingVerification' => round((float) $b->awaiting, 2),
            'state' => $state,
            'lastPaymentAt' => $b->last_paid_at ? CarbonImmutable::parse($b->last_paid_at)->setTimezone($tz)->toIso8601String() : null,
            'paidInFullAt' => $paidInFullAt ? CarbonImmutable::parse($paidInFullAt)->setTimezone($tz)->toIso8601String() : null,
            'transactions' => $b->payments->map(fn ($p) => [
                'id' => $p->id,
                'kind' => $p->kind,
                'amount' => (float) $p->amount,
                'method' => $p->method,
                'reference' => $p->reference_number,
                'status' => $p->status,
                'at' => ($p->verified_at ?? $p->created_at)?->setTimezone($tz)->toIso8601String(),
            ])->values(),
        ];
    }
}
