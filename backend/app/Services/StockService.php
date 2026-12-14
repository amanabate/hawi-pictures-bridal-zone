<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Booking;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\Expense;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\SiteSetting;
use App\Models\StockAlert;
use App\Models\StockMovement;
use App\Models\StockPurchase;
use App\Models\StockPurchaseItem;
use App\Models\StockUsage;
use App\Models\StockReturn;
use App\Models\User;
use App\Support\StockSettings;
use App\Support\StudioClock;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Every change to stock goes through here:
 *
 *   - the product row is locked (SELECT … FOR UPDATE) inside a transaction, so two operations at the
 *     same moment are applied one after the other and never read a stale quantity;
 *   - the quantity and a stock_movements row (before, change, after, who, why) are written together;
 *   - stock can never go below zero;
 *   - the out-of-stock alert is re-checked after the change (one open alert per condition).
 *
 * Purchases also write one Finance expense (unique per purchase). Usage is not an expense: the money
 * was spent when the stock was bought; usage only lowers inventory value.
 */
class StockService
{
    public function __construct(
        private readonly ActivityLogger $logger,
        private readonly StudioNotifier $notifier,
        private readonly StockSettings $settings,
    ) {}

    // ------------------------------------------------------------------ products

    /**
     * New product: name, category, unit and an optional description. Price and stock come from purchases.
     *
     * @param  array{name: string, categoryId: int, amountUnit: string, purchasePrice?: float|int|string, initialQuantity?: float|int|string, description?: ?string}  $d
     */
    public function createProduct(array $d, User $user): Product
    {
        $category = $this->activeCategory($d['categoryId']);
        $initial = (float) ($d['initialQuantity'] ?? 0);
        if ($initial < 0) {
            throw new ApiException('INVALID_QUANTITY', 'The initial quantity cannot be negative.', 400, 'validation.invalid_amount');
        }
        $name = trim($d['name']);
        $this->assertNameFree($name, $category->id);

        $product = DB::transaction(function () use ($d, $user, $category, $initial, $name) {
            $product = Product::create([
                'name' => $name,
                'category_id' => $category->id,
                'amount_unit' => trim($d['amountUnit']),
                'description' => $this->text($d['description'] ?? null),
                'purchase_price' => round((float) ($d['purchasePrice'] ?? 0), 2),
                'status' => 'active',
                'created_by' => $user->id,
            ]);
            if ($initial > 0) {
                $locked = Product::whereKey($product->id)->lockForUpdate()->first();
                $this->move($locked, 'initial', $initial, 'Opening stock when the product was registered', $user, ['employee_id' => $user->employee?->id]);
            }

            return $product;
        });

        $this->logger->log('PRODUCT_CREATED', 'Product Added', 'system', 'products', (string) $product->id,
            $initial > 0
                ? sprintf('%s added in %s with %s %s.', $product->name, $category->name, $this->fmt($initial), $product->amount_unit)
                : sprintf('%s (%s) added in %s.', $product->name, $product->amount_unit, $category->name));

        return $product->fresh(['category']);
    }

    /**
     * Edits name, category, amount/unit, purchase price, description or status.
     * The quantity is never edited here: use a purchase, usage or stock correction.
     */
    public function updateProduct(Product $product, array $d, User $user): Product
    {
        $before = $product->only(['name', 'category_id', 'amount_unit', 'purchase_price', 'description', 'status']);
        if (array_key_exists('categoryId', $d)) {
            $product->category_id = $this->activeCategory($d['categoryId'])->id;
        }
        if (array_key_exists('amountUnit', $d)) {
            $product->amount_unit = trim($d['amountUnit']);
        }
        if (array_key_exists('name', $d)) {
            $product->name = trim($d['name']);
        }
        if (array_key_exists('purchasePrice', $d)) {
            $product->purchase_price = round((float) $d['purchasePrice'], 2);
        }
        if (array_key_exists('description', $d)) {
            $product->description = $this->text($d['description']);
        }
        if (array_key_exists('status', $d)) {
            $product->status = $d['status'];
        }
        if ($product->isDirty(['name', 'category_id'])) {
            $this->assertNameFree($product->name, $product->category_id, $product->id);
        }

        DB::transaction(function () use ($product) {
            $product->save();
            $this->evaluateStockAlerts($product);
        });

        $after = $product->only(array_keys($before));
        $changed = array_keys(array_filter($after, fn ($v, $k) => (string) $v !== (string) $before[$k], ARRAY_FILTER_USE_BOTH));
        if ($changed) {
            $this->logger->log('PRODUCT_UPDATED', 'Product Updated', 'system', 'products', (string) $product->id,
                sprintf('%s: changed %s.', $product->name, str_replace('_', ' ', implode(', ', $changed))),
                array_intersect_key($before, array_flip($changed)), array_intersect_key($after, array_flip($changed)));
        }

        return $product->fresh(['category']);
    }

    /** One product name per category (case-insensitive), so the same item is not registered twice. */
    private function assertNameFree(string $name, int $categoryId, ?int $exceptId = null): void
    {
        if ($name === '') {
            throw new ApiException('NAME_REQUIRED', 'Enter the product name.', 400, 'validation.missing_fields');
        }
        $existing = Product::where('category_id', $categoryId)->whereRaw('LOWER(name) = ?', [mb_strtolower($name)])
            ->when($exceptId, fn ($q) => $q->whereKeyNot($exceptId))->first();
        if ($existing) {
            throw new ApiException('PRODUCT_EXISTS',
                $existing->status === 'active' ? "{$existing->name} is already in this category." : "{$existing->name} is already in this category (deactivated). Activate it instead.",
                409, 'validation.duplicate');
        }
    }

