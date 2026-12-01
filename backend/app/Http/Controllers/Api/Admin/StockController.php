<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\StockMovement;
use App\Models\StockPurchaseItem;
use App\Models\StockUnit;
use App\Models\Booking;
use App\Models\Customer;
use App\Models\StockUsage;
use App\Models\StockUsageReason;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Services\StockReports;
use App\Services\StockService;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Stock Management (owner and stock managers): overview, products, categories, units, adjustments, history, reports. */
class StockController extends Controller
{
    public function __construct(private readonly StockService $stock, private readonly StockReports $reports) {}

    public function overview(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->reports->overview()]);
    }

    /** Lists the forms need: categories, units, employees, usage reasons, settings. */
    public function meta(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'categories' => $this->categoryRows(),
            'units' => StockUnit::withCount('products')->orderBy('name')->get()->map(fn ($u) => [
                'id' => $u->id, 'name' => $u->name, 'abbreviation' => $u->abbreviation, 'allowsDecimals' => $u->allows_decimals, 'isActive' => $u->is_active, 'products' => $u->products_count,
            ]),
            'employees' => Employee::where('status', 'active')->orderBy('full_name')->get()->map(fn ($e) => ['id' => $e->id, 'name' => $e->full_name, 'roleLabel' => $e->roleLabel()]),
            'reasons' => StockUsageReason::orderBy('sort_order')->orderBy('name')->get()->map(fn ($r) => self::reason($r))->values(),
            // Who records stock (for the history "recorded by" filter): the owner and the stock managers.
            'recorders' => User::whereIn('role', [User::ROLE_OWNER, User::ROLE_STOCK_MANAGER])->orderBy('name')->get(['id', 'name', 'role'])
                ->map(fn ($u) => ['id' => $u->id, 'name' => $u->name, 'roleLabel' => $u->roleLabel()])->values(),
            'expiryAlertDays' => $this->stock->expiryAlertDays(),
            'lowStockThreshold' => $this->stock->lowStockThreshold(),
        ]]);
    }

    // ------------------------------------------------------------------ usage reasons

    public function storeReason(Request $request, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100', Rule::unique('stock_usage_reasons', 'name')],
            'movementType' => ['required', Rule::in(StockUsageReason::MOVEMENT_TYPES)],
            'requiresCustomer' => ['nullable', 'boolean'],
        ], ['name.unique' => 'A reason with this name already exists.']);
        $r = StockUsageReason::create(['name' => trim($data['name']), 'movement_type' => $data['movementType'], 'requires_customer' => (bool) ($data['requiresCustomer'] ?? false),
            'sort_order' => (int) StockUsageReason::max('sort_order') + 1]);
        $logger->log('STOCK_REASON_CREATED', 'Usage Reason Added', 'system', 'stock_usage_reasons', (string) $r->id, "Usage reason {$r->name} ({$r->movement_type}) added.");

        return response()->json(['success' => true, 'data' => self::reason($r)], 201);
    }

    public function updateReason(Request $request, StockUsageReason $reason, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:100', Rule::unique('stock_usage_reasons', 'name')->ignore($reason->id)],
            'movementType' => ['sometimes', Rule::in(StockUsageReason::MOVEMENT_TYPES)],
            'requiresCustomer' => ['sometimes', 'boolean'],
            'isActive' => ['sometimes', 'boolean'],
        ], ['name.unique' => 'A reason with this name already exists.']);
        $reason->fill(array_filter([
            'name' => isset($data['name']) ? trim($data['name']) : null,
            'movement_type' => $data['movementType'] ?? null,
            'requires_customer' => $data['requiresCustomer'] ?? null,
            'is_active' => $data['isActive'] ?? null,
        ], fn ($v) => $v !== null))->save();
        $logger->log('STOCK_REASON_UPDATED', 'Usage Reason Updated', 'system', 'stock_usage_reasons', (string) $reason->id, "Usage reason {$reason->name} updated.");

        return response()->json(['success' => true, 'data' => self::reason($reason)]);
    }

    public static function reason(StockUsageReason $r): array
    {
        return ['id' => $r->id, 'name' => $r->name, 'movementType' => $r->movement_type, 'requiresCustomer' => $r->requires_customer, 'isActive' => $r->is_active];
    }

    /** Booking lookup for usage (code, customer, date only: no prices or payments). Optionally one customer's bookings. */
    public function bookings(Request $request): JsonResponse
    {
        $f = $request->validate(['search' => ['nullable', 'string', 'max:100'], 'customerId' => ['nullable', 'integer']]);
        $search = trim((string) ($f['search'] ?? ''));
        $rows = Booking::query()
            ->when($f['customerId'] ?? null, fn ($q, $id) => $q->where('customer_id', $id))
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q->where('booking_code', 'like', "%{$search}%")->orWhere('customer_name', 'like', "%{$search}%")))
            ->whereNotIn('status', ['rejected', 'expired'])
            ->orderByRaw('ABS(DATEDIFF(event_date, ?))', [StudioClock::today()])
            ->limit(15)->get(['id', 'booking_code', 'customer_id', 'customer_name', 'package_name_snapshot', 'event_date', 'status']);

        return response()->json(['success' => true, 'data' => $rows->map(fn ($b) => [
            'id' => $b->id, 'code' => $b->booking_code, 'customerId' => $b->customer_id, 'customerName' => $b->customer_name,
            'packageName' => $b->package_name_snapshot, 'eventDate' => $b->event_date->toDateString(), 'status' => $b->status,
        ])->values()]);
    }

    /** Bride/customer lookup for usage: registered customers (name and phone only), with their bookings count. */
    public function customers(Request $request): JsonResponse
    {
        $search = trim((string) ($request->validate(['search' => ['nullable', 'string', 'max:100']])['search'] ?? ''));
        $digits = preg_replace('/\D/', '', $search);
        $rows = Customer::query()
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q->where('full_name', 'like', "%{$search}%")
                ->when(strlen($digits) >= 3, fn ($q) => $q->orWhere('phone', 'like', "%{$digits}%"))))
            ->withCount('bookings')->withMax('bookings', 'event_date')
            ->orderByDesc('bookings_max_event_date')->orderBy('full_name')->limit(15)->get();

        return response()->json(['success' => true, 'data' => $rows->map(fn ($c) => [
            'id' => $c->id, 'name' => $c->full_name, 'phone' => $c->phone, 'bookings' => $c->bookings_count,
            'lastEventDate' => $c->bookings_max_event_date ? substr((string) $c->bookings_max_event_date, 0, 10) : null,
        ])->values()]);
    }

    /** One bride/customer's usage history: every product recorded for them, with totals per product. */
    public function customerUsage(Customer $customer): JsonResponse
    {
        $rows = StockUsage::with(['product.unit', 'product.category', 'booking', 'reason', 'reporter'])
            ->where('customer_id', $customer->id)->where('status', 'approved')
            ->orderByDesc('usage_date')->orderByDesc('id')->get();

        return response()->json(['success' => true, 'data' => [
            'customer' => ['id' => $customer->id, 'name' => $customer->full_name, 'phone' => $customer->phone],
            'totals' => [
                'lines' => $rows->count(),
                'value' => round($rows->sum(fn ($u) => $u->quantity * (float) $u->unit_cost), 2),
                'byProduct' => $rows->groupBy('product_id')->map(fn ($g) => [
                    'product' => $g->first()->product?->name, 'category' => $g->first()->product?->category?->name, 'unit' => $g->first()->product?->unit?->name,
                    'quantity' => round($g->sum('quantity'), 3), 'value' => round($g->sum(fn ($u) => $u->quantity * (float) $u->unit_cost), 2),
                ])->sortByDesc('value')->values(),
            ],
            'usages' => $rows->map(fn ($u) => StockTransactionController::usage($u))->values(),
            'pending' => StockUsage::where('customer_id', $customer->id)->where('status', 'pending')->count(),
        ]]);
    }

    /** Owner: a product's own low-stock level (null = the studio-wide level, 0 = no low-stock alert). */
    public function setThreshold(Request $request, Product $product): JsonResponse
    {
        $data = $request->validate(['threshold' => ['present', 'nullable', 'numeric', 'min:0', 'max:100000']]);
        $product = $this->stock->setAlertThreshold($product, $data['threshold'] === null ? null : (float) $data['threshold'], $request->user());

        return response()->json(['success' => true, 'data' => self::product($product)]);
    }

    // ------------------------------------------------------------------ categories & units

    /** Stock Management → Categories: every category with its product count, stock on hand and value. */
    public function categories(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->categoryRows()]);
    }

    private function categoryRows()
    {
        $stats = Product::where('status', 'active')
            ->selectRaw('category_id, COUNT(*) AS products, SUM(CASE WHEN quantity <= 0 THEN 1 ELSE 0 END) AS out_of_stock, SUM(quantity * purchase_price) AS value')
            ->groupBy('category_id')->get()->keyBy('category_id');

        return ProductCategory::withCount('products')->orderBy('name')->get()->map(fn ($c) => [
            'id' => $c->id,
            'name' => $c->name,
            'description' => $c->description,
            'isActive' => $c->is_active,
            'products' => $c->products_count,
            'activeProducts' => (int) ($stats[$c->id]->products ?? 0),
            'outOfStock' => (int) ($stats[$c->id]->out_of_stock ?? 0),
            'value' => round((float) ($stats[$c->id]->value ?? 0), 2),
        ])->values();
    }

    public function storeCategory(Request $request, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100', Rule::unique('product_categories', 'name')],
            'description' => ['nullable', 'string', 'max:255'],
        ], ['name.unique' => 'A category with this name already exists.']);
        $c = ProductCategory::create(['name' => trim($data['name']), 'description' => trim((string) ($data['description'] ?? '')) ?: null]);
        $logger->log('PRODUCT_CATEGORY_CREATED', 'Product Category Added', 'system', 'product_categories', (string) $c->id, "Category {$c->name} added.");

        return response()->json(['success' => true, 'data' => $this->categoryRows()->firstWhere('id', $c->id)], 201);
    }

    public function updateCategory(Request $request, ProductCategory $category, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:100', Rule::unique('product_categories', 'name')->ignore($category->id)],
            'description' => ['sometimes', 'nullable', 'string', 'max:255'],
            'isActive' => ['sometimes', 'boolean'],
        ], ['name.unique' => 'A category with this name already exists.']);
        $before = $category->only(['name', 'description', 'is_active']);
        if (array_key_exists('name', $data)) {
            $category->name = trim($data['name']);
        }
        if (array_key_exists('description', $data)) {
            $category->description = trim((string) $data['description']) ?: null;
        }
        if (array_key_exists('isActive', $data)) {
            $category->is_active = $data['isActive'];
        }
        $category->save();
        if ($category->wasChanged()) {
            $logger->log('PRODUCT_CATEGORY_UPDATED', 'Product Category Updated', 'system', 'product_categories', (string) $category->id,
                "Category {$category->name} updated.", $before, $category->only(array_keys($before)));
        }

        return response()->json(['success' => true, 'data' => $this->categoryRows()->firstWhere('id', $category->id)]);
    }

    public function storeUnit(Request $request): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:50', Rule::unique('stock_units', 'name')],
            'abbreviation' => ['nullable', 'string', 'max:16'],
            'allowsDecimals' => ['nullable', 'boolean'],
        ], ['name.unique' => 'A unit with this name already exists.']);
        $u = StockUnit::create(['name' => trim($data['name']), 'abbreviation' => $data['abbreviation'] ?? null, 'allows_decimals' => (bool) ($data['allowsDecimals'] ?? false)]);

        return response()->json(['success' => true, 'data' => $u], 201);
    }

    public function updateUnit(Request $request, StockUnit $unit): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:50', Rule::unique('stock_units', 'name')->ignore($unit->id)],
            'abbreviation' => ['sometimes', 'nullable', 'string', 'max:16'],
            'isActive' => ['sometimes', 'boolean'],
        ], ['name.unique' => 'A unit with this name already exists.']);
        // Whole-number/decimal cannot change once products use the unit (existing quantities would no longer fit).
        $unit->fill(array_filter(['name' => isset($data['name']) ? trim($data['name']) : null, 'is_active' => $data['isActive'] ?? null], fn ($v) => $v !== null));
        if (array_key_exists('abbreviation', $data)) {
            $unit->abbreviation = $data['abbreviation'];
        }
        $unit->save();

        return response()->json(['success' => true, 'data' => $unit]);
    }

    // ------------------------------------------------------------------ products

    public function products(Request $request): JsonResponse
    {
        $f = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'categoryId' => ['nullable', 'integer'],
            'stockStatus' => ['nullable', Rule::in(['in_stock', 'low_stock', 'out_of_stock'])],
            'status' => ['nullable', Rule::in(['active', 'inactive', 'all'])],
            'page' => ['nullable', 'integer', 'min:1'],
            'perPage' => ['nullable', Rule::in([10, 25, 50])],
        ]);
        $search = trim((string) ($f['search'] ?? ''));
        $perPage = (int) ($f['perPage'] ?? 25);
        $query = Product::with(['category', 'unit'])
            ->when(($f['status'] ?? 'active') !== 'all', fn ($q) => $q->where('status', $f['status'] ?? 'active'))
            ->when($search !== '', fn ($q) => $q->where('name', 'like', "%{$search}%"))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->where('category_id', $id))
            ->when($f['stockStatus'] ?? null, fn ($q, $s) => $q->stockStatus($s))
            ->orderBy('name');
        $total = (clone $query)->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) ($f['page'] ?? 1)), $lastPage);

        return response()->json([
            'success' => true,
            'data' => $query->forPage($page, $perPage)->get()->map(fn ($p) => self::product($p))->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'lastPage' => $lastPage],
        ]);
    }

    public function storeProduct(Request $request): JsonResponse
    {
        $data = $request->validate($this->productRules(true));

        return response()->json(['success' => true, 'data' => self::product($this->stock->createProduct($data, $request->user()))], 201);
    }

    /** Details with recent movements, purchase lines and usage. */
    public function showProduct(Product $product): JsonResponse
    {
        $product->load(['category', 'unit']);

        return response()->json(['success' => true, 'data' => self::product($product) + [
            'movements' => $product->movements()->with(['user', 'employee', 'booking'])->latest('id')->limit(50)->get()->map(fn ($m) => StockReports::movement($m->setRelation('product', $product)))->values(),
            'purchases' => StockPurchaseItem::with('purchase')->where('product_id', $product->id)->latest('id')->limit(20)->get()->map(fn ($i) => [
                'purchaseId' => $i->purchase_id, 'date' => $i->purchase->purchase_date->toDateString(), 'reference' => $i->purchase->reference,
                'quantity' => $i->quantity, 'unitCost' => $i->unit_cost, 'total' => $i->line_total, 'batch' => $i->batch_number, 'expiryDate' => $i->expiry_date?->toDateString(),
            ])->values(),
        ]]);
    }

    public function updateProduct(Request $request, Product $product): JsonResponse
    {
        $data = $request->validate($this->productRules(false));

        return response()->json(['success' => true, 'data' => self::product($this->stock->updateProduct($product, $data, $request->user()))]);
    }

    /** Stock correction: increase, decrease, count correction, damaged, wasted, lost, expired, returned. */
    public function adjust(Request $request, Product $product): JsonResponse
    {
        $data = $request->validate([
            'type' => ['required', Rule::in(array_keys(StockService::ADJUSTMENT_TYPES))],
            'quantity' => ['nullable', 'numeric', 'min:0', 'max:1000000'],
            'countedQuantity' => ['nullable', 'numeric', 'min:0', 'max:1000000'],
            'reason' => ['required', 'string', 'max:300'],
            'date' => ['nullable', 'date_format:Y-m-d'],
            'employeeId' => ['nullable', 'integer'],
        ]);
        $movement = $this->stock->adjust($product, $data, $request->user());

        return response()->json(['success' => true, 'data' => StockReports::movement($movement)], 201);
    }

    // ------------------------------------------------------------------ history

    public function movements(Request $request): JsonResponse
    {
        $f = $request->validate([
            'productId' => ['nullable', 'integer'],
            'type' => ['nullable', Rule::in(StockMovement::TYPES)],
            'categoryId' => ['nullable', 'integer'],
            'employeeId' => ['nullable', 'integer'],
            'customerId' => ['nullable', 'integer'],
            'userId' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
            'perPage' => ['nullable', Rule::in([25, 50, 100])],
        ]);
        $search = trim((string) ($f['search'] ?? ''));
        $query = StockMovement::with(['product.unit', 'product.category', 'user', 'employee', 'booking', 'customer'])
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['type'] ?? null, fn ($q, $t) => $q->where('type', $t))
            ->when($f['categoryId'] ?? null, fn ($q, $id) => $q->whereHas('product', fn ($p) => $p->where('category_id', $id)))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['customerId'] ?? null, fn ($q, $id) => $q->where('customer_id', $id))
            ->when($f['userId'] ?? null, fn ($q, $id) => $q->where('user_id', $id))
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('movement_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('movement_date', '<=', $d))
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q->where('description', 'like', "%{$search}%")
                ->orWhere('customer_name', 'like', "%{$search}%")->orWhere('employee_name', 'like', "%{$search}%")
                ->orWhereHas('product', fn ($p) => $p->where('name', 'like', "%{$search}%"))
                ->orWhereHas('booking', fn ($b) => $b->where('booking_code', 'like', "%{$search}%")->orWhere('customer_name', 'like', "%{$search}%"))))
            ->latest('id');
        $perPage = (int) ($f['perPage'] ?? 25);
        $total = (clone $query)->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) ($f['page'] ?? 1)), $lastPage);
        $rows = $query->forPage($page, $perPage)->get();
        $reversed = StockMovement::where('source_type', 'stock_movement')->whereIn('source_id', $rows->pluck('id'))->pluck('source_id')->flip();

        return response()->json([
            'success' => true,
            'data' => $rows->map(fn ($m) => StockReports::movement($m) + ['reversed' => $reversed->has($m->id)])->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'lastPage' => $lastPage, 'hasMore' => $page < $lastPage],
        ]);
    }

    public function reverse(Request $request, StockMovement $movement): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:300']]);

        return response()->json(['success' => true, 'data' => StockReports::movement($this->stock->reverse($movement, $data['reason'], $request->user()))], 201);
    }

    // ------------------------------------------------------------------ reports & settings

    /** ?type=…&productId&categoryId&employeeId&from&to; &export=csv downloads it. */
    public function report(Request $request): JsonResponse|StreamedResponse
    {
        $f = $request->validate([
            'type' => ['required', Rule::in(StockReports::TYPES)],
            'productId' => ['nullable', 'integer'],
            'categoryId' => ['nullable', 'integer'],
            'employeeId' => ['nullable', 'integer'],
            'customerId' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'export' => ['nullable', 'in:csv'],
        ]);
        $report = $this->reports->report($f['type'], array_filter(array_diff_key($f, ['type' => 1, 'export' => 1])));
        if (($f['export'] ?? null) !== 'csv') {
            return response()->json(['success' => true, 'data' => $report]);
        }

        $filename = sprintf('hawi_stock_%s_%s.csv', $f['type'], StudioClock::today());

        return response()->streamDownload(function () use ($report) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // UTF-8 BOM so spreadsheet apps read Amharic / Oromo text correctly
            fputcsv($out, array_column($report['columns'], 'label'), escape: '');
            foreach ($report['rows'] as $row) {
                fputcsv($out, array_map(fn ($c) => self::safeCell($row[$c['key']] ?? ''), $report['columns']), escape: '');
            }
            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv; charset=utf-8']);
    }

    /** Alert settings: low-stock level (0 = off) and how many days before expiry to warn. */
    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'lowStockThreshold' => ['sometimes', 'numeric', 'min:0', 'max:100000'],
            'expiryAlertDays' => ['sometimes', 'integer', 'min:1', 'max:365'],
        ]);
        $this->stock->saveSettings($data, $request->user());

        return response()->json(['success' => true, 'data' => [
            'lowStockThreshold' => $this->stock->lowStockThreshold(),
            'expiryAlertDays' => $this->stock->expiryAlertDays(),
        ]]);
    }

    /**
     * New product: name (required), category, unit, purchase price, initial quantity, description (optional).
     * Edit: the same fields (except the initial quantity) plus status. Nothing else is accepted.
     */
    private function productRules(bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';

        return [
            'name' => [$req, 'string', 'max:255'],
            'categoryId' => [$req, 'integer'],
            'unitId' => [$req, 'integer'],
            'purchasePrice' => [$req, 'numeric', 'min:0', 'max:100000000'],
            'initialQuantity' => [$creating ? 'sometimes' : 'prohibited', 'numeric', 'min:0', 'max:1000000'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'status' => [$creating ? 'prohibited' : 'sometimes', Rule::in(['active', 'inactive'])],
        ];
    }

    private static function safeCell(mixed $v): string
    {
        $s = (string) $v;

        return preg_match('/^[=+\-@\t\r]/', $s) && ! is_numeric($s) ? "'".$s : $s;
    }

    public static function product(Product $p): array
    {
        return [
            'id' => $p->id,
            'name' => $p->name,
            'category' => $p->category ? ['id' => $p->category->id, 'name' => $p->category->name] : null,
            'unit' => $p->unit ? ['id' => $p->unit->id, 'name' => $p->unit->name, 'abbreviation' => $p->unit->abbreviation, 'allowsDecimals' => $p->unit->allows_decimals] : null,
            'description' => $p->description,
            'purchasePrice' => $p->purchase_price,
            'quantity' => $p->quantity,
            // Low-stock alert: this product's own level (null = studio-wide) and the level that applies.
            'lowStockThreshold' => $p->low_stock_threshold,
            'alertLevel' => $p->alertThreshold(),
            'stockStatus' => $p->stockStatus(),
            'value' => round($p->quantity * $p->purchase_price, 2),
            'expiryDate' => $p->expiry_date?->toDateString(),
            'status' => $p->status,
            'updatedAt' => $p->updated_at?->toIso8601ZuluString(),
        ];
    }
}
