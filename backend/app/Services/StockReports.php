<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\Product;
use App\Models\StockAlert;
use App\Models\StockMovement;
use App\Models\StockPurchase;
use App\Models\StockPurchaseItem;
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
    public const TYPES = ['inventory', 'by_category', 'low_stock', 'out_of_stock', 'purchases', 'usage', 'damaged_wasted', 'adjustments', 'employee_usage', 'customer_usage', 'expiring', 'valuation'];

    public const TITLES = [
        'inventory' => 'Current inventory',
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
    public const CONSUMPTION_TYPES = ['usage', 'damaged', 'wasted', 'lost', 'expired'];

    /** Losses: stock that left without being used for work. */
    public const LOSS_TYPES = ['damaged', 'wasted', 'lost', 'expired'];

    /** Corrections recorded by hand (not purchases or usage). */
    public const ADJUSTMENT_TYPES = ['adjustment', 'damaged', 'wasted', 'lost', 'expired', 'return', 'reversal'];

    public function __construct(private readonly StockService $stock) {}

    public function overview(): array
    {
        $monthStart = StudioClock::now()->startOfMonth();
        $active = Product::where('status', 'active');
        $consumption = $this->consumptionBetween($monthStart, StudioClock::now()->addSecond());
        $days = $this->stock->expiryAlertDays();
        $limit = CarbonImmutable::parse(StudioClock::today())->addDays($days)->toDateString();

        return [
            'month' => $monthStart->format('Y-m'),
            'expiryAlertDays' => $days,
            'lowStockThreshold' => $this->stock->lowStockThreshold(),
            'lowStock' => (clone $active)->stockStatus('low_stock')->count(),
            'totalProducts' => (clone $active)->count(),
            'inactiveProducts' => Product::where('status', 'inactive')->count(),
            'totalQuantity' => round((float) (clone $active)->sum('quantity'), 3),
            'inventoryValue' => round((float) (clone $active)->selectRaw('SUM(quantity * purchase_price) AS v')->value('v'), 2),
            'outOfStock' => (clone $active)->stockStatus('out_of_stock')->count(),
            'expiring' => (clone $active)->where('quantity', '>', 0)->whereNotNull('expiry_date')->where('expiry_date', '<=', $limit)->count(),
            'purchasesThisMonth' => [
                'total' => round((float) StockPurchase::where('purchase_date', '>=', $monthStart->toDateString())->sum('total_cost'), 2),
                'count' => StockPurchase::where('purchase_date', '>=', $monthStart->toDateString())->count(),
            ],
            'consumptionThisMonth' => $consumption,
            'pendingUsageReports' => StockUsage::where('status', 'pending')->count(),
            'alerts' => StockAlert::with('product.unit')->whereNull('resolved_at')->latest()->limit(20)->get()
                ->map(fn (StockAlert $a) => [
                    'id' => $a->id, 'type' => $a->type, 'message' => $a->message, 'createdAt' => $a->created_at?->toIso8601ZuluString(),
                    'product' => ['id' => $a->product_id, 'name' => $a->product?->name],
                ])->values(),
            'recentMovements' => StockMovement::with(['product.unit', 'product.category', 'user', 'employee', 'booking'])->latest('id')->limit(10)->get()->map(fn ($m) => self::movement($m))->values(),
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

        $value = $rows->sum(fn ($m) => -$m->quantity_change * (float) $m->unit_cost) - $reversed->sum(fn ($m) => $m->quantity_change * (float) $m->unit_cost);

        return ['value' => round($value, 2), 'count' => $rows->count() - $reversed->count()];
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
        return Product::with(['category', 'unit'])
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
                'name' => $p->name, 'category' => $p->category?->name, 'unit' => $p->unit?->name,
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
                    'name' => $p->name, 'category' => $p->category?->name, 'quantity' => $p->quantity, 'unit' => $p->unit?->name,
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
        $rows = StockPurchaseItem::with(['purchase.creator', 'product.category', 'product.unit'])
            ->whereHas('purchase', fn ($q) => $q
                ->when($f['from'] ?? null, fn ($q, $d) => $q->where('purchase_date', '>=', $d))
                ->when($f['to'] ?? null, fn ($q, $d) => $q->where('purchase_date', '<=', $d)))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->get()
            ->sortByDesc(fn ($i) => [$i->purchase->purchase_date->toDateString(), $i->id])
            ->map(fn (StockPurchaseItem $i) => [
                'date' => $i->purchase->purchase_date->toDateString(), 'reference' => $i->purchase->reference,
                'product' => $i->product->name, 'category' => $i->product->category?->name, 'quantity' => $i->quantity, 'unit' => $i->product->unit?->name,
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
        return StockUsage::with(['product.category', 'product.unit', 'employee', 'booking', 'customer', 'reason', 'reporter', 'approver'])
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
            'unit' => $u->product->unit?->name, 'reason' => $u->reason?->name, 'employee' => $u->employee_name ?? $u->employee?->full_name,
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
            $byProduct = $g->groupBy('product_id')->map(fn ($p) => $this->stock->fmt($p->sum('quantity')).' '.($p->first()->product->unit?->abbreviation ?? '').' '.$p->first()->product->name)->implode('; ');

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

    /** What each bride/customer received: products, quantities, who did the work, and the value at cost. */
    private function customerUsage(array $f): array
    {
        $rows = $this->usageQuery($f)->whereNotNull('customer_id')->get()->groupBy('customer_id')->map(function (Collection $g) {
            $first = $g->first();

            return [
                'customer' => $first->customer?->full_name ?? $first->customer_name,
                'phone' => $first->customer?->phone,
                'lines' => $g->count(),
                'products' => $g->groupBy('product_id')->map(fn ($p) => $this->stock->fmt($p->sum('quantity')).' '.($p->first()->product->unit?->abbreviation ?? '').' '.$p->first()->product->name)->implode('; '),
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
                $rows->push(['category' => $category, 'name' => $p->name, 'quantity' => $p->quantity, 'unit' => $p->unit?->name,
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
        $rows = StockMovement::with(['product.category', 'product.unit', 'user', 'employee'])
            ->whereIn('type', $types)
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('movement_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('movement_date', '<=', $d))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->orderByDesc('movement_date')->orderByDesc('id')->get()
            ->map(fn (StockMovement $m) => [
                'date' => $m->movement_date?->toDateString(), 'product' => $m->product?->name, 'category' => $m->product?->category?->name,
                'type' => ucfirst($m->type), 'change' => $m->quantity_change, 'unit' => $m->product?->unit?->name,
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
            'product' => ['id' => $m->product_id, 'name' => $m->product?->name, 'unit' => $m->product?->unit?->name],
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