    // ------------------------------------------------------------------ purchases

    /**
     * One invoice with one or more products. Raises stock, keeps the latest unit cost per product and
     * records the Finance expense once. Sending the same requestId again returns the first purchase.
     *
     * @param  array{purchaseDate?: ?string, reference?: ?string, paymentMethod?: ?string, notes?: ?string, requestId?: ?string,
     *     items: array<array{productId: int, quantity: float|string, unitCost: float|string, batchNumber?: ?string, expiryDate?: ?string}>}  $d
     */
    public function recordPurchase(array $d, User $user): StockPurchase
    {
        if (! empty($d['requestId']) && ($existing = StockPurchase::where('request_id', $d['requestId'])->first())) {
            return $existing->load(['items.product', 'creator']);
        }
        $d['purchaseDate'] = ($d['purchaseDate'] ?? null) ?: StudioClock::today();
        $this->assertNotFuture($d['purchaseDate']);
        $reference = $this->text($d['reference'] ?? null);
        if ($reference && StockPurchase::whereRaw('LOWER(reference) = ?', [mb_strtolower($reference)])->exists()) {
            throw new ApiException('DUPLICATE_INVOICE', "Invoice {$reference} is already recorded.", 409, 'validation.duplicate');
        }

        $ids = collect($d['items'])->pluck('productId')->map(fn ($id) => (int) $id);
        if ($ids->duplicates()->isNotEmpty()) {
            throw new ApiException('DUPLICATE_LINE', 'Each product can appear once per invoice; add the quantities together.', 400, 'validation.invalid_input');
        }

        try {
            $purchase = DB::transaction(function () use ($d, $user, $reference, $ids) {
                $products = Product::whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
                $lines = collect($d['items'])->map(function ($item) use ($products) {
                    $product = $products->get((int) $item['productId']);
                    if (! $product || $product->status !== 'active') {
                        throw new ApiException('PRODUCT_INACTIVE', 'Stock can only be bought for active products.', 400, 'validation.invalid_input');
                    }
                    $qty = $this->quantity($item['quantity']);
                    $cost = round((float) $item['unitCost'], 2);
                    if ($cost < 0) {
                        throw new ApiException('INVALID_AMOUNT', 'The unit price cannot be negative.', 400, 'validation.invalid_amount');
                    }

                    return ['product' => $product, 'qty' => $qty, 'cost' => $cost, 'total' => round($qty * $cost, 2), 'batch' => $this->text($item['batchNumber'] ?? null), 'expiry' => $item['expiryDate'] ?? null];
                });

                $purchase = StockPurchase::create([
                    'reference' => $reference,
                    'purchase_date' => $d['purchaseDate'],
                    'total_cost' => round($lines->sum('total'), 2),
                    'payment_method' => $this->text($d['paymentMethod'] ?? null),
                    'notes' => $this->text($d['notes'] ?? null),
                    'request_id' => $d['requestId'] ?? null,
                    'created_by' => $user->id,
                ]);

                $today = StudioClock::today();
                foreach ($lines as $line) {
                    /** @var Product $product */
                    $product = $line['product'];
                    $purchase->items()->create([
                        'product_id' => $product->id, 'quantity' => $line['qty'], 'unit_cost' => $line['cost'], 'line_total' => $line['total'],
                        'batch_number' => $line['batch'], 'expiry_date' => $line['expiry'],
                    ]);
                    // Latest cost is the product's value from now on; nearest future expiry is shown on the product.
                    $product->purchase_price = $line['cost'];
                    if ($line['expiry'] && (! $product->expiry_date || $product->expiry_date->toDateString() < $today || $line['expiry'] < $product->expiry_date->toDateString())) {
                        $product->expiry_date = $line['expiry'];
                    }
                    $this->move($product, 'purchase', $line['qty'], 'Purchase'.($reference ? " {$reference}" : ''), $user,
                        ['unit_cost' => $line['cost'], 'source_type' => 'stock_purchase', 'source_id' => $purchase->id, 'movement_date' => $purchase->purchase_date->toDateString(),
                            'employee_id' => $user->employee?->id]);
                }

                // Finance: the money spent, recorded once for this purchase.
                Expense::create([
                    'category' => 'stock_purchase',
                    'description' => sprintf('Stock purchase%s (%d item%s)', $reference ? " {$reference}" : '', $lines->count(), $lines->count() === 1 ? '' : 's'),
                    'amount' => $purchase->total_cost,
                    'expense_date' => $purchase->purchase_date->toDateString(),
                    'payment_method' => $purchase->payment_method,
                    'source_type' => 'stock_purchase',
                    'source_id' => $purchase->id,
                    'created_by' => $user->id,
                ]);

                $this->logger->log('STOCK_PURCHASE', 'Stock Purchase Recorded', 'system', 'stock_purchases', (string) $purchase->id,
                    sprintf('%s Birr%s: %s.', number_format($purchase->total_cost, 2), $reference ? " · invoice {$reference}" : '',
                        $lines->map(fn ($l) => $this->fmt($l['qty']).' × '.$l['product']->name)->implode(', ')));

                return $purchase;
            });
        } catch (UniqueConstraintViolationException $e) {
            // The same form arrived twice at the same moment: the first one won.
            if (! empty($d['requestId']) && ($existing = StockPurchase::where('request_id', $d['requestId'])->first())) {
                return $existing->load(['items.product', 'creator']);
            }
            throw $e;
        }

        return $purchase->load(['items.product', 'creator']);
    }

