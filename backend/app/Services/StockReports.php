<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\Product;
use App\Models\StockAlert;
use App\Models\StockMovement;
use App\Models\StockPurchase;
use App\Models\StockPurchaseItem;
use App\Models\StockReturn;
use App\Models\StockUsage;
use App\Support\StudioClock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * Stock overview and reports, computed from the database on every request.
 *
 *   inventory value   = Σ quantity on hand × latest unit cost (active products)
 *   purchases         = what was bought (stock purchases; also a Finance expense)
 *   consumption       = what left the shelf through usage, damage or expiry (valued at cost when it left);
 *                       not an expense, because the money was spent when the stock was bought.
 */
class StockReports
{
    public const TYPES = ['inventory', 'distributions', 'employee_stock', 'returns', 'by_category', 'low_stock', 'out_of_stock', 'purchases', 'usage', 'damaged_wasted', 'adjustments', 'employee_usage', 'customer_usage', 'expiring', 'valuation'];

    public const TITLES = [
        'inventory' => 'Current inventory',
        'distributions' => 'Employee distribution history',
        'employee_stock' => 'Employee current stock',
        'returns' => 'Returned products',
        'by_category' => 'Products by category',
        'damaged_wasted' => 'Damaged, wasted and lost stock',
        'adjustments' => 'Stock adjustments',
        'low_stock' => 'Low stock',
        'out_of_stock' => 'Out of stock',
        'purchases' => 'Purchases',
        'usage' => 'Usage / consumption',
        'employee_usage' => 'Employee usage',
        'customer_usage' => 'Usage by bride / customer',
        'expiring' => 'Expiring products',
        'valuation' => 'Inventory valuation',
    ];

    /** Movement types that take stock off the shelf for good (consumption). */
    public const CONSUMPTION_TYPES = ['usage', 'distribution', 'damaged', 'wasted', 'lost', 'expired'];

    /** Losses: stock that left without being used for work. */
    public const LOSS_TYPES = ['damaged', 'wasted', 'lost', 'expired'];

    /** Corrections recorded by hand (not purchases or usage). */
    public const ADJUSTMENT_TYPES = ['adjustment', 'damaged', 'wasted', 'lost', 'expired', 'return', 'reversal'];

    public function __construct(private readonly StockService $stock) {}

    /**
     * The stock dashboard: how many products, how much is on the shelf, what is low or out, and the latest
     * purchases and distributions.
     */
    public function overview(): array
    {
        $active = Product::where('status', 'active');

        return [
            'totalProducts' => (clone $active)->count(),
            'totalQuantity' => round((float) (clone $active)->sum('quantity'), 3),
            'lowStock' => (clone $active)->stockStatus('low_stock')->count(),
            'outOfStock' => (clone $active)->stockStatus('out_of_stock')->count(),
            'lowStockThreshold' => $this->stock->lowStockThreshold(),
            'lowProducts' => (clone $active)->where(fn ($q) => $q->stockStatus('low_stock')->orWhere('quantity', '<=', 0))
                ->orderBy('quantity')->limit(10)->get()
                ->map(fn (Product $p) => ['id' => $p->id, 'name' => $p->name, 'quantity' => $p->quantity, 'unit' => $p->amount_unit, 'stockStatus' => $p->stockStatus()])->values(),
            'recentPurchases' => StockMovement::with(['product.category', 'user', 'employee', 'booking', 'customer'])->where('type', 'purchase')
                ->latest('id')->limit(6)->get()->map(fn ($m) => self::movement($m))->values(),
            'recentDistributions' => StockMovement::with(['product.category', 'user', 'employee', 'booking', 'customer'])->where('type', 'distribution')
                ->latest('id')->limit(6)->get()->map(fn ($m) => self::movement($m))->values(),
        ];
    }

