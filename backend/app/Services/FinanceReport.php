<?php

namespace App\Services;

use App\Models\Booking;
use App\Models\Expense;
use App\Models\Payment;
use App\Models\Product;
use App\Support\StudioClock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Revenue = money the studio actually received: verified deposit and balance
 * payments, minus verified refunds. Each payment counts on the day it was
 * verified (falling back to when it was recorded), in Addis Ababa time.
 * Weeks start on Monday.
 *
 * Expenses (money spent, e.g. stock purchases) are reported apart from revenue, once per source record.
 * Stock is shown as three different things that are never added together: what was bought (an expense),
 * what is on the shelf (inventory value, an asset) and what was used up (consumption, not a new expense).
 */
class FinanceReport
{
    /** @var Collection<int, array{at: CarbonImmutable, amount: float, method: string}> */
    private Collection $payments;

    private CarbonImmutable $now;

    public function build(): array
    {
        $tz = config('hawi.timezone');
        $this->now = StudioClock::now();
        $from = $this->now->subYears(4)->startOfYear();

        $this->payments = Payment::query()
            ->where('status', 'verified')
            ->whereRaw('COALESCE(verified_at, created_at) >= ?', [$from->utc()->toDateTimeString()])
            ->get(['amount', 'kind', 'method', 'verified_at', 'created_at'])
            ->map(fn (Payment $p) => [
                'at' => CarbonImmutable::parse($p->verified_at ?? $p->created_at)->setTimezone($tz),
                'amount' => $p->kind === 'refund' ? -abs((float) $p->amount) : (float) $p->amount,
                'method' => $p->method ?: 'other',
            ]);

        $today = $this->now->startOfDay();
        $week = $this->now->startOfWeek(CarbonImmutable::MONDAY);
        $month = $this->now->startOfMonth();
        $year = $this->now->startOfYear();

        return [
            'generatedAt' => $this->now->toIso8601String(),
            'periods' => [
                'today' => $this->period($today, $this->now, $today->subDay(), $today),
                'week' => $this->period($week, $this->now, $week->subWeek(), $week),
                'month' => $this->period($month, $this->now, $month->subMonth(), $month),
                'year' => $this->period($year, $this->now, $year->subYear(), $year),
            ],
            'series' => [
                'daily' => $this->series(30, fn ($i) => $today->subDays($i), fn ($s) => $s->addDay(), fn ($s) => $s->toDateString()),
                'weekly' => $this->series(12, fn ($i) => $week->subWeeks($i), fn ($s) => $s->addWeek(), fn ($s) => $s->toDateString()),
                'monthly' => $this->series(12, fn ($i) => $month->subMonths($i), fn ($s) => $s->addMonth(), fn ($s) => $s->format('Y-m')),
                'yearly' => $this->series(5, fn ($i) => $year->subYears($i), fn ($s) => $s->addYear(), fn ($s) => $s->format('Y')),
            ],
            'byMethod' => [
                'month' => $this->byMethod($month, $this->now),
                'year' => $this->byMethod($year, $this->now),
            ],
            'awaitingVerification' => $this->awaiting(),
            'toCollect' => $this->toCollect(),
            'expenses' => [
                'month' => $this->expenses($month),
                'year' => $this->expenses($year),
            ],
            'stock' => [
                'inventoryValue' => round((float) Product::where('status', 'active')->selectRaw('SUM(quantity * purchase_price) AS v')->value('v'), 2),
                'consumptionMonth' => app(StockReports::class)->consumptionBetween($month, $this->now->addSecond()),
            ],
        ];
    }

    /** Total for [start, end) and for the previous period [prevStart, prevEnd). */
    private function period(CarbonImmutable $start, CarbonImmutable $end, CarbonImmutable $prevStart, CarbonImmutable $prevEnd): array
    {
        $current = $this->between($start, $end->addSecond());
        $previous = $this->between($prevStart, $prevEnd);

        return [
            'from' => $start->toDateString(),
            'total' => round($current->sum('amount'), 2),
            'count' => $current->where('amount', '>', 0)->count(),
            'previous' => round($previous->sum('amount'), 2),
        ];
    }

    /** The last $n buckets, oldest first. */
    private function series(int $n, callable $startOf, callable $next, callable $key): array
    {
        $rows = [];
        for ($i = $n - 1; $i >= 0; $i--) {
            $start = $startOf($i);
            $rows[] = [
                'key' => $key($start),
                'start' => $start->toDateString(),
                'total' => round($this->between($start, $next($start))->sum('amount'), 2),
            ];
        }

        return $rows;
    }

    private function byMethod(CarbonImmutable $start, CarbonImmutable $end): array
    {
        return $this->between($start, $end->addSecond())
            ->groupBy('method')
            ->map(fn ($rows, $method) => ['method' => $method, 'total' => round($rows->sum('amount'), 2)])
            ->sortByDesc('total')
            ->values()
            ->all();
    }

    private function between(CarbonImmutable $start, CarbonImmutable $end): Collection
    {
        return $this->payments->filter(fn ($p) => $p['at']->greaterThanOrEqualTo($start) && $p['at']->lessThan($end));
    }

    /** Expenses from $start (by expense date) up to today, by category. */
    private function expenses(CarbonImmutable $start): array
    {
        $rows = Expense::where('expense_date', '>=', $start->toDateString())->where('expense_date', '<=', $this->now->toDateString())
            ->selectRaw('category, SUM(amount) AS total, COUNT(*) AS n')->groupBy('category')->get();

        return [
            'total' => round((float) $rows->sum('total'), 2),
            'byCategory' => $rows->map(fn ($r) => ['category' => $r->category, 'label' => Expense::CATEGORY_LABELS[$r->category] ?? $r->category, 'total' => round((float) $r->total, 2), 'count' => (int) $r->n])->values()->all(),
        ];
    }

    /** Submitted deposits of bookings still pending (not of rejected, expired or cancelled ones). */
    private function awaiting(): array
    {
        $query = Payment::where('status', 'submitted')
            ->whereIn('kind', ['deposit', 'balance'])
            ->whereHas('booking', fn ($q) => $q->where('status', 'pending'));

        return ['total' => (float) (clone $query)->sum('amount'), 'count' => $query->count()];
    }

    /** Confirmed/completed bookings: package price minus what has been received so far (refunds subtracted). */
    private function toCollect(): array
    {
        $bookings = Booking::query()
            ->whereIn('status', ['confirmed', 'completed'])
            ->withSum(['payments as received' => fn ($q) => $q->where('status', 'verified')->whereIn('kind', ['deposit', 'balance'])], 'amount')
            ->withSum(['payments as refunded' => fn ($q) => $q->where('status', 'verified')->where('kind', 'refund')], 'amount')
            ->get(['id', 'package_price_snapshot']);

        $open = $bookings
            ->map(fn ($b) => max(0, (float) $b->package_price_snapshot - ((float) $b->received - (float) $b->refunded)))
            ->filter(fn ($remaining) => $remaining > 0);

        return ['total' => round($open->sum(), 2), 'count' => $open->count()];
    }
}