    /**
     * Fix a purchase entered with the wrong quantity or price. The purchase line, its total and its Finance
     * expense are set to the right figures; the stock difference is recorded as an adjustment (the original
     * purchase entry stays in the history). Refused when the stock it would remove has already been given out.
     *
     * @param  array{quantity: float|string, unitCost: float|string, itemId?: ?int, reason?: ?string}  $d
     */
    public function correctPurchase(StockPurchase $purchase, array $d, User $user): StockPurchase
    {
        $items = $purchase->items()->get();
        $item = ! empty($d['itemId']) ? $items->firstWhere('id', (int) $d['itemId']) : ($items->count() === 1 ? $items->first() : null);
        if (! $item) {
            throw new ApiException('ITEM_REQUIRED', 'Choose the product line to correct.', 400, 'validation.invalid_input');
        }
        $qty = $this->quantity($d['quantity'] ?? 0);
        $cost = round((float) ($d['unitCost'] ?? -1), 2);
        if (! is_numeric($d['unitCost'] ?? null) || $cost < 0) {
            throw new ApiException('INVALID_AMOUNT', 'Enter the purchase price (0 or more).', 400, 'validation.invalid_amount');
        }
        $reversed = StockMovement::where('type', 'reversal')->where('source_type', 'stock_movement')
            ->whereIn('source_id', StockMovement::where('type', 'purchase')->where('source_type', 'stock_purchase')->where('source_id', $purchase->id)->where('product_id', $item->product_id)->select('id'))
            ->exists();
        if ($reversed) {
            throw new ApiException('NOT_EDITABLE', 'This purchase was undone in Stock History; record a new purchase instead.', 409, 'errors.invalid_action');
        }

        DB::transaction(function () use ($purchase, $item, $qty, $cost, $user, $d) {
            $product = Product::whereKey($item->product_id)->lockForUpdate()->firstOrFail();
            $line = StockPurchaseItem::whereKey($item->id)->lockForUpdate()->firstOrFail();
            $oldQty = (float) $line->quantity;
            $oldCost = (float) $line->unit_cost;
            if ($oldQty == $qty && $oldCost == $cost) {
                return;
            }
            $reason = $this->text($d['reason'] ?? null);
            $note = sprintf('Purchase #%d corrected: %s → %s %s at %s → %s Birr%s', $purchase->id, $this->fmt($oldQty), $this->fmt($qty),
                $product->amount_unit, number_format($oldCost, 2), number_format($cost, 2), $reason ? " ({$reason})" : '');

            if ($qty != $oldQty) {
                $this->move($product, 'adjustment', $qty - $oldQty, $note, $user,
                    ['unit_cost' => $cost, 'source_type' => 'stock_purchase_correction', 'source_id' => $purchase->id, 'employee_id' => $user->employee?->id]);
            }
            $line->forceFill(['quantity' => $qty, 'unit_cost' => $cost, 'line_total' => round($qty * $cost, 2)])->save();
            $purchase->forceFill(['total_cost' => round((float) $purchase->items()->sum('line_total'), 2)])->save();
            // Finance keeps one expense per purchase, now with the right amount.
            Expense::where('source_type', 'stock_purchase')->where('source_id', $purchase->id)->update(['amount' => $purchase->total_cost]);
            // The product shows the price of its latest purchase.
            $latest = StockPurchaseItem::where('product_id', $product->id)->orderByDesc('id')->value('id');
            if ($latest === $line->id) {
                $product->forceFill(['purchase_price' => $cost])->save();
            }

            $this->logger->log('STOCK_PURCHASE_CORRECTED', 'Stock Purchase Corrected', 'system', 'stock_purchases', (string) $purchase->id, $note,
                ['quantity' => $oldQty, 'unitCost' => $oldCost], ['quantity' => $qty, 'unitCost' => $cost]);
        });

        return $purchase->fresh(['items.product', 'creator']);
    }

    // ------------------------------------------------------------------ usage

    // ------------------------------------------------------------------ distribution to employees and returns

