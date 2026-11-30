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
use App\Models\Supplier;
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
    public const TYPES = ['inventory', 'low_stock', 'out_of_stock', 'purchases', 'usage', 'employee_usage', 'supplier_purchases', 'expiring', 'valuation'];

    public const TITLES = [
        'inventory' => 'Current inventory',
        'low_stock' => 'Low stock',
        'out_of_stock' => 'Out of stock',
        'purchases' => 'Purchases',
        'usage' => 'Usage / consumption',
        'employee_usage' => 'Employee usage',
        'supplier_purchases' => 'Supplier purchases',
        'expiring' => 'Expiring products',
        'valuation' => 'Inventory valuation',
    ];

    /** Movement types that take stock off the shelf for good (consumption). */
    public const CONSUMPTION_TYPES = ['usage', 'damaged', 'expired'];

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
            'totalProducts' => (clone $active)->count(),
            'inactiveProducts' => Product::where('status', 'inactive')->count(),
            'totalQuantity' => round((float) (clone $active)->sum('quantity'), 3),
            'inventoryValue' => round((float) (clone $active)->selectRaw('SUM(quantity * purchase_price) AS v')->value('v'), 2),
            'lowStock' => (clone $active)->stockStatus('low_stock')->count(),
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
                    'product' => ['id' => $a->product_id, 'name' => $a->product?->name, 'sku' => $a->product?->sku],
                ])->values(),
            'recentMovements' => StockMovement::with(['product.unit', 'user', 'employee'])->latest('id')->limit(10)->get()->map(fn ($m) => self::movement($m))->values(),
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
     * @param  array{productId?: int, categoryId?: int, employeeId?: int, supplierId?: int, from?: string, to?: string}  $f
     * @return array{type: string, title: string, columns: array, rows: array, totals: array}
     */
    public function report(string $type, array $f): array
    {
        if (! in_array($type, self::TYPES, true)) {
            throw new ApiException('INVALID_REPORT', 'Unknown report.', 400, 'validation.invalid_input');
        }

        return ['type' => $type, 'title' => self::TITLES[$type], 'filters' => $f] + match ($type) {
            'inventory', 'low_stock', 'out_of_stock' => $this->inventory($f, $type),
            'valuation' => $this->valuation($f),
            'expiring' => $this->expiring($f),
            'purchases' => $this->purchases($f),
            'usage' => $this->usage($f),
            'employee_usage' => $this->employeeUsage($f),
            'supplier_purchases' => $this->supplierPurchases($f),
        };
    }

    private function productQuery(array $f)
    {
        return Product::with(['category', 'unit', 'supplier'])
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->whereKey($id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->where('category_id', $id))
            ->when($f['supplierId'] ?? null, fn ($q, $id) => $q->where('supplier_id', $id))
            ->orderBy('name');
    }

    private function inventory(array $f, string $type): array
    {
        $rows = $this->productQuery($f)
            ->when($type !== 'inventory', fn ($q) => $q->where('status', 'active')->stockStatus($type))
            ->get()
            ->map(fn (Product $p) => [
                'sku' => $p->sku, 'name' => $p->name, 'category' => $p->category?->name, 'unit' => $p->unit?->name,
                'quantity' => $p->quantity, 'minStock' => $p->min_stock, 'stockStatus' => $p->stockStatus(),
                'unitCost' => $p->purchase_price, 'value' => round($p->quantity * $p->purchase_price, 2),
                'supplier' => $p->supplier?->name, 'expiryDate' => $p->expiry_date?->toDateString(), 'status' => $p->status,
            ])->values();

        return [
            'columns' => $this->cols(['sku' => 'Code', 'name' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'minStock' => 'Minimum:n',
                'stockStatus' => 'Stock status', 'unitCost' => 'Unit cost:m', 'value' => 'Value:m', 'supplier' => 'Supplier', 'expiryDate' => 'Expiry', 'status' => 'Status']),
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
            'sellingValue' => round($g->sum(fn ($p) => $p->selling_price !== null ? $p->quantity * $p->selling_price : 0), 2),
        ])->sortByDesc('value')->values();

        return [
            'columns' => $this->cols(['category' => 'Category', 'products' => 'Products:n', 'quantity' => 'Units on hand:n', 'value' => 'Value at cost:m', 'sellingValue' => 'Value at selling price:m']),
            'rows' => $rows,
            'totals' => ['products' => $products->count(), 'value' => round($rows->sum('value'), 2), 'sellingValue' => round($rows->sum('sellingValue'), 2)],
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
                    'sku' => $p->sku, 'name' => $p->name, 'category' => $p->category?->name, 'quantity' => $p->quantity, 'unit' => $p->unit?->name,
                    'expiryDate' => $p->expiry_date->toDateString(), 'daysLeft' => $daysLeft, 'state' => $daysLeft < 0 ? 'Expired' : 'Expiring',
                    'batches' => $batches ?: null, 'value' => round($p->quantity * $p->purchase_price, 2),
                ];
            })->values();

        return [
            'columns' => $this->cols(['sku' => 'Code', 'name' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'expiryDate' => 'Expiry',
                'daysLeft' => 'Days left:n', 'state' => 'State', 'batches' => 'Batches', 'value' => 'Value:m']),
            'rows' => $rows,
            'totals' => ['products' => $rows->count(), 'value' => round($rows->sum('value'), 2), 'withinDays' => $days],
        ];
    }

    private function purchases(array $f): array
    {
        $rows = StockPurchaseItem::with(['purchase.supplier', 'purchase.creator', 'product.category', 'product.unit'])
            ->whereHas('purchase', fn ($q) => $q
                ->when($f['from'] ?? null, fn ($q, $d) => $q->where('purchase_date', '>=', $d))
                ->when($f['to'] ?? null, fn ($q, $d) => $q->where('purchase_date', '<=', $d))
                ->when($f['supplierId'] ?? null, fn ($q, $id) => $q->where('supplier_id', $id)))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->get()
            ->sortByDesc(fn ($i) => [$i->purchase->purchase_date->toDateString(), $i->id])
            ->map(fn (StockPurchaseItem $i) => [
                'date' => $i->purchase->purchase_date->toDateString(), 'reference' => $i->purchase->reference, 'supplier' => $i->purchase->supplier?->name,
                'product' => $i->product->name, 'category' => $i->product->category?->name, 'quantity' => $i->quantity, 'unit' => $i->product->unit?->name,
                'unitCost' => $i->unit_cost, 'total' => $i->line_total, 'batch' => $i->batch_number, 'expiryDate' => $i->expiry_date?->toDateString(),
                'recordedBy' => $i->purchase->creator?->name,
            ])->values();

        return [
            'columns' => $this->cols(['date' => 'Date', 'reference' => 'Invoice', 'supplier' => 'Supplier', 'product' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n',
                'unit' => 'Unit', 'unitCost' => 'Unit cost:m', 'total' => 'Total:m', 'batch' => 'Batch', 'expiryDate' => 'Expiry', 'recordedBy' => 'Recorded by']),
            'rows' => $rows,
            'totals' => ['lines' => $rows->count(), 'total' => round($rows->sum('total'), 2)],
        ];
    }

    private function usageQuery(array $f)
    {
        return StockUsage::with(['product.category', 'product.unit', 'employee', 'booking', 'reporter', 'approver'])
            ->where('status', 'approved')
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('usage_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('usage_date', '<=', $d))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->orderByDesc('usage_date')->orderByDesc('id');
    }

    private function usage(array $f): array
    {
        $rows = $this->usageQuery($f)->get()->map(fn (StockUsage $u) => [
            'date' => $u->usage_date->toDateString(), 'product' => $u->product->name, 'category' => $u->product->category?->name, 'quantity' => $u->quantity,
            'unit' => $u->product->unit?->name, 'reason' => StockUsage::REASON_LABELS[$u->reason], 'employee' => $u->employee?->full_name,
            'booking' => $u->booking?->booking_code, 'value' => round($u->quantity * (float) $u->unit_cost, 2), 'recordedBy' => $u->reporter?->name, 'approvedBy' => $u->approver?->name,
        ])->values();

        return [
            'columns' => $this->cols(['date' => 'Date', 'product' => 'Product', 'category' => 'Category', 'quantity' => 'Qty:n', 'unit' => 'Unit', 'reason' => 'Reason',
                'employee' => 'Employee', 'booking' => 'Booking', 'value' => 'Value at cost:m', 'recordedBy' => 'Reported by', 'approvedBy' => 'Approved by']),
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
            $byProduct = $g->groupBy('product_id')->map(fn ($p) => $this->stock->fmt($p->sum('quantity')).' '.($p->first()->product->unit?->abbreviation ?? '').' '.$p->first()->product->name)->implode('; ');

            return [
                'employee' => $e?->full_name, 'role' => $e?->roleLabel(), 'reports' => $g->count(), 'products' => $byProduct,
                'value' => round($g->sum(fn ($u) => $u->quantity * (float) $u->unit_cost), 2), 'pending' => (int) ($pending[$g->first()->employee_id] ?? 0),
                'lastUsed' => $g->max(fn ($u) => $u->usage_date->toDateString()),
            ];
        })->sortByDesc('value')->values();

        return [
            'columns' => $this->cols(['employee' => 'Employee', 'role' => 'Job', 'reports' => 'Approved lines:n', 'products' => 'Products used', 'value' => 'Value at cost:m',
                'pending' => 'Waiting approval:n', 'lastUsed' => 'Last used']),
            'rows' => $rows,
            'totals' => ['employees' => $rows->count(), 'value' => round($rows->sum('value'), 2)],
        ];
    }

    private function supplierPurchases(array $f): array
    {
        $rows = Supplier::query()
            ->when($f['supplierId'] ?? null, fn ($q, $id) => $q->whereKey($id))
            ->orderBy('name')->get()
            ->map(function (Supplier $s) use ($f) {
                $p = $s->purchases()
                    ->when($f['from'] ?? null, fn ($q, $d) => $q->where('purchase_date', '>=', $d))
                    ->when($f['to'] ?? null, fn ($q, $d) => $q->where('purchase_date', '<=', $d));

                return [
                    'supplier' => $s->name, 'phone' => $s->phone, 'purchases' => (clone $p)->count(),
                    'total' => round((float) (clone $p)->sum('total_cost'), 2), 'lastPurchase' => (clone $p)->max('purchase_date'),
                    'status' => $s->is_active ? 'Active' : 'Inactive',
                ];
            })
            ->filter(fn ($r) => $r['purchases'] > 0 || ! empty($f['supplierId']))
            ->sortByDesc('total')->values();

        return [
            'columns' => $this->cols(['supplier' => 'Supplier', 'phone' => 'Phone', 'purchases' => 'Purchases:n', 'total' => 'Total:m', 'lastPurchase' => 'Last purchase', 'status' => 'Status']),
            'rows' => $rows,
            'totals' => ['suppliers' => $rows->count(), 'total' => round($rows->sum('total'), 2)],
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
            'product' => ['id' => $m->product_id, 'name' => $m->product?->name, 'sku' => $m->product?->sku, 'unit' => $m->product?->unit?->name],
            'quantityBefore' => $m->quantity_before,
            'quantityChange' => $m->quantity_change,
            'quantityAfter' => $m->quantity_after,
            'unitCost' => $m->unit_cost,
            'description' => $m->description,
            'user' => $m->user?->name,
            'employee' => $m->employee?->full_name,
            'sourceType' => $m->source_type,
            'sourceId' => $m->source_id,
            'createdAt' => $m->created_at?->toIso8601ZuluString(),
        ];
    }
}