    /** Units and value that left the shelf through usage, damage or expiry in [from, to). */
    public function consumptionBetween(CarbonImmutable $from, CarbonImmutable $to): array
    {
        $rows = StockMovement::whereIn('type', self::CONSUMPTION_TYPES)
            ->where('created_at', '>=', $from->utc())->where('created_at', '<', $to->utc())
            ->get(['quantity_change', 'unit_cost']);
        // Reversed consumption puts stock back: count reversals of consumption movements against it.
        $reversed = StockMovement::where('type', 'reversal')->where('source_type', 'stock_movement')
            ->where('created_at', '>=', $from->utc())->where('created_at', '<', $to->utc())
            ->whereIn('source_id', StockMovement::whereIn('type', self::CONSUMPTION_TYPES)->select('id'))
            ->get(['quantity_change', 'unit_cost']);

        // Products employees handed back were not used up.
        $back = StockMovement::where('type', 'employee_return')
            ->where('created_at', '>=', $from->utc())->where('created_at', '<', $to->utc())
            ->get(['quantity_change', 'unit_cost']);

        $value = $rows->sum(fn ($m) => -$m->quantity_change * (float) $m->unit_cost)
            - $reversed->sum(fn ($m) => $m->quantity_change * (float) $m->unit_cost)
            - $back->sum(fn ($m) => $m->quantity_change * (float) $m->unit_cost);

        return ['value' => round(max(0, $value), 2), 'count' => $rows->count() - $reversed->count()];
    }

    /**
     * @param  array{productId?: int, categoryId?: int, employeeId?: int, customerId?: int, from?: string, to?: string}  $f
     * @return array{type: string, title: string, columns: array, rows: array, totals: array}
     */
    public function report(string $type, array $f): array
    {
        if (! in_array($type, self::TYPES, true)) {
            throw new ApiException('INVALID_REPORT', 'Unknown report.', 400, 'validation.invalid_input');
        }

        return ['type' => $type, 'title' => self::TITLES[$type], 'filters' => $f] + match ($type) {
            'inventory', 'low_stock', 'out_of_stock' => $this->inventory($f, $type),
            'distributions' => $this->distributions($f),
            'employee_stock' => $this->employeeStock($f),
            'returns' => $this->returns($f),
            'by_category' => $this->byCategory($f),
            'damaged_wasted' => $this->movementReport($f, self::LOSS_TYPES),
            'adjustments' => $this->movementReport($f, self::ADJUSTMENT_TYPES),
            'valuation' => $this->valuation($f),
            'expiring' => $this->expiring($f),
            'purchases' => $this->purchases($f),
            'usage' => $this->usage($f),
            'employee_usage' => $this->employeeUsage($f),
            'customer_usage' => $this->customerUsage($f),
        };
    }

    private function productQuery(array $f)
    {
        return Product::with(['category'])
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->whereKey($id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->where('category_id', $id))
            ->orderBy('name');
    }

    private function inventory(array $f, string $type): array
    {
        $rows = $this->productQuery($f)
            ->when($type !== 'inventory', fn ($q) => $q->where('status', 'active')->stockStatus($type))
            ->get()
            ->map(fn (Product $p) => [
                'name' => $p->name, 'category' => $p->category?->name, 'unit' => $p->amount_unit,
                'quantity' => $p->quantity, 'alertLevel' => $p->alertThreshold(), 'stockStatus' => $p->stockStatus(),
                'unitCost' => $p->purchase_price, 'value' => round($p->quantity * $p->purchase_price, 2),
                'expiryDate' => $p->expiry_date?->toDateString(), 'status' => $p->status,
            ])->values();

        return [
            'columns' => $this->cols(['name' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'alertLevel' => 'Low at:n',
                'stockStatus' => 'Stock status', 'unitCost' => 'Unit cost:m', 'value' => 'Value:m', 'expiryDate' => 'Expiry', 'status' => 'Status']),
            'rows' => $rows,
            'totals' => ['products' => $rows->count(), 'value' => round($rows->sum('value'), 2)],
        ];
    }

    private function valuation(array $f): array
    {
        $products = $this->productQuery($f)->where('status', 'active')->get();
        $rows = $products->groupBy(fn ($p) => $p->category?->name ?? '—')->map(fn ($g, $cat) => [
            'category' => $cat,
            'products' => $g->count(),
            'quantity' => round($g->sum('quantity'), 3),
            'value' => round($g->sum(fn ($p) => $p->quantity * $p->purchase_price), 2),
        ])->sortByDesc('value')->values();

        return [
            'columns' => $this->cols(['category' => 'Category', 'products' => 'Products:n', 'quantity' => 'Units on hand:n', 'value' => 'Value at cost:m']),
            'rows' => $rows,
            'totals' => ['products' => $products->count(), 'value' => round($rows->sum('value'), 2)],
        ];
    }

