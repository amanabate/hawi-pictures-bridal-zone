<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\StockPurchase;
use App\Models\StockUsage;
use App\Services\ActivityLogger;
use App\Services\StockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Stock purchases, stock usage (owner entries, approval of employee reports), and the employee side:
 * report what you used, see your own reports.
 */
class StockTransactionController extends Controller
{
    public function __construct(private readonly StockService $stock) {}

    // ------------------------------------------------------------------ purchases (owner)

    public function purchases(Request $request): JsonResponse
    {
        $f = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $search = trim((string) ($f['search'] ?? ''));
        $query = StockPurchase::with(['items.product.unit', 'creator'])
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('purchase_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('purchase_date', '<=', $d))
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q->where('reference', 'like', "%{$search}%")
                ->orWhereHas('items.product', fn ($p) => $p->where('name', 'like', "%{$search}%"))))
            ->orderByDesc('purchase_date')->orderByDesc('id');
        $perPage = 25;
        $total = (clone $query)->count();
        $page = max(1, (int) ($f['page'] ?? 1));

        return response()->json([
            'success' => true,
            'data' => $query->forPage($page, $perPage)->get()->map(fn ($p) => self::purchase($p))->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'hasMore' => $page * $perPage < $total,
                'sum' => round((float) (clone $query)->toBase()->sum('total_cost'), 2)],
        ]);
    }

    public function storePurchase(Request $request): JsonResponse
    {
        $data = $request->validate([
            'purchaseDate' => ['required', 'date_format:Y-m-d'],
            'reference' => ['nullable', 'string', 'max:80'],
            'paymentMethod' => ['nullable', 'string', 'max:32'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'requestId' => ['nullable', 'uuid'],
            'items' => ['required', 'array', 'min:1', 'max:100'],
            'items.*.productId' => ['required', 'integer'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'items.*.unitCost' => ['required', 'numeric', 'min:0', 'max:100000000'],
            'items.*.batchNumber' => ['nullable', 'string', 'max:60'],
            'items.*.expiryDate' => ['nullable', 'date_format:Y-m-d'],
        ]);

        return response()->json(['success' => true, 'data' => self::purchase($this->stock->recordPurchase($data, $request->user()))], 201);
    }

    public function showPurchase(StockPurchase $purchase): JsonResponse
    {
        return response()->json(['success' => true, 'data' => self::purchase($purchase->load(['items.product.unit', 'creator']))]);
    }

    // ------------------------------------------------------------------ usage (owner)

    public function usages(Request $request): JsonResponse
    {
        $f = $request->validate([
            'status' => ['nullable', Rule::in(['pending', 'approved', 'rejected'])],
            'employeeId' => ['nullable', 'integer'],
            'customerId' => ['nullable', 'integer'],
            'productId' => ['nullable', 'integer'],
            'reasonId' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $query = StockUsage::with(['product.unit', 'employee', 'booking', 'customer', 'reason', 'reporter', 'approver'])
            ->when($f['status'] ?? null, fn ($q, $s) => $q->where('status', $s))
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['customerId'] ?? null, fn ($q, $id) => $q->where('customer_id', $id))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['reasonId'] ?? null, fn ($q, $r) => $q->where('reason_id', $r))
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('usage_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('usage_date', '<=', $d))
            ->orderByRaw("CASE status WHEN 'pending' THEN 0 ELSE 1 END")->orderByDesc('usage_date')->orderByDesc('id');
        $perPage = 50;
        $total = (clone $query)->count();
        $page = max(1, (int) ($f['page'] ?? 1));

        return response()->json([
            'success' => true,
            'data' => $query->forPage($page, $perPage)->get()->map(fn ($u) => self::usage($u))->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'hasMore' => $page * $perPage < $total,
                'pending' => StockUsage::where('status', 'pending')->count()],
        ]);
    }

    public function storeUsage(Request $request): JsonResponse
    {
        $data = $request->validate($this->usageRules() + ['employeeId' => ['nullable', 'integer']]);
        $rows = $this->stock->recordUsage($data, $request->user(), selfReport: false);

        return response()->json(['success' => true, 'data' => $rows->map(fn ($u) => self::usage($u))->values()], 201);
    }

    public function approveUsage(Request $request, StockUsage $usage): JsonResponse
    {
        return response()->json(['success' => true, 'data' => self::usage($this->stock->approveUsage($usage, $request->user()))]);
    }

    public function rejectUsage(Request $request, StockUsage $usage): JsonResponse
    {
        $data = $request->validate(['reason' => ['required', 'string', 'max:500']]);

        return response()->json(['success' => true, 'data' => self::usage($this->stock->rejectUsage($usage, $data['reason'], $request->user()))]);
    }

    // ------------------------------------------------------------------ employees (own reports only)

    /** Active products to choose from: name, unit and category. No prices, no quantities. */
    public function myProducts(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => Product::with(['unit', 'category'])->where('status', 'active')->orderBy('name')->get()
            ->map(fn ($p) => ['id' => $p->id, 'name' => $p->name, 'category' => $p->category?->name, 'unit' => $p->unit?->name, 'allowsDecimals' => (bool) $p->unit?->allows_decimals])->values()]);
    }

    /** Active usage reasons, for the employee's report form. */
    public function myReasons(): JsonResponse
    {
        return response()->json(['success' => true, 'data' => \App\Models\StockUsageReason::where('is_active', true)->orderBy('sort_order')->orderBy('name')->get()
            ->map(fn ($r) => ['id' => $r->id, 'name' => $r->name, 'movementType' => $r->movement_type, 'requiresCustomer' => $r->requires_customer])->values()]);
    }

    public function myUsages(Request $request): JsonResponse
    {
        $employee = $request->user()->employee;
        $rows = $employee ? StockUsage::with(['product.unit', 'booking', 'customer', 'reason', 'approver'])->where('employee_id', $employee->id)
            ->orderByDesc('usage_date')->orderByDesc('id')->limit(100)->get() : collect();

        return response()->json(['success' => true, 'data' => $rows->map(fn ($u) => self::usage($u, forEmployee: true))->values()]);
    }

    /** An employee reports products they used (waits for the owner's approval; stock does not change yet). */
    public function reportUsage(Request $request): JsonResponse
    {
        $data = $request->validate($this->usageRules());
        $rows = $this->stock->recordUsage($data, $request->user(), selfReport: true);

        return response()->json(['success' => true, 'data' => $rows->map(fn ($u) => self::usage($u, forEmployee: true))->values()], 201);
    }

    // ------------------------------------------------------------------ helpers

    private function usageRules(): array
    {
        return [
            'usageDate' => ['required', 'date_format:Y-m-d'],
            'reasonId' => ['required', 'integer'],
            'bookingId' => ['nullable', 'string', 'max:64'],
            'customerId' => ['nullable', 'integer'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'requestId' => ['nullable', 'uuid'],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.productId' => ['required', 'integer'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0', 'max:1000000'],
        ];
    }

    public static function purchase(StockPurchase $p): array
    {
        return [
            'id' => $p->id,
            'reference' => $p->reference,
            'purchaseDate' => $p->purchase_date->toDateString(),
            'totalCost' => $p->total_cost,
            'paymentMethod' => $p->payment_method,
            'notes' => $p->notes,
            'recordedBy' => $p->creator?->name,
            'recordedAt' => $p->created_at?->toIso8601ZuluString(),
            'items' => $p->items->map(fn ($i) => [
                'id' => $i->id, 'productId' => $i->product_id, 'productName' => $i->product?->name, 'unit' => $i->product?->unit?->name,
                'quantity' => $i->quantity, 'unitCost' => $i->unit_cost, 'lineTotal' => $i->line_total, 'batchNumber' => $i->batch_number, 'expiryDate' => $i->expiry_date?->toDateString(),
            ])->values(),
        ];
    }

    public static function usage(StockUsage $u, bool $forEmployee = false): array
    {
        return array_filter([
            'id' => $u->id,
            'product' => ['id' => $u->product_id, 'name' => $u->product?->name, 'unit' => $u->product?->unit?->name],
            'quantity' => $u->quantity,
            // names as recorded (they stay the same if the person is renamed later)
            'employee' => $u->employee_id ? ['id' => $u->employee_id, 'name' => $u->employee_name ?? $u->employee?->full_name, 'roleLabel' => $u->employee?->roleLabel()] : null,
            'customer' => $u->customer_id ? ['id' => $u->customer_id, 'name' => $u->customer_name ?? $u->customer?->full_name] : null,
            'booking' => $u->booking ? ['id' => $u->booking->id, 'code' => $u->booking->booking_code, 'customerName' => $u->booking->customer_name] : null,
            'reason' => $u->reason ? ['id' => $u->reason->id, 'name' => $u->reason->name, 'movementType' => $u->reason->movement_type] : null,
            'reasonLabel' => $u->reason?->name ?? '—',
            'usageDate' => $u->usage_date->toDateString(),
            'notes' => $u->notes,
            'status' => $u->status,
            'value' => $forEmployee ? null : ($u->unit_cost !== null ? round($u->quantity * $u->unit_cost, 2) : null),
            'reportedBy' => $u->reporter?->name,
            'reviewedBy' => $u->approver?->name,
            'reviewedAt' => $u->approved_at?->toIso8601ZuluString(),
            'rejectionReason' => $u->rejection_reason,
            'createdAt' => $u->created_at?->toIso8601ZuluString(),
        ], fn ($v, $k) => ! ($forEmployee && $k === 'value'), ARRAY_FILTER_USE_BOTH);
    }
}