    /**
     * The stock team hands products to an employee: store stock goes down at once and the employee holds them
     * (until used or returned). No request or approval step. One form submission is saved once (requestId).
     *
     * @param  array{employeeId: int, productId: int, quantity: float|string, customerId?: ?int, bookingId?: ?string, notes?: ?string, requestId?: ?string}  $d
     */
    public function distribute(array $d, User $user): StockUsage
    {
        if (! empty($d['requestId']) && ($done = StockUsage::where('request_id', $d['requestId'])->first())) {
            return $done->load(['employee', 'booking', 'customer', 'reporter']);
        }
        $employee = Employee::find($d['employeeId'] ?? null);
        if (! $employee || $employee->status !== 'active') {
            throw new ApiException('EMPLOYEE_INVALID', 'Choose an active employee to give the products to.', 400, 'validation.invalid_input');
        }
        [$customer, $booking] = $this->recipient($d);

        try {
            return DB::transaction(function () use ($d, $user, $employee, $customer, $booking) {
                $product = Product::whereKey($d['productId'] ?? null)->lockForUpdate()->first();
                if (! $product || $product->status !== 'active') {
                    throw new ApiException('PRODUCT_INACTIVE', 'Choose an active product.', 400, 'validation.invalid_input');
                }
                $qty = $this->quantity($d['quantity'] ?? 0);
                $today = StudioClock::today();
                $notes = $this->text($d['notes'] ?? null);

                $row = StockUsage::create([
                    'kind' => 'distribution',
                    'product_id' => $product->id,
                    'quantity' => $qty,
                    'employee_id' => $employee->id,
                    'employee_name' => $employee->full_name,
                    'booking_id' => $booking?->id,
                    'customer_id' => $customer?->id,
                    'customer_name' => $customer?->full_name,
                    'usage_date' => $today,
                    'notes' => $notes,
                    'status' => 'approved',
                    'reported_by' => $user->id,
                    'approved_by' => $user->id,
                    'approved_at' => now(),
                    'unit_cost' => $product->purchase_price,
                    'request_id' => $d['requestId'] ?? null,
                ]);
                $this->move($product, 'distribution', -$qty,
                    sprintf('Given to %s%s%s', $employee->full_name, $customer ? " for {$customer->full_name}" : '', $notes ? ": {$notes}" : ''), $user,
                    ['unit_cost' => $product->purchase_price, 'source_type' => 'stock_usage', 'source_id' => $row->id, 'movement_date' => $today,
                        'employee_id' => $employee->id, 'employee_name' => $employee->full_name, 'booking_id' => $booking?->id,
                        'customer_id' => $customer?->id, 'customer_name' => $customer?->full_name]);
                $this->logger->log('STOCK_DISTRIBUTED', 'Stock Given to Employee', 'system', 'stock_usages', (string) $row->id,
                    sprintf('%s %s %s given to %s%s.', $this->fmt($qty), $product->amount_unit, $product->name, $employee->full_name, $customer ? " for {$customer->full_name}" : ''));

                // Notify the employee
                $this->notifyStockReceived($employee, $product, $qty, $customer, $booking);

                return $row->load(['employee', 'booking', 'customer', 'reporter']);
            });
        } catch (UniqueConstraintViolationException $e) {
            if (! empty($d['requestId']) && ($done = StockUsage::where('request_id', $d['requestId'])->first())) {
                return $done->load(['employee', 'booking', 'customer', 'reporter']);
            }
            throw $e;
        }
    }

    /**
     * Notify employee when they receive stock products.
     */
    private function notifyStockReceived(Employee $employee, Product $product, float $qty, ?Customer $customer, ?Booking $booking): void
    {
        $user = $employee->user;
        if (! $user || ! $user->is_active) {
            return;
        }

        $title = 'New products received';
        $productInfo = sprintf('%s %s %s', $this->fmt($qty), $product->amount_unit ?? '', $product->name);
        $customerInfo = $customer ? " for {$customer->full_name}" : '';
        $bookingInfo = $booking ? " (Booking {$booking->booking_code})" : '';
        
        $body = "You have received {$productInfo}{$customerInfo}{$bookingInfo}. Check 'My Stock' for details.";

        $this->notifier->send($user, 'stock_received', $title, $body, [
            'productId' => $product->id,
            'productName' => $product->name,
            'quantity' => $this->fmt($qty),
            'unit' => $product->amount_unit,
            'customerId' => $customer?->id,
            'customerName' => $customer?->full_name,
            'bookingId' => $booking?->id,
            'bookingCode' => $booking?->booking_code,
        ]);
    }