    private function expiring(array $f): array
    {
        $days = $this->stock->expiryAlertDays();
        $today = CarbonImmutable::parse(StudioClock::today());
        $limit = $today->addDays($days)->toDateString();
        $rows = $this->productQuery($f)->where('status', 'active')->where('quantity', '>', 0)->whereNotNull('expiry_date')->where('expiry_date', '<=', $limit)
            ->get()->sortBy(fn ($p) => $p->expiry_date->toDateString())
            ->map(function (Product $p) use ($today) {
                $batches = StockPurchaseItem::where('product_id', $p->id)->whereNotNull('expiry_date')->where('expiry_date', '<=', $p->expiry_date->toDateString())
                    ->pluck('batch_number')->filter()->unique()->implode(', ');
                $daysLeft = (int) $today->diffInDays(CarbonImmutable::parse($p->expiry_date->toDateString()), false);

                return [
                    'name' => $p->name, 'category' => $p->category?->name, 'quantity' => $p->quantity, 'unit' => $p->amount_unit,
                    'expiryDate' => $p->expiry_date->toDateString(), 'daysLeft' => $daysLeft, 'state' => $daysLeft < 0 ? 'Expired' : 'Expiring',
                    'batches' => $batches ?: null, 'value' => round($p->quantity * $p->purchase_price, 2),
                ];
            })->values();

        return [
            'columns' => $this->cols(['name' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'expiryDate' => 'Expiry',
                'daysLeft' => 'Days left:n', 'state' => 'State', 'batches' => 'Batches', 'value' => 'Value:m']),
            'rows' => $rows,
            'totals' => ['products' => $rows->count(), 'value' => round($rows->sum('value'), 2), 'withinDays' => $days],
        ];
    }

    private function purchases(array $f): array
    {
        $rows = StockPurchaseItem::with(['purchase.creator', 'product.category', 'product'])
            ->whereHas('purchase', fn ($q) => $q
                ->when($f['from'] ?? null, fn ($q, $d) => $q->where('purchase_date', '>=', $d))
                ->when($f['to'] ?? null, fn ($q, $d) => $q->where('purchase_date', '<=', $d)))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->get()
            ->sortByDesc(fn ($i) => [$i->purchase->purchase_date->toDateString(), $i->id])
            ->map(fn (StockPurchaseItem $i) => [
                'date' => $i->purchase->purchase_date->toDateString(), 'reference' => $i->purchase->reference,
                'product' => $i->product->name, 'category' => $i->product->category?->name, 'quantity' => $i->quantity, 'unit' => $i->product->amount_unit,
                'unitCost' => $i->unit_cost, 'total' => $i->line_total, 'batch' => $i->batch_number, 'expiryDate' => $i->expiry_date?->toDateString(),
                'recordedBy' => $i->purchase->creator?->name,
            ])->values();

        return [
            'columns' => $this->cols(['date' => 'Date', 'reference' => 'Invoice', 'product' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n',
                'unit' => 'Unit', 'unitCost' => 'Unit cost:m', 'total' => 'Total:m', 'batch' => 'Batch', 'expiryDate' => 'Expiry', 'recordedBy' => 'Recorded by']),
            'rows' => $rows,
            'totals' => ['lines' => $rows->count(), 'total' => round($rows->sum('total'), 2)],
        ];
    }

