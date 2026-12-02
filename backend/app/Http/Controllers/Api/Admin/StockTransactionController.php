<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\StockPurchase;
use App\Models\StockReturn;
use App\Models\StockUsage;
use App\Services\ActivityLogger;
use App\Services\StockService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Stock purchases, distribution of products to employees and their returns (stock team), and the
 * employee's own My Stock.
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
        $query = StockPurchase::with(['items.product', 'creator'])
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
            'purchaseDate' => ['nullable', 'date_format:Y-m-d'], // today when left out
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

    /** Fix a wrong quantity or price on a purchase (stock and the Finance expense follow). */
    public function updatePurchase(Request $request, StockPurchase $purchase): JsonResponse
    {
        $data = $request->validate([
            'itemId' => ['nullable', 'integer'],
            'quantity' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'unitCost' => ['required', 'numeric', 'min:0', 'max:100000000'],
            'reason' => ['nullable', 'string', 'max:300'],
        ]);

        return response()->json(['success' => true, 'data' => self::purchase($this->stock->correctPurchase($purchase, $data, $request->user()))]);
    }

    public function showPurchase(StockPurchase $purchase): JsonResponse
    {
        return response()->json(['success' => true, 'data' => self::purchase($purchase->load(['items.product', 'creator']))]);
    }

    // ------------------------------------------------------------------ distribution and returns (stock team)

    /** Products given to employees. Filters: employeeId, productId, customerId, from, to, search. */
    public function distributions(Request $request): JsonResponse
    {
        $f = $request->validate([
            'employeeId' => ['nullable', 'integer'],
            'productId' => ['nullable', 'integer'],
            'customerId' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $search = trim((string) ($f['search'] ?? ''));
        $query = StockUsage::with(['employee', 'booking', 'customer', 'reporter'])
            ->where('kind', 'distribution')->where('status', 'approved')
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['customerId'] ?? null, fn ($q, $id) => $q->where('customer_id', $id))
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('usage_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('usage_date', '<=', $d))
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q->where('employee_name', 'like', "%{$search}%")->orWhere('customer_name', 'like', "%{$search}%")
                ->orWhereHas('product', fn ($p) => $p->where('name', 'like', "%{$search}%"))))
            ->orderByDesc('id');

        return $this->page($query, (int) ($f['page'] ?? 1), fn ($u) => self::usage($u));
    }

    /** Give products to an employee: employee, product, quantity; customer, booking and notes optional. */
    public function distribute(Request $request): JsonResponse
    {
        $data = $request->validate([
            'employeeId' => ['required', 'integer'],
            'productId' => ['required', 'integer'],
            'quantity' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'customerId' => ['nullable', 'integer'],
            'bookingId' => ['nullable', 'string', 'max:64'],
            'notes' => ['nullable', 'string', 'max:1000'],
            'requestId' => ['nullable', 'uuid'],
        ]);

        return response()->json(['success' => true, 'data' => self::usage($this->stock->distribute($data, $request->user()))], 201);
    }

    public function returns(Request $request): JsonResponse
    {
        $f = $request->validate([
            'employeeId' => ['nullable', 'integer'],
            'productId' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $query = StockReturn::with(['recorder'])
            ->when($f['employeeId'] ?? null, fn ($q, $id) => $q->where('employee_id', $id))
            ->when($f['productId'] ?? null, fn ($q, $id) => $q->where('product_id', $id))
            ->when($f['from'] ?? null, fn ($q, $d) => $q->where('return_date', '>=', $d))
            ->when($f['to'] ?? null, fn ($q, $d) => $q->where('return_date', '<=', $d))
            ->orderByDesc('id');

        return $this->page($query, (int) ($f['page'] ?? 1), fn ($r) => self::return($r));
    }

    /** An employee hands products back: employee, product, quantity; reason optional. */
    public function storeReturn(Request $request): JsonResponse
    {
        $data = $request->validate([
            'employeeId' => ['required', 'integer'],
            'productId' => ['required', 'integer'],
            'quantity' => ['required', 'numeric', 'gt:0', 'max:1000000'],
            'reason' => ['nullable', 'string', 'max:500'],
            'requestId' => ['nullable', 'uuid'],
        ]);

        return response()->json(['success' => true, 'data' => self::return($this->stock->recordReturn($data, $request->user()))], 201);
    }

    /** What employees hold now (received − returned). employeeId narrows it to one person. */
    public function holdings(Request $request): JsonResponse
    {
        $f = $request->validate(['employeeId' => ['nullable', 'integer'], 'all' => ['nullable', 'in:true,false']]);

        return response()->json(['success' => true, 'data' => $this->stock->holdings(
            isset($f['employeeId']) ? (int) $f['employeeId'] : null,
            onlyHeld: ($f['all'] ?? 'false') !== 'true',
        )]);
    }

    // ------------------------------------------------------------------ employees: My Stock

    /**
     * The signed-in employee's own stock: what they hold per product, and their distribution and return
     * history. No prices, no store inventory, nobody else's records.
     */
    public function myStock(Request $request): JsonResponse
    {
        $employee = $request->user()->employee;
        if (! $employee) {
            return response()->json(['success' => true, 'data' => ['holdings' => [], 'history' => []]]);
        }
        $given = StockUsage::with(['booking', 'product'])->where('kind', 'distribution')->where('status', 'approved')
            ->where('employee_id', $employee->id)->orderByDesc('id')->limit(200)->get()
            ->map(fn (StockUsage $u) => [
                'type' => 'received', 'date' => $u->usage_date->toDateString(), 'at' => $u->created_at?->toIso8601ZuluString(),
                'product' => $u->product?->name, 'unit' => $u->product?->amount_unit, 'quantity' => $u->quantity,
                'customer' => $u->customer_name, 'booking' => $u->booking?->booking_code, 'note' => $u->notes,
            ]);
        $back = StockReturn::with('product')->where('employee_id', $employee->id)->orderByDesc('id')->limit(200)->get()
            ->map(fn (StockReturn $r) => [
                'type' => 'returned', 'date' => $r->return_date->toDateString(), 'at' => $r->created_at?->toIso8601ZuluString(),
                'product' => $r->product?->name, 'unit' => $r->product?->amount_unit, 'quantity' => $r->quantity,
                'customer' => null, 'booking' => null, 'note' => $r->reason,
            ]);
        $lastCustomer = StockUsage::with('booking')->where('kind', 'distribution')->where('employee_id', $employee->id)
            ->orderByDesc('id')->get()->groupBy('product_id')->map(fn ($g) => ['customer' => $g->first()->customer_name, 'booking' => $g->first()->booking?->booking_code]);

        return response()->json(['success' => true, 'data' => [
            'holdings' => $this->stock->holdings($employee->id)->map(fn ($h) => [
                'productId' => $h['productId'], 'product' => $h['productName'], 'unit' => $h['unit'],
                'received' => $h['received'], 'returned' => $h['returned'], 'held' => $h['held'], 'lastGiven' => $h['lastGiven'],
                'customer' => $lastCustomer[$h['productId']]['customer'] ?? null, 'booking' => $lastCustomer[$h['productId']]['booking'] ?? null,
            ])->values(),
            'history' => $given->concat($back)->sortByDesc('at')->values(),
        ]]);
    }

    // ------------------------------------------------------------------ helpers

    private function page($query, int $page, callable $present): JsonResponse
    {
        $perPage = 25;
        $total = (clone $query)->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, $page), $lastPage);

        return response()->json([
            'success' => true,
            'data' => $query->forPage($page, $perPage)->get()->map($present)->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'lastPage' => $lastPage],
        ]);
    }

    public static function return(StockReturn $r): array
    {
        return [
            'id' => $r->id,
            'product' => ['id' => $r->product_id, 'name' => $r->product?->name, 'unit' => $r->product?->amount_unit],
            'employee' => ['id' => $r->employee_id, 'name' => $r->employee_name],
            'quantity' => $r->quantity,
            'reason' => $r->reason,
            'date' => $r->return_date->toDateString(),
            'recordedBy' => $r->recorder?->name,
            'createdAt' => $r->created_at?->toIso8601ZuluString(),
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
                'id' => $i->id, 'productId' => $i->product_id, 'productName' => $i->product?->name, 'unit' => $i->product?->amount_unit,
                'quantity' => $i->quantity, 'unitCost' => $i->unit_cost, 'lineTotal' => $i->line_total, 'batchNumber' => $i->batch_number, 'expiryDate' => $i->expiry_date?->toDateString(),
            ])->values(),
        ];
    }

    public static function usage(StockUsage $u, bool $forEmployee = false): array
    {
        return array_filter([
            'id' => $u->id,
            'kind' => $u->kind,
            'product' => ['id' => $u->product_id, 'name' => $u->product?->name, 'unit' => $u->product?->amount_unit],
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