    /**
     * An employee hands products back: store stock goes up, and what they hold goes down.
     * Never more than they hold.
     *
     * @param  array{employeeId: int, productId: int, quantity: float|string, reason?: ?string, requestId?: ?string}  $d
     */
    public function recordReturn(array $d, User $user): StockReturn
    {
        if (! empty($d['requestId']) && ($done = StockReturn::where('request_id', $d['requestId'])->first())) {
            return $done->load(['employee', 'recorder']);
        }
        $employee = Employee::find($d['employeeId'] ?? null)
            ?? throw new ApiException('EMPLOYEE_INVALID', 'Choose the employee who is returning the products.', 400, 'validation.invalid_input');

        try {
            return DB::transaction(function () use ($d, $user, $employee) {
                // Every distribution and return of a product locks the product row, so "held" cannot change meanwhile.
                $product = Product::whereKey($d['productId'] ?? null)->lockForUpdate()->first()
                    ?? throw new ApiException('PRODUCT_NOT_FOUND', 'Choose a product.', 400, 'validation.invalid_input');
                $qty = $this->quantity($d['quantity'] ?? 0);
                $held = $this->heldBy($employee->id, $product->id);
                if ($qty > $held) {
                    throw new ApiException('RETURN_TOO_MUCH',
                        sprintf('%s holds only %s %s of %s.', $employee->full_name, $this->fmt($held), $product->amount_unit ?? '', $product->name), 409, 'validation.invalid_amount');
                }
                $reason = $this->text($d['reason'] ?? null);
                $today = StudioClock::today();

                $row = StockReturn::create([
                    'product_id' => $product->id,
                    'employee_id' => $employee->id,
                    'employee_name' => $employee->full_name,
                    'quantity' => $qty,
                    'unit_cost' => $product->purchase_price,
                    'reason' => $reason,
                    'return_date' => $today,
                    'request_id' => $d['requestId'] ?? null,
                    'recorded_by' => $user->id,
                ]);
                $this->move($product, 'employee_return', $qty, sprintf('Returned by %s%s', $employee->full_name, $reason ? ": {$reason}" : ''), $user,
                    ['unit_cost' => $product->purchase_price, 'source_type' => 'stock_return', 'source_id' => $row->id, 'movement_date' => $today,
                        'employee_id' => $employee->id, 'employee_name' => $employee->full_name]);
                $this->logger->log('STOCK_RETURNED', 'Stock Returned by Employee', 'system', 'stock_returns', (string) $row->id,
                    sprintf('%s returned %s %s %s.', $employee->full_name, $this->fmt($qty), $product->amount_unit, $product->name));

                return $row->load(['employee', 'recorder']);
            });
        } catch (UniqueConstraintViolationException $e) {
            if (! empty($d['requestId']) && ($done = StockReturn::where('request_id', $d['requestId'])->first())) {
                return $done->load(['employee', 'recorder']);
            }
            throw $e;
        }
    }

    /** What an employee holds of one product: everything given to them minus everything they returned. */
    public function heldBy(int $employeeId, int $productId): float
    {
        $given = (float) StockUsage::where('kind', 'distribution')->where('status', 'approved')->where('employee_id', $employeeId)->where('product_id', $productId)->sum('quantity');
        $returned = (float) StockReturn::where('employee_id', $employeeId)->where('product_id', $productId)->sum('quantity');

        return round($given - $returned, 3);
    }

    /**
     * Per employee and product: received, returned and held now (from the transactions).
     *
     * @return Collection<int, array{employeeId: int, employeeName: string, productId: int, productName: string, unit: ?string, received: float, returned: float, held: float, lastGiven: ?string}>
     */
    public function holdings(?int $employeeId = null, bool $onlyHeld = false): Collection
    {
        $given = StockUsage::where('kind', 'distribution')->where('status', 'approved')
            ->when($employeeId, fn ($q, $id) => $q->where('employee_id', $id))
            ->selectRaw('employee_id, product_id, SUM(quantity) AS qty, MAX(usage_date) AS last_date')
            ->groupBy('employee_id', 'product_id')->get();
        $returned = StockReturn::when($employeeId, fn ($q, $id) => $q->where('employee_id', $id))
            ->selectRaw('employee_id, product_id, SUM(quantity) AS qty')->groupBy('employee_id', 'product_id')->get()
            ->keyBy(fn ($r) => $r->employee_id.':'.$r->product_id);
        $products = Product::whereIn('id', $given->pluck('product_id'))->get()->keyBy('id');
        $employees = Employee::whereIn('id', $given->pluck('employee_id'))->get()->keyBy('id');

        return $given->map(function ($g) use ($returned, $products, $employees) {
            $back = (float) ($returned[$g->employee_id.':'.$g->product_id]->qty ?? 0);
            $p = $products->get($g->product_id);

            return [
                'employeeId' => (int) $g->employee_id,
                'employeeName' => $employees->get($g->employee_id)?->full_name,
                'productId' => (int) $g->product_id,
                'productName' => $p?->name,
                'unit' => $p?->amount_unit,
                'received' => round((float) $g->qty, 3),
                'returned' => round($back, 3),
                'held' => round((float) $g->qty - $back, 3),
                'lastGiven' => $g->last_date ? substr((string) $g->last_date, 0, 10) : null,
            ];
        })->filter(fn ($h) => ! $onlyHeld || $h['held'] > 0)
            ->sortBy(fn ($h) => [mb_strtolower((string) $h['employeeName']), mb_strtolower((string) $h['productName'])])->values();
    }

    /**
     * The bride/customer and booking, from IDs only: choosing a booking brings its customer,
     * and a booking and a customer must belong together.
     *
     * @return array{0: ?Customer, 1: ?Booking}
     */
    private function recipient(array $d): array
    {
        $booking = null;
        if (! empty($d['bookingId'])) {
            $ref = trim((string) $d['bookingId']);
            $booking = Booking::where('id', $ref)->orWhere('booking_code', strtoupper($ref))->first()
                ?? throw new ApiException('BOOKING_NOT_FOUND', "No booking found for {$ref}.", 400, 'validation.invalid_input');
        }
        $customer = null;
        if (! empty($d['customerId'])) {
            $customer = Customer::find($d['customerId'])
                ?? throw new ApiException('CUSTOMER_NOT_FOUND', 'That customer is not registered.', 400, 'validation.invalid_input');
        }
        if ($booking) {
            if ($customer && $booking->customer_id && $booking->customer_id !== $customer->id) {
                throw new ApiException('BOOKING_CUSTOMER_MISMATCH', "Booking {$booking->booking_code} belongs to another customer.", 400, 'validation.invalid_input');
            }
            $customer ??= $booking->customer;
        }

        return [$customer, $booking];
    }

