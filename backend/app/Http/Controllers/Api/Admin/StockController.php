<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\SiteSetting;
use App\Models\StockMovement;
use App\Models\StockPurchaseItem;
use App\Models\StockUnit;
use App\Models\StockUsage;
use App\Models\Supplier;
use App\Services\ActivityLogger;
use App\Services\StockReports;
use App\Services\StockService;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Stock Management (owner): overview, products, categories, units, adjustments, history, reports. */
class StockController extends Controller
{
    public function __construct(private readonly StockService $stock, private readonly StockReports $reports) {}

    public function overview(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->reports->overview()]);
    }

    /** Lists the forms need: categories, units, suppliers, employees, settings. */
    public function meta(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'categories' => ProductCategory::withCount('products')->orderBy('name')->get()->map(fn ($c) => [
                'id' => $c->id, 'name' => $c->name, 'description' => $c->description, 'isActive' => $c->is_active, 'products' => $c->products_count,
            ]),
            'units' => StockUnit::withCount('products')->orderBy('name')->get()->map(fn ($u) => [
                'id' => $u->id, 'name' => $u->name, 'abbreviation' => $u->abbreviation, 'allowsDecimals' => $u->allows_decimals, 'isActive' => $u->is_active, 'products' => $u->products_count,
            ]),
            'suppliers' => Supplier::orderBy('name')->get(['id', 'name', 'is_active'])->map(fn ($s) => ['id' => $s->id, 'name' => $s->name, 'isActive' => $s->is_active]),
            'employees' => Employee::where('status', 'active')->orderBy('full_name')->get()->map(fn ($e) => ['id' => $e->id, 'name' => $e->full_name, 'roleLabel' => $e->roleLabel()]),
            'reasons' => collect(StockUsage::REASON_LABELS)->map(fn ($label, $value) => ['value' => $value, 'label' => $label])->values(),
            'expiryAlertDays' => $this->stock->expiryAlertDays(),
        ]]);
    }

    // ------------------------------------------------------------------ categories & units

    public function storeCategory(Request $request, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100', Rule::unique('product_categories', 'name')],
            'description' => ['nullable', 'string', 'max:255'],
        ], ['name.unique' => 'A category with this name already exists.']);
        $c = ProductCategory::create(['name' => trim($data['name']), 'description' => $data['description'] ?? null]);
        $logger->log('PRODUCT_CATEGORY_CREATED', 'Product Category Added', 'system', 'product_categories', (string) $c->id, "Category {$c->name} added.");

        return response()->json(['success' => true, 'data' => $c], 201);
    }

    public function updateCategory(Request $request, ProductCategory $category): JsonResponse
    {
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:100', Rule::unique('product_categories', 'name')->ignore($category->id)],
            'description' => ['sometimes', 'nullable', 'string', 'max:255'],
            'isActive' => ['sometimes', 'boolean'],
        ], ['name.unique' => 'A category with this name already exists.']);
        $category->fill(array_filter(['name' => isset($data['name']) ? trim($data['name']) : null, 'description' => $data['description'] ?? null, 'is_active' => $data['isActive'] ?? null], fn ($v) => $v !== null))->save();

        return response()->json(['success' => true, 'data' => $category]);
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
        $query = Product::with(['category', 'unit', 'supplier'])
            ->when(($f['status'] ?? 'active') !== 'all', fn ($q) => $q->where('status', $f['status'] ?? 'active'))
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q->where('name', 'like', "%{$search}%")->orWhere('sku', 'like', "%{$search}%")))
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
        $product->load(['category', 'unit', 'supplier']);

        return response()->json(['success' => true, 'data' => self::product($product) + [
            'movements' => $product->movements()->with(['user', 'employee'])->latest('id')->limit(50)->get()->map(fn ($m) => StockReports::movement($m->setRelation('product', $product)))->values(),
            'purchases' => StockPurchaseItem::with('purchase.supplier')->where('product_id', $product->id)->latest('id')->limit(20)->get()->map(fn ($i) => [
                'purchaseId' => $i->purchase_id, 'date' => $i->purchase->purchase_date->toDateString(), 'reference' => $i->purchase->reference, 'supplier' => $i->purchase->supplier?->name,
                'quantity' => $i->quantity, 'unitCost' => $i->unit_cost, 'total' => $i->line_total, 'batch' => $i->batch_number, 'expiryDate' => $i->expiry_date?->toDateString(),
            ])->values(),
        ]]);
    }

    public function updateProduct(Request $request, Product $product): JsonResponse
    {
        $data = $request->validate($this->productRules(false));

        return response()->json(['success' => true, 'data' => self::product($this->stock->updateProduct($product, $data, $request->user()))]);
    }

    /** Stock correction: adjustment (count or ±), return to supplier, damaged, expired. */
    public function adjust(Request $request, Product $product): JsonResponse
    {
        $data = $request->validate([
            'type' => ['required', Rule::in(['adjustment', 'return', 'damaged', 'expired'])],
            'quantity' => ['nullable', 'numeric', 'between:-1000000,1000000'],
            'countedQuantity' => ['nullable', 'numeric', 'min:0', 'max:1000000'],
            'reason' => ['required', 'string', 'max:300'],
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
            'employeeId' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $tz = config('hawi.timezone');
        $search = trim((string) ($f['search'] ?? ''));
        $query = StockMovement::with(['product.unit', 'user', 'employee'])
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['type'] ?? null, fn ($q, $t) => $q->where('type', $t))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('created_at', '>=', \Carbon\CarbonImmutable::parse($d, $tz)->startOfDay()->utc()))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('created_at', '<', \Carbon\CarbonImmutable::parse($d, $tz)->addDay()->startOfDay()->utc()))
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q->where('description', 'like', "%{$search}%")
                ->orWhereHas('product', fn ($p) => $p->where('name', 'like', "%{$search}%")->orWhere('sku', 'like', "%{$search}%"))))
            ->latest('id');
        $perPage = 50;
        $total = (clone $query)->count();
        $page = max(1, (int) ($f['page'] ?? 1));
        $rows = $query->forPage($page, $perPage)->get();
        $reversed = StockMovement::where('source_type', 'stock_movement')->whereIn('source_id', $rows->pluck('id'))->pluck('source_id')->flip();

        return response()->json([
            'success' => true,
            'data' => $rows->map(fn ($m) => StockReports::movement($m) + ['reversed' => $reversed->has($m->id)])->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'hasMore' => $page * $perPage < $total],
        ]);
    }

    public function reverse(Request $request, StockMovement $movement): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:300']]);

        return response()->json(['success' => true, 'data' => StockReports::movement($this->stock->reverse($movement, $data['reason'], $request->user()))], 201);
    }

    // ------------------------------------------------------------------ reports & settings

    /** ?type=…&productId&categoryId&employeeId&supplierId&from&to; &export=csv downloads it. */
    public function report(Request $request): JsonResponse|StreamedResponse
    {
        $f = $request->validate([
            'type' => ['required', Rule::in(StockReports::TYPES)],
            'productId' => ['nullable', 'integer'],
            'categoryId' => ['nullable', 'integer'],
            'employeeId' => ['nullable', 'integer'],
            'supplierId' => ['nullable', 'integer'],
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

    public function updateSettings(Request $request, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate(['expiryAlertDays' => ['required', 'integer', 'min:1', 'max:365']]);
        SiteSetting::put(StockService::EXPIRY_DAYS_KEY, $data['expiryAlertDays'], $request->user()->id);
        $logger->log('STOCK_SETTINGS_UPDATED', 'Stock Settings Updated', 'system', 'site_settings', StockService::EXPIRY_DAYS_KEY,
            "Expiry alerts {$data['expiryAlertDays']} days ahead.");
        $this->stock->checkExpiries();

        return response()->json(['success' => true, 'data' => ['expiryAlertDays' => $this->stock->expiryAlertDays()]]);
    }

    private function productRules(bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';

        return [
            'name' => [$req, 'string', 'max:255'],
            'sku' => ['sometimes', 'nullable', 'string', 'max:40', 'regex:/^[A-Za-z0-9._\-\/]+$/'],
            'categoryId' => [$req, 'integer'],
            'unitId' => [$req, 'integer'],
            'description' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'purchasePrice' => [$req, 'numeric', 'min:0', 'max:100000000'],
            'sellingPrice' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100000000'],
            'minStock' => ['sometimes', 'numeric', 'min:0', 'max:1000000'],
            'supplierId' => ['sometimes', 'nullable', 'integer'],
            'expiryDate' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
            'status' => [$creating ? 'prohibited' : 'sometimes', Rule::in(['active', 'inactive'])],
            'initialQuantity' => [$creating ? 'sometimes' : 'prohibited', 'numeric', 'min:0', 'max:1000000'],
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
            'sku' => $p->sku,
            'name' => $p->name,
            'category' => $p->category ? ['id' => $p->category->id, 'name' => $p->category->name] : null,
            'unit' => $p->unit ? ['id' => $p->unit->id, 'name' => $p->unit->name, 'abbreviation' => $p->unit->abbreviation, 'allowsDecimals' => $p->unit->allows_decimals] : null,
            'description' => $p->description,
            'purchasePrice' => $p->purchase_price,
            'sellingPrice' => $p->selling_price,
            'quantity' => $p->quantity,
            'minStock' => $p->min_stock,
            'stockStatus' => $p->stockStatus(),
            'value' => round($p->quantity * $p->purchase_price, 2),
            'supplier' => $p->supplier ? ['id' => $p->supplier->id, 'name' => $p->supplier->name] : null,
            'expiryDate' => $p->expiry_date?->toDateString(),
            'status' => $p->status,
            'updatedAt' => $p->updated_at?->toIso8601ZuluString(),
        ];
    }
}
