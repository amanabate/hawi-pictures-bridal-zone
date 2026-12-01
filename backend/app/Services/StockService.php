<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Booking;
use App\Models\BookingAssignment;
use App\Models\Customer;
use App\Models\Employee;
use App\Models\Expense;
use App\Models\Product;
use App\Models\ProductCategory;
use App\Models\SiteSetting;
use App\Models\StockAlert;
use App\Models\StockMovement;
use App\Models\StockPurchase;
use App\Models\StockUnit;
use App\Models\StockUsage;
use App\Models\StockUsageReason;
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
     * New product: name, category, unit, purchase price, opening quantity and an optional description.
     *
     * @param  array{name: string, categoryId: int, unitId: int, purchasePrice: float|int|string, initialQuantity?: float|int|string, description?: ?string}  $d
     */
    public function createProduct(array $d, User $user): Product
    {
        $category = $this->activeCategory($d['categoryId']);
        $unit = $this->activeUnit($d['unitId']);
        $initial = $this->quantity($d['initialQuantity'] ?? 0, $unit, allowZero: true);
        $name = trim($d['name']);
        $this->assertNameFree($name, $category->id);

        $product = DB::transaction(function () use ($d, $user, $category, $unit, $initial, $name) {
            $product = Product::create([
                'name' => $name,
                'category_id' => $category->id,
                'unit_id' => $unit->id,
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
            sprintf('%s added in %s with %s %s at %s Birr each.', $product->name, $category->name, $this->fmt($initial), $unit->name, number_format($product->purchase_price, 2)));

        return $product->fresh(['category', 'unit']);
    }

    /**
     * Edits name, category, unit, purchase price, description or status.
     * The quantity is never edited here: use a purchase, usage or stock correction.
     */
    public function updateProduct(Product $product, array $d, User $user): Product
    {
        $before = $product->only(['name', 'category_id', 'unit_id', 'purchase_price', 'description', 'status']);
        if (array_key_exists('categoryId', $d)) {
            $product->category_id = $this->activeCategory($d['categoryId'])->id;
        }
        if (array_key_exists('unitId', $d)) {
            $unit = $this->activeUnit($d['unitId']);
            if (! $unit->allows_decimals && floor($product->quantity) != $product->quantity) {
                throw new ApiException('INVALID_QUANTITY', "{$unit->name} are counted in whole numbers, but {$this->fmt($product->quantity)} is in stock.", 400, 'validation.invalid_amount');
            }
            $product->unit_id = $unit->id;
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
            $this->evaluateStockAlerts($product->fresh('unit'));
        });

        $after = $product->only(array_keys($before));
        $changed = array_keys(array_filter($after, fn ($v, $k) => (string) $v !== (string) $before[$k], ARRAY_FILTER_USE_BOTH));
        if ($changed) {
            $this->logger->log('PRODUCT_UPDATED', 'Product Updated', 'system', 'products', (string) $product->id,
                sprintf('%s: changed %s.', $product->name, str_replace('_', ' ', implode(', ', $changed))),
                array_intersect_key($before, array_flip($changed)), array_intersect_key($after, array_flip($changed)));
        }

        return $product->fresh(['category', 'unit']);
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
     * @param  array{purchaseDate: string, reference?: ?string, paymentMethod?: ?string, notes?: ?string, requestId?: ?string,
     *     items: array<array{productId: int, quantity: float|string, unitCost: float|string, batchNumber?: ?string, expiryDate?: ?string}>}  $d
     */
    public function recordPurchase(array $d, User $user): StockPurchase
    {
        if (! empty($d['requestId']) && ($existing = StockPurchase::where('request_id', $d['requestId'])->first())) {
            return $existing->load(['items.product.unit', 'creator']);
        }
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
                $products = Product::with('unit')->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
                $lines = collect($d['items'])->map(function ($item) use ($products) {
                    $product = $products->get((int) $item['productId']);
                    if (! $product || $product->status !== 'active') {
                        throw new ApiException('PRODUCT_INACTIVE', 'Stock can only be bought for active products.', 400, 'validation.invalid_input');
                    }
                    $qty = $this->quantity($item['quantity'], $product->unit);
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
                return $existing->load(['items.product.unit', 'creator']);
            }
            throw $e;
        }

        return $purchase->load(['items.product.unit', 'creator']);
    }

    // ------------------------------------------------------------------ usage

    /**
     * Products consumed. The owner's entries lower stock at once; an employee's report waits for approval
     * (employees never change stock directly) and is always recorded against their own employee profile.
     *
     * @return Collection<int, StockUsage>
     */
    public function recordUsage(array $d, User $user, bool $selfReport): Collection
    {
        if (! empty($d['requestId']) && ($done = StockUsage::where('request_id', $d['requestId'])->get())->isNotEmpty()) {
            return $done->load(['product.unit', 'employee', 'booking', 'customer', 'reason', 'reporter', 'approver']);
        }
        $this->assertNotFuture($d['usageDate']);
        $reason = StockUsageReason::find($d['reasonId'] ?? null);
        if (! $reason || ! $reason->is_active) {
            throw new ApiException('REASON_INVALID', 'Choose an active usage reason.', 400, 'validation.invalid_input');
        }

        if ($selfReport) {
            $employee = $user->employee;
            if (! $employee || $employee->status !== 'active') {
                throw new ApiException('FORBIDDEN', 'Only employees can report stock they used.', 403, 'errors.forbidden');
            }
        } else {
            $employee = ! empty($d['employeeId']) ? Employee::find($d['employeeId']) : null;
            if (! empty($d['employeeId']) && ! $employee) {
                throw new ApiException('EMPLOYEE_NOT_FOUND', 'That employee does not exist.', 400, 'validation.invalid_input');
            }
        }
        [$customer, $booking] = $this->serviceRecipient($d, $user, $selfReport, $employee);
        if ($reason->requires_customer) {
            if (! $employee) {
                throw new ApiException('EMPLOYEE_REQUIRED', "Choose the employee who used the products for {$reason->name}.", 400, 'validation.missing_fields');
            }
            if (! $customer) {
                throw new ApiException('CUSTOMER_REQUIRED', "Choose the bride/customer who received the {$reason->name}.", 400, 'validation.missing_fields');
            }
        }
        $ids = collect($d['items'])->pluck('productId')->map(fn ($id) => (int) $id);
        if ($ids->duplicates()->isNotEmpty()) {
            throw new ApiException('DUPLICATE_LINE', 'Each product can appear once per report; add the quantities together.', 400, 'validation.invalid_input');
        }

        $usages = DB::transaction(function () use ($d, $user, $selfReport, $employee, $ids, $reason, $customer, $booking) {
            $products = Product::with('unit')->whereIn('id', $ids)->orderBy('id')->lockForUpdate()->get()->keyBy('id');
            $rows = collect();
            foreach ($d['items'] as $item) {
                $product = $products->get((int) $item['productId']);
                if (! $product || $product->status !== 'active') {
                    throw new ApiException('PRODUCT_INACTIVE', 'Usage can only be recorded for active products.', 400, 'validation.invalid_input');
                }
                $qty = $this->quantity($item['quantity'], $product->unit);
                $usage = StockUsage::create([
                    'product_id' => $product->id,
                    'quantity' => $qty,
                    'employee_id' => $employee?->id,
                    'booking_id' => $booking?->id,
                    'customer_id' => $customer?->id,
                    // names as they were today, so history reads the same if they are renamed later
                    'employee_name' => $employee?->full_name,
                    'customer_name' => $customer?->full_name,
                    'reason_id' => $reason->id,
                    'usage_date' => $d['usageDate'],
                    'notes' => $this->text($d['notes'] ?? null),
                    'status' => $selfReport ? 'pending' : 'approved',
                    'reported_by' => $user->id,
                    'approved_by' => $selfReport ? null : $user->id,
                    'approved_at' => $selfReport ? null : now(),
                    'unit_cost' => $selfReport ? null : $product->purchase_price,
                    'request_id' => $d['requestId'] ?? null,
                ]);
                $usage->setRelation('reason', $reason);
                if (! $selfReport) {
                    $this->applyUsage($usage, $product, $user);
                }
                $rows->push($usage);
            }

            $summary = $rows->map(fn ($u) => $this->fmt($u->quantity).' × '.$products->get($u->product_id)->name)->implode(', ');
            $this->logger->log($selfReport ? 'STOCK_USAGE_REPORTED' : 'STOCK_USAGE', $selfReport ? 'Stock Usage Reported' : 'Stock Usage Recorded', 'system', 'stock_usages',
                (string) $rows->first()->id, sprintf('%s (%s%s): %s%s.', $employee?->full_name ?? $user->name, $reason->name, $customer ? " for {$customer->full_name}" : '', $summary, $selfReport ? ' — waiting for approval' : ''),
                actorName: $selfReport ? $employee->full_name : null);

            if ($selfReport) {
                $this->notifier->send($this->notifier->stockTeam(), 'stock_usage_reported', 'Stock usage to review',
                    sprintf('%s (%s) reported using %s (%s%s).', $employee->full_name, $employee->roleLabel(), $summary, $reason->name, $customer ? " for {$customer->full_name}" : ''),
                    ['usageIds' => $rows->pluck('id')->all()]);
            }

            return $rows;
        });

        return $usages->each->load(['product.unit', 'employee', 'booking', 'customer', 'reason', 'reporter', 'approver']);
    }

    /**
     * The bride/customer (and booking) a usage is for, from IDs only (never typed names).
     *  - choosing a booking brings its customer; a booking and a customer must belong together;
     *  - employees reporting their own usage may only name a booking they are assigned to
     *    (receptionists may name any booking).
     *
     * @return array{0: ?Customer, 1: ?Booking}
     */
    private function serviceRecipient(array $d, User $user, bool $selfReport, ?Employee $employee): array
    {
        $booking = null;
        if (! empty($d['bookingId'])) {
            $ref = trim((string) $d['bookingId']);
            $booking = Booking::where('id', $ref)->orWhere('booking_code', strtoupper($ref))->first()
                ?? throw new ApiException('BOOKING_NOT_FOUND', "No booking found for {$ref}.", 400, 'validation.invalid_input');
            if ($selfReport && $user->role === User::ROLE_STAFF
                && ! BookingAssignment::where('booking_id', $booking->id)->where('employee_id', $employee?->id)->exists()) {
                throw new ApiException('BOOKING_NOT_YOURS', 'You can only report usage for bookings you are assigned to.', 403, 'errors.forbidden');
            }
        }

        $customer = null;
        $customerAllowed = ! ($selfReport && $user->role === User::ROLE_STAFF); // staff name the customer through their booking
        if ($customerAllowed && ! empty($d['customerId'])) {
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

    /** Owner approves an employee's report: stock goes down now (refused if there is not enough). */
    public function approveUsage(StockUsage $usage, User $user): StockUsage
    {
        return DB::transaction(function () use ($usage, $user) {
            $locked = StockUsage::whereKey($usage->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== 'pending') {
                throw new ApiException('USAGE_NOT_PENDING', "This report was already {$locked->status}.", 409, 'errors.invalid_action');
            }
            $product = Product::with('unit')->whereKey($locked->product_id)->lockForUpdate()->firstOrFail();
            $locked->fill(['status' => 'approved', 'approved_by' => $user->id, 'approved_at' => now(), 'unit_cost' => $product->purchase_price])->save();
            $this->applyUsage($locked, $product, $user);
            $this->notifyReporter($locked, 'Stock usage approved', sprintf('Your report of %s × %s was approved.', $this->fmt($locked->quantity), $product->name));

            return $locked->load(['product.unit', 'employee', 'booking', 'customer', 'reason', 'reporter', 'approver']);
        });
    }

    public function rejectUsage(StockUsage $usage, string $reason, User $user): StockUsage
    {
        return DB::transaction(function () use ($usage, $reason, $user) {
            $locked = StockUsage::whereKey($usage->id)->lockForUpdate()->firstOrFail();
            if ($locked->status !== 'pending') {
                throw new ApiException('USAGE_NOT_PENDING', "This report was already {$locked->status}.", 409, 'errors.invalid_action');
            }
            $locked->fill(['status' => 'rejected', 'approved_by' => $user->id, 'approved_at' => now(), 'rejection_reason' => trim($reason)])->save();
            $name = $locked->product->name;
            $this->logger->log('STOCK_USAGE_REJECTED', 'Stock Usage Rejected', 'system', 'stock_usages', (string) $locked->id,
                sprintf('%s × %s reported by %s: rejected (%s).', $this->fmt($locked->quantity), $name, $locked->employee?->full_name ?? 'unknown', trim($reason)));
            $this->notifyReporter($locked, 'Stock usage not approved', sprintf('Your report of %s × %s was not approved: %s', $this->fmt($locked->quantity), $name, trim($reason)));

            return $locked->load(['product.unit', 'employee', 'booking', 'customer', 'reason', 'reporter', 'approver']);
        });
    }

    // ------------------------------------------------------------------ adjustments and reversals

    /** Stock corrections and what each one does. */
    public const ADJUSTMENT_TYPES = [
        'increase' => ['adjustment', 'Positive adjustment'],
        'decrease' => ['adjustment', 'Negative adjustment'],
        'count' => ['adjustment', 'Stock count correction'],
        'damaged' => ['damaged', 'Damaged'],
        'wasted' => ['wasted', 'Wasted'],
        'lost' => ['lost', 'Lost'],
        'expired' => ['expired', 'Expired'],
        'return' => ['return', 'Returned to the seller'],
    ];

    /**
     * Stock correction. Always has a reason, a date (today or earlier) and a responsible employee
     * (the one chosen, or the person recording it when they are an employee).
     *  - increase / decrease: change by `quantity`;
     *  - count: set to the physically counted `countedQuantity`;
     *  - damaged, wasted, lost, expired, return: `quantity` taken out of stock.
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
            $locked = Product::with('unit')->whereKey($product->id)->lockForUpdate()->firstOrFail();
            if ($d['type'] === 'count') {
                if (! isset($d['countedQuantity']) || $d['countedQuantity'] === '') {
                    throw new ApiException('INVALID_QUANTITY', 'Enter the counted quantity.', 400, 'validation.invalid_amount');
                }
                $counted = $this->quantity($d['countedQuantity'], $locked->unit, allowZero: true);
                $change = round($counted - $locked->quantity, 3);
                $description = "{$label}: {$this->fmt($counted)} counted, {$this->fmt($locked->quantity)} on record. {$reason}";
            } else {
                $qty = $this->quantity($d['quantity'] ?? 0, $locked->unit);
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

            return $movement->load(['product.unit', 'product.category', 'user', 'employee']);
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
            $product->low_stock_threshold = $threshold === null ? null : $this->quantity($threshold, $product->unit, allowZero: true, wholeOnly: false);
            $product->save();
            $this->evaluateStockAlerts($product->fresh('unit'));
        });
        $this->logger->log('STOCK_THRESHOLD_UPDATED', 'Low-Stock Level Updated', 'system', 'products', (string) $product->id,
            sprintf('%s: low-stock level %s → %s.', $product->name, $before === null ? 'studio default' : $this->fmt($before), $threshold === null ? 'studio default' : $this->fmt($threshold)));

        return $product->fresh(['category', 'unit']);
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
        if (trim($reason) === '') {
            throw new ApiException('REASON_REQUIRED', 'Give a reason for the reversal.', 400, 'validation.reason_required');
        }

        return DB::transaction(function () use ($movement, $reason, $user) {
            $locked = Product::with('unit')->whereKey($movement->product_id)->lockForUpdate()->firstOrFail();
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

            return $reversal->load(['product.unit', 'user']);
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
            $this->openAlert($product, 'low_stock', sprintf('%s is running low: %s %s left (alert level %s).', $product->name, $this->fmt($product->quantity), $product->unit?->name ?? '', $this->fmt($product->alertThreshold())));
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
        Product::with('unit')->whereNotNull('expiry_date')->get()->each(function (Product $p) use ($today, $days, &$opened) {
            $expiry = CarbonImmutable::parse($p->expiry_date->toDateString());
            $inStock = $p->status === 'active' && $p->quantity > 0;
            if ($inStock && $expiry->lessThan($today)) {
                $this->resolveAlerts($p, ['expiring']);
                $opened += (int) $this->openAlert($p, 'expired', sprintf('%s expired on %s (%s %s in stock). Record it as expired or check the date.', $p->name, $expiry->toDateString(), $this->fmt($p->quantity), $p->unit?->name));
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
        Product::with('unit')->get()->each(fn (Product $p) => $this->evaluateStockAlerts($p));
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
                sprintf('Only %s %s of %s in stock; %s cannot be taken out.', $this->fmt($before), $locked->unit?->name ?? 'units', $locked->name, $this->fmt(abs($change))),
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

    private function applyUsage(StockUsage $usage, Product $locked, User $user): void
    {
        $who = ($usage->employee_name ? " by {$usage->employee_name}" : '').($usage->customer_name ? " for {$usage->customer_name}" : '');
        $this->move($locked, $usage->movementType(), -$usage->quantity,
            sprintf('%s%s%s', $usage->reason?->name ?? 'Usage', $who, $usage->notes ? ": {$usage->notes}" : ''), $user,
            ['unit_cost' => $locked->purchase_price, 'source_type' => 'stock_usage', 'source_id' => $usage->id, 'employee_id' => $usage->employee_id,
                'employee_name' => $usage->employee_name, 'booking_id' => $usage->booking_id, 'customer_id' => $usage->customer_id,
                'customer_name' => $usage->customer_name, 'movement_date' => $usage->usage_date->toDateString()]);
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

    private function notifyReporter(StockUsage $usage, string $title, string $body): void
    {
        if ($usage->reporter && $usage->reported_by !== $usage->approved_by) {
            $this->notifier->send($usage->reporter, 'stock_usage_reviewed', $title, $body, ['usageIds' => [$usage->id]]);
        }
    }

    /** Positive quantity, whole numbers unless the unit allows decimals (kg, L). */
    private function quantity(mixed $value, StockUnit $unit, bool $allowZero = false, bool $wholeOnly = true): float
    {
        $q = round((float) $value, 3);
        if (! is_numeric($value) || $q < 0 || (! $allowZero && $q <= 0)) {
            throw new ApiException('INVALID_QUANTITY', 'Enter a quantity greater than zero.', 400, 'validation.invalid_amount');
        }
        if ($wholeOnly && ! $unit->allows_decimals && floor($q) != $q) {
            throw new ApiException('INVALID_QUANTITY', "{$unit->name} are counted in whole numbers.", 400, 'validation.invalid_amount');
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

    private function activeUnit(mixed $id): StockUnit
    {
        $u = StockUnit::find($id);
        if (! $u || ! $u->is_active) {
            throw new ApiException('UNIT_INVALID', 'Choose an active unit of measurement.', 400, 'validation.invalid_input');
        }

        return $u;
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