    // ------------------------------------------------------------------ adjustments and reversals

    /** Stock adjustments and what each one does. */
    public const ADJUSTMENT_TYPES = [
        'damaged' => ['damaged', 'Damaged'],
        'wasted' => ['wasted', 'Wasted'],
        'lost' => ['lost', 'Lost'],
        'count' => ['adjustment', 'Stock count correction'],
        'increase' => ['adjustment', 'Correction (add)'],
        'decrease' => ['adjustment', 'Correction (remove)'],
    ];

    /**
     * Stock correction. Always has a reason, a date (today or earlier) and a responsible employee
     * (the one chosen, or the person recording it when they are an employee).
     *  - increase / decrease: change by `quantity`;
     *  - count: set to the physically counted `countedQuantity`;
     *  - damaged, wasted, lost: `quantity` taken out of stock.
     *
     * @param  array{type: string, quantity?: float|string, countedQuantity?: float|string, reason: string, date?: string, employeeId?: ?int}  $d
     */
    public function adjust(Product $product, array $d, User $user): StockMovement
    {
        $reason = trim((string) ($d['reason'] ?? ''));
        if ($reason === '') {
            throw new ApiException('REASON_REQUIRED', 'Give a reason for the stock correction.', 400, 'validation.reason_required');
        }
        [$movementType, $label] = self::ADJUSTMENT_TYPES[$d['type']] ?? throw new ApiException('INVALID_TYPE', 'Unknown correction.', 400, 'validation.invalid_input');
        $date = $d['date'] ?? StudioClock::today();
        $this->assertNotFuture($date);
        $employee = ! empty($d['employeeId']) ? (Employee::find($d['employeeId']) ?? throw new ApiException('EMPLOYEE_NOT_FOUND', 'That employee does not exist.', 400, 'validation.invalid_input')) : $user->employee;

        return DB::transaction(function () use ($product, $d, $user, $reason, $movementType, $label, $date, $employee) {
            $locked = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
            if ($d['type'] === 'count') {
                if (! isset($d['countedQuantity']) || $d['countedQuantity'] === '') {
                    throw new ApiException('INVALID_QUANTITY', 'Enter the counted quantity.', 400, 'validation.invalid_amount');
                }
                $counted = $this->quantity($d['countedQuantity'], allowZero: true);
                $change = round($counted - $locked->quantity, 3);
                $description = "{$label}: {$this->fmt($counted)} counted, {$this->fmt($locked->quantity)} on record. {$reason}";
            } else {
                $qty = $this->quantity($d['quantity'] ?? 0);
                $change = $d['type'] === 'increase' ? $qty : -$qty;
                $description = "{$label}: {$reason}";
            }
            if ($change == 0.0) {
                throw new ApiException('NOTHING_CHANGED', 'The counted quantity is the same as the stock on record.', 400, 'validation.invalid_amount');
            }
            $movement = $this->move($locked, $movementType, $change, $description, $user, ['movement_date' => $date, 'employee_id' => $employee?->id]);
            $this->logger->log('STOCK_'.strtoupper($d['type']), "Stock {$label}", 'system', 'products', (string) $locked->id,
                sprintf('%s: %s%s → %s on %s%s. %s', $locked->name, $change > 0 ? '+' : '', $this->fmt($change), $this->fmt($movement->quantity_after), $date,
                    $employee ? " (responsible: {$employee->full_name})" : '', $reason));

            return $movement->load(['product.category', 'user', 'employee']);
        });
    }

    /**
     * Product alert level (owner): low-stock warning at or below this quantity; null = the studio-wide level,
     * 0 = never warn about this product. Kept apart from the product form.
     */
    public function setAlertThreshold(Product $product, ?float $threshold, User $user): Product
    {
        $before = $product->low_stock_threshold;
        DB::transaction(function () use ($product, $threshold) {
            $product->low_stock_threshold = $threshold === null ? null : $this->quantity($threshold, allowZero: true);
            $product->save();
            $this->evaluateStockAlerts($product->fresh());
        });
        $this->logger->log('STOCK_THRESHOLD_UPDATED', 'Low-Stock Level Updated', 'system', 'products', (string) $product->id,
            sprintf('%s: low-stock level %s → %s.', $product->name, $before === null ? 'studio default' : $this->fmt($before), $threshold === null ? 'studio default' : $this->fmt($threshold)));

        return $product->fresh(['category']);
    }