    private function usageQuery(array $f)
    {
        return StockUsage::with(['product.category', 'employee', 'booking', 'customer', 'reason', 'reporter', 'approver'])
            ->where('status', 'approved')
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('usage_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('usage_date', '<=', $d))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['customerId'] ?? null, fn ($q, $id) => $q->where('customer_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->orderByDesc('usage_date')->orderByDesc('id');
    }

    private function usage(array $f): array
    {
        $rows = $this->usageQuery($f)->get()->map(fn (StockUsage $u) => [
            'date' => $u->usage_date->toDateString(), 'product' => $u->product->name, 'category' => $u->product->category?->name, 'quantity' => $u->quantity,
            'unit' => $u->product->amount_unit, 'reason' => $u->reason?->name, 'employee' => $u->employee_name ?? $u->employee?->full_name,
            'customer' => $u->customer_name ?? $u->customer?->full_name,
            'booking' => $u->booking?->booking_code, 'value' => round($u->quantity * (float) $u->unit_cost, 2), 'recordedBy' => $u->reporter?->name, 'approvedBy' => $u->approver?->name,
        ])->values();

        return [
            'columns' => $this->cols(['date' => 'Date', 'product' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'reason' => 'Reason',
                'employee' => 'Employee', 'customer' => 'Bride / customer', 'booking' => 'Booking', 'value' => 'Value at cost:m', 'recordedBy' => 'Reported by', 'approvedBy' => 'Approved by']),
            'rows' => $rows,
            'totals' => ['lines' => $rows->count(), 'value' => round($rows->sum('value'), 2)],
        ];
    }

    private function employeeUsage(array $f): array
    {
        $usages = $this->usageQuery($f)->whereNotNull('employee_id')->get();
        $pending = StockUsage::where('status', 'pending')->whereNotNull('employee_id')
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->selectRaw('employee_id, COUNT(*) AS n')->groupBy('employee_id')->pluck('n', 'employee_id');
        $rows = $usages->groupBy('employee_id')->map(function (Collection $g) use ($pending) {
            $e = $g->first()->employee;
            $name = $g->first()->employee_name ?? $e?->full_name;
            $byProduct = $g->groupBy('product_id')->map(fn ($p) => $this->stock->fmt($p->sum('quantity')).' '.($p->first()->product->amount_unit ?? '').' '.$p->first()->product->name)->implode('; ');

            return [
                'employee' => $name, 'role' => $e?->roleLabel(), 'reports' => $g->count(), 'products' => $byProduct,
                'customers' => $g->pluck('customer_id')->filter()->unique()->count(),
                'value' => round($g->sum(fn ($u) => $u->quantity * (float) $u->unit_cost), 2), 'pending' => (int) ($pending[$g->first()->employee_id] ?? 0),
                'lastUsed' => $g->max(fn ($u) => $u->usage_date->toDateString()),
            ];
        })->sortByDesc('value')->values();

        return [
            'columns' => $this->cols(['employee' => 'Employee', 'role' => 'Job', 'reports' => 'Approved lines:n', 'customers' => 'Brides / customers:n', 'products' => 'Products used', 'value' => 'Value at cost:m',
                'pending' => 'Waiting approval:n', 'lastUsed' => 'Last used']),
            'rows' => $rows,
            'totals' => ['employees' => $rows->count(), 'value' => round($rows->sum('value'), 2)],
        ];
    }

    /** Every distribution to an employee: who received what, for which customer, and who gave it. */
    private function distributions(array $f): array
    {
        $rows = StockUsage::with(['product.category', 'booking', 'reporter'])
            ->where('kind', 'distribution')->where('status', 'approved')
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('usage_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('usage_date', '<=', $d))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->orderByDesc('usage_date')->orderByDesc('id')->get()
            ->map(fn (StockUsage $u) => [
                'date' => $u->usage_date->toDateString(), 'employee' => $u->employee_name, 'product' => $u->product->name, 'quantity' => $u->quantity,
                'unit' => $u->product->amount_unit, 'customer' => $u->customer_name, 'booking' => $u->booking?->booking_code, 'givenBy' => $u->reporter?->name, 'notes' => $u->notes,
            ])->values();

        return [
            'columns' => $this->cols(['date' => 'Date', 'employee' => 'Employee', 'product' => 'Product', 'quantity' => 'Qty:n', 'unit' => 'Unit',
                'customer' => 'Customer / bride', 'booking' => 'Booking', 'givenBy' => 'Given by', 'notes' => 'Notes']),
            'rows' => $rows,
            'totals' => ['lines' => $rows->count()],
        ];
    }

    /** What each employee holds now: received − returned, per product. */
    private function employeeStock(array $f): array
    {
        $rows = $this->stock->holdings(isset($f['employeeId']) ? (int) $f['employeeId'] : null)
            ->when($f['productId'] ?? null, fn ($c, $id) => $c->where('productId', (int) $id))
            ->map(fn ($h) => ['employee' => $h['employeeName'], 'product' => $h['productName'], 'unit' => $h['unit'],
                'received' => $h['received'], 'returned' => $h['returned'], 'held' => $h['held'], 'lastGiven' => $h['lastGiven']])->values();

        return [
            'columns' => $this->cols(['employee' => 'Employee', 'product' => 'Product', 'unit' => 'Unit', 'received' => 'Received:n', 'returned' => 'Returned:n',
                'held' => 'Holds now:n', 'lastGiven' => 'Last given']),
            'rows' => $rows,
            'totals' => ['lines' => $rows->count()],
        ];
    }

    /** Every return from an employee back to the store. */
    private function returns(array $f): array
    {
        $rows = StockReturn::with(['recorder'])
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('return_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('return_date', '<=', $d))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->orderByDesc('return_date')->orderByDesc('id')->get()
            ->map(fn (StockReturn $r) => [
                'date' => $r->return_date->toDateString(), 'employee' => $r->employee_name, 'product' => $r->product->name, 'quantity' => $r->quantity,
                'unit' => $r->product->amount_unit, 'reason' => $r->reason, 'recordedBy' => $r->recorder?->name,
            ])->values();

        return [
            'columns' => $this->cols(['date' => 'Date', 'employee' => 'Employee', 'product' => 'Product', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'reason' => 'Reason', 'recordedBy' => 'Recorded by']),
            'rows' => $rows,
            'totals' => ['lines' => $rows->count()],
        ];
    }

    /** What each bride/customer received: products, quantities, who did the work, and the value at cost. */
    private function customerUsage(array $f): array
    {
        $rows = $this->usageQuery($f)->whereNotNull('customer_id')->get()->groupBy('customer_id')->map(function (Collection $g) {
            $first = $g->first();

            return [
                'customer' => $first->customer?->full_name ?? $first->customer_name,
                'phone' => $first->customer?->phone,
                'lines' => $g->count(),
                'products' => $g->groupBy('product_id')->map(fn ($p) => $this->stock->fmt($p->sum('quantity')).' '.($p->first()->product->amount_unit ?? '').' '.$p->first()->product->name)->implode('; '),
                'employees' => $g->map(fn ($u) => $u->employee_name)->filter()->unique()->implode(', '),
                'bookings' => $g->map(fn ($u) => $u->booking?->booking_code)->filter()->unique()->implode(', '),
                'value' => round($g->sum(fn ($u) => $u->quantity * (float) $u->unit_cost), 2),
                'lastUsed' => $g->max(fn ($u) => $u->usage_date->toDateString()),
            ];
        })->sortByDesc('lastUsed')->values();

        return [
            'columns' => $this->cols(['customer' => 'Bride / customer', 'phone' => 'Phone', 'lines' => 'Lines:n', 'products' => 'Products used', 'employees' => 'Employees',
                'bookings' => 'Bookings', 'value' => 'Value at cost:m', 'lastUsed' => 'Last used']),
            'rows' => $rows,
            'totals' => ['customers' => $rows->count(), 'value' => round($rows->sum('value'), 2)],
        ];
    }

    /** Every active product, grouped by category (category order, then name), with the category's totals. */
    private function byCategory(array $f): array
    {
        $products = $this->productQuery($f)->where('status', 'active')->get()
            ->sortBy(fn ($p) => [mb_strtolower($p->category?->name ?? ''), mb_strtolower($p->name)])->values();
        $rows = collect();
        foreach ($products->groupBy(fn ($p) => $p->category?->name ?? '—') as $category => $group) {
            foreach ($group as $p) {
                $rows->push(['category' => $category, 'name' => $p->name, 'quantity' => $p->quantity, 'unit' => $p->amount_unit,
                    'stockStatus' => $p->stockStatus(), 'unitCost' => $p->purchase_price, 'value' => round($p->quantity * $p->purchase_price, 2)]);
            }
            $rows->push(['category' => "{$category} — total", 'name' => $group->count().' product'.($group->count() === 1 ? '' : 's'), 'quantity' => null, 'unit' => null,
                'stockStatus' => null, 'unitCost' => null, 'value' => round($group->sum(fn ($p) => $p->quantity * $p->purchase_price), 2)]);
        }

        return [
            'columns' => $this->cols(['category' => 'Category', 'name' => 'Product', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'stockStatus' => 'Stock status', 'unitCost' => 'Unit cost:m', 'value' => 'Value:m']),
            'rows' => $rows->values(),
            'totals' => ['products' => $products->count(), 'value' => round($products->sum(fn ($p) => $p->quantity * $p->purchase_price), 2)],
        ];
    }

    /** Stock movements of the given types (losses, or all hand-made corrections), with who and why. */
    private function movementReport(array $f, array $types): array
    {
        $rows = StockMovement::with(['product.category', 'user', 'employee'])
            ->whereIn('type', $types)
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('movement_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('movement_date', '<=', $d))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->orderByDesc('movement_date')->orderByDesc('id')->get()
            ->map(fn (StockMovement $m) => [
                'date' => $m->movement_date?->toDateString(), 'product' => $m->product?->name, 'category' => $m->product?->category?->name,
                'type' => ucfirst($m->type), 'change' => $m->quantity_change, 'unit' => $m->product?->amount_unit,
                'before' => $m->quantity_before, 'after' => $m->quantity_after,
                'value' => round(abs($m->quantity_change) * (float) $m->unit_cost, 2) * ($m->quantity_change < 0 ? -1 : 1),
                'employee' => $m->employee_name ?? $m->employee?->full_name, 'recordedBy' => $m->user?->name, 'description' => $m->description,
            ])->values();

        return [
            'columns' => $this->cols(['date' => 'Date', 'product' => 'Product', 'category' => 'Category', 'type' => 'Type', 'change' => 'Change:n', 'unit' => 'Unit',
                'before' => 'Before:n', 'after' => 'After:n', 'value' => 'Value at cost:m', 'employee' => 'Employee responsible', 'recordedBy' => 'Recorded by', 'description' => 'Reason']),
            'rows' => $rows,
            'totals' => ['lines' => $rows->count(), 'value' => round($rows->sum('value'), 2)],
        ];
    }

    /** "Qty:n" → numeric column, "Total:m" → money column. */
    private function cols(array $defs): array
    {
        return collect($defs)->map(function ($label, $key) {
            [$text, $kind] = array_pad(explode(':', $label, 2), 2, 'text');

            return ['key' => $key, 'label' => $text, 'kind' => ['n' => 'number', 'm' => 'money'][$kind] ?? 'text'];
        })->values()->all();
    }

    public static function movement(StockMovement $m): array
    {
        return [
            'id' => $m->id,
            'type' => $m->type,
            'product' => ['id' => $m->product_id, 'name' => $m->product?->name, 'unit' => $m->product?->amount_unit],
            'category' => $m->product?->category?->name,
            'movementDate' => $m->movement_date?->toDateString(),
            'booking' => $m->booking ? ['id' => $m->booking->id, 'code' => $m->booking->booking_code, 'customerName' => $m->booking->customer_name] : null,
            'quantityBefore' => $m->quantity_before,
            'quantityChange' => $m->quantity_change,
            'quantityAfter' => $m->quantity_after,
            'unitCost' => $m->unit_cost,
            'description' => $m->description,
            'user' => $m->user?->name,
            'employee' => $m->employee_name ?? $m->employee?->full_name,
            'customer' => $m->customer_id ? ['id' => $m->customer_id, 'name' => $m->customer_name ?? $m->customer?->full_name] : null,
            'sourceType' => $m->source_type,
            'sourceId' => $m->source_id,
            'createdAt' => $m->created_at?->toIso8601ZuluString(),
        ];
    }
}