    /**
     * Undoes a recorded movement with an opposite "reversal" movement (history is never edited).
     * A reversed purchase line also takes its cost back out of Finance expenses.
     */
    public function reverse(StockMovement $movement, string $reason, User $user): StockMovement
    {
        if (in_array($movement->type, ['initial', 'reversal'], true)) {
            throw new ApiException('NOT_REVERSIBLE', 'Opening stock and reversals cannot be reversed; use an adjustment.', 409, 'errors.invalid_action');
        }
        // What an employee holds comes from distributions and returns: correct those with a return or a new distribution.
        if ($movement->type === 'distribution') {
            throw new ApiException('NOT_REVERSIBLE', 'To take back products given to an employee, record a return.', 409, 'errors.invalid_action');
        }
        if ($movement->type === 'employee_return') {
            throw new ApiException('NOT_REVERSIBLE', 'To undo a return, give the products to the employee again (Stock Distribution).', 409, 'errors.invalid_action');
        }
        // A corrected purchase is fixed again with Edit (Stock Purchases), so the purchase, stock and Finance stay in step.
        $corrected = $movement->source_type === 'stock_purchase_correction'
            || ($movement->type === 'purchase' && StockMovement::where('source_type', 'stock_purchase_correction')->where('source_id', $movement->source_id)->where('product_id', $movement->product_id)->exists());
        if ($corrected) {
            throw new ApiException('NOT_REVERSIBLE', 'This purchase was corrected: use Edit on the purchase (Stock Purchases) to change it again.', 409, 'errors.invalid_action');
        }
        if (trim($reason) === '') {
            throw new ApiException('REASON_REQUIRED', 'Give a reason for the reversal.', 400, 'validation.reason_required');
        }

        return DB::transaction(function () use ($movement, $reason, $user) {
            $locked = Product::whereKey($movement->product_id)->lockForUpdate()->firstOrFail();
            if (StockMovement::where('source_type', 'stock_movement')->where('source_id', $movement->id)->exists()) {
                throw new ApiException('ALREADY_REVERSED', 'This movement was already reversed.', 409, 'errors.invalid_action');
            }
            $reversal = $this->move($locked, 'reversal', -$movement->quantity_change,
                sprintf('Reversal of #%d (%s): %s', $movement->id, $movement->type, trim($reason)), $user,
                ['unit_cost' => $movement->unit_cost, 'source_type' => 'stock_movement', 'source_id' => $movement->id,
                    'employee_id' => $movement->employee_id, 'employee_name' => $movement->employee_name, 'booking_id' => $movement->booking_id,
                    'customer_id' => $movement->customer_id, 'customer_name' => $movement->customer_name]);

            if ($movement->type === 'purchase' && $movement->unit_cost) {
                Expense::create([
                    'category' => 'stock_purchase',
                    'description' => sprintf('Reversal of %s × %s (purchase #%d): %s', $this->fmt($movement->quantity_change), $locked->name, $movement->source_id, trim($reason)),
                    'amount' => -round($movement->quantity_change * $movement->unit_cost, 2),
                    'expense_date' => StudioClock::today(),
                    'source_type' => 'stock_movement_reversal',
                    'source_id' => $reversal->id,
                    'created_by' => $user->id,
                ]);
            }
            $this->logger->log('STOCK_REVERSAL', 'Stock Movement Reversed', 'system', 'stock_movements', (string) $movement->id,
                sprintf('%s: reversed %s of %s (%s).', $locked->name, $movement->type, $this->fmt($movement->quantity_change), trim($reason)));

            return $reversal->load(['user']);
        });
    }

    // ------------------------------------------------------------------ alerts

    /** Low / out of stock: opens an alert (and notifies the stock team) only when the condition starts. */
    public function evaluateStockAlerts(Product $product): void
    {
        $status = $product->status === 'active' ? $product->stockStatus() : 'inactive';

        if ($status === 'out_of_stock') {
            $this->openAlert($product, 'out_of_stock', "{$product->name} is out of stock.");
        } else {
            $this->resolveAlerts($product, ['out_of_stock']);
        }
        if ($status === 'low_stock') {
            $this->openAlert($product, 'low_stock', sprintf('%s is running low: %s %s left (alert level %s).', $product->name, $this->fmt($product->quantity), $product->amount_unit ?? '', $this->fmt($product->alertThreshold())));
        } else {
            $this->resolveAlerts($product, ['low_stock']);
        }
        if ($status === 'inactive' || $product->quantity <= 0) {
            $this->resolveAlerts($product, ['expiring', 'expired']);
        }
    }

    /** Daily: products in stock that expire within the configured number of days, or already expired. */
    public function checkExpiries(): int
    {
        $days = $this->expiryAlertDays();
        $today = CarbonImmutable::parse(StudioClock::today());
        $opened = 0;
        Product::whereNotNull('expiry_date')->get()->each(function (Product $p) use ($today, $days, &$opened) {
            $expiry = CarbonImmutable::parse($p->expiry_date->toDateString());
            $inStock = $p->status === 'active' && $p->quantity > 0;
            if ($inStock && $expiry->lessThan($today)) {
                $this->resolveAlerts($p, ['expiring']);
                $opened += (int) $this->openAlert($p, 'expired', sprintf('%s expired on %s (%s %s in stock). Record it as expired or check the date.', $p->name, $expiry->toDateString(), $this->fmt($p->quantity), $p->amount_unit));
            } elseif ($inStock && $expiry->lessThanOrEqualTo($today->addDays($days))) {
                $this->resolveAlerts($p, ['expired']);
                $opened += (int) $this->openAlert($p, 'expiring', sprintf('%s expires on %s (in %d day%s).', $p->name, $expiry->toDateString(), $today->diffInDays($expiry), $today->diffInDays($expiry) === 1 ? '' : 's'));
            } else {
                $this->resolveAlerts($p, ['expiring', 'expired']);
            }
        });

        return $opened;
    }

    public function expiryAlertDays(): int
    {
        return $this->settings->expiryAlertDays();
    }

    public function lowStockThreshold(): float
    {
        return $this->settings->lowStockThreshold();
    }

    /**
     * Saves the alert settings and re-checks every product, so alerts match the new level at once.
     *
     * @param  array{lowStockThreshold?: float|int, expiryAlertDays?: int}  $d
     */
    public function saveSettings(array $d, User $user): void
    {
        if (array_key_exists('lowStockThreshold', $d)) {
            SiteSetting::put(StockSettings::LOW_KEY, round((float) $d['lowStockThreshold'], 3), $user->id);
        }
        if (array_key_exists('expiryAlertDays', $d)) {
            SiteSetting::put(StockSettings::EXPIRY_KEY, (int) $d['expiryAlertDays'], $user->id);
        }
        $this->settings->forget();
        Product::get()->each(fn (Product $p) => $this->evaluateStockAlerts($p));
        $this->checkExpiries();
        $this->logger->log('STOCK_SETTINGS_UPDATED', 'Stock Settings Updated', 'system', 'site_settings', 'stock',
            sprintf('Low stock at %s units or fewer%s; expiry warnings %d days ahead.', $this->fmt($this->lowStockThreshold()),
                $this->lowStockThreshold() > 0 ? '' : ' (off)', $this->expiryAlertDays()));
    }

    // ------------------------------------------------------------------ internals

    /**
     * The only place a quantity changes. $locked must be locked FOR UPDATE in the current transaction.
     */
    private function move(Product $locked, string $type, float $change, string $description, User $user, array $ctx = []): StockMovement
    {
        $before = round((float) $locked->quantity, 3);
        $after = round($before + $change, 3);
        if ($after < 0) {
            throw new ApiException(
                'INSUFFICIENT_STOCK',
                sprintf('Only %s %s of %s in stock; %s cannot be taken out.', $this->fmt($before), $locked->amount_unit ?? 'units', $locked->name, $this->fmt(abs($change))),
                409,
                'validation.invalid_amount'
            );
        }
        $locked->forceFill(['quantity' => $after])->save();

        $movement = StockMovement::create([
            'product_id' => $locked->id,
            'type' => $type,
            'quantity_before' => $before,
            'quantity_change' => round($change, 3),
            'quantity_after' => $after,
            'unit_cost' => $ctx['unit_cost'] ?? $locked->purchase_price,
            'source_type' => $ctx['source_type'] ?? null,
            'source_id' => $ctx['source_id'] ?? null,
            'description' => mb_substr($description, 0, 500),
            'movement_date' => $ctx['movement_date'] ?? StudioClock::today(),
            'user_id' => $user->id,
            'employee_id' => $ctx['employee_id'] ?? null,
            'employee_name' => $ctx['employee_name'] ?? (empty($ctx['employee_id']) ? null : Employee::whereKey($ctx['employee_id'])->value('full_name')),
            'booking_id' => $ctx['booking_id'] ?? null,
            'customer_id' => $ctx['customer_id'] ?? null,
            'customer_name' => $ctx['customer_name'] ?? null,
        ]);
        $this->evaluateStockAlerts($locked);

        return $movement;
    }

    /** @return bool true when a new alert was opened (and the owner notified) */
    private function openAlert(Product $product, string $type, string $message): bool
    {
        if (StockAlert::where('product_id', $product->id)->where('type', $type)->whereNull('resolved_at')->exists()) {
            return false;
        }
        try {
            StockAlert::create(['product_id' => $product->id, 'type' => $type, 'message' => $message]);
        } catch (UniqueConstraintViolationException) {
            return false; // opened by a parallel request
        }
        $titles = ['low_stock' => 'Low stock', 'out_of_stock' => 'Out of stock', 'expiring' => 'Product expiring soon', 'expired' => 'Product expired'];
        $this->notifier->send($this->notifier->stockTeam(), 'stock_'.$type, $titles[$type], $message, ['productId' => $product->id]);

        return true;
    }

    private function resolveAlerts(Product $product, array $types): void
    {
        StockAlert::where('product_id', $product->id)->whereIn('type', $types)->whereNull('resolved_at')->update(['resolved_at' => now()]);
    }

    /** A positive quantity (up to 3 decimals, so 0.5 kg or 1.5 L work). */
    private function quantity(mixed $value, bool $allowZero = false): float
    {
        $q = round((float) $value, 3);
        if (! is_numeric($value) || $q < 0 || (! $allowZero && $q <= 0)) {
            throw new ApiException('INVALID_QUANTITY', 'Enter a quantity greater than zero.', 400, 'validation.invalid_amount');
        }

        return $q;
    }

    private function activeCategory(mixed $id): ProductCategory
    {
        $c = ProductCategory::find($id);
        if (! $c || ! $c->is_active) {
            throw new ApiException('CATEGORY_INVALID', 'Choose an active category.', 400, 'validation.invalid_input');
        }

        return $c;
    }

    private function assertNotFuture(string $date): void
    {
        if ($date > StudioClock::today()) {
            throw new ApiException('DATE_IN_FUTURE', 'The date cannot be in the future.', 400, 'errors.invalidDate');
        }
    }

    private function text(?string $v): ?string
    {
        $v = trim((string) $v);

        return $v === '' ? null : $v;
    }

    /** 3 → "3", 2.5 → "2.5" */
    public function fmt(float $q): string
    {
        return rtrim(rtrim(number_format($q, 3, '.', ','), '0'), '.');
    }


}
