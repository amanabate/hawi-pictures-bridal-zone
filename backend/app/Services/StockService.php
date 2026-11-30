<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Booking;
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
use App\Models\Supplier;
use App\Models\User;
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
 *   - alerts (low, out of stock) are re-checked after the change, one open alert per condition.
 *
 * Purchases also write one Finance expense (unique per purchase). Usage is not an expense: the money
 * was spent when the stock was bought; usage only lowers inventory value.
 */
class StockService
{
    public const EXPIRY_DAYS_KEY = 'stock_expiry_alert_days';

    public const EXPIRY_DAYS_DEFAULT = 30;

    public function __construct(
        private readonly ActivityLogger $logger,
        private readonly StudioNotifier $notifier,
    ) {}

    // ------------------------------------------------------------------ products

    public function createProduct(array $d, User $user): Product
    {
        $category = $this->activeCategory($d['categoryId']);
        $unit = $this->activeUnit($d['unitId']);
        $initial = $this->quantity($d['initialQuantity'] ?? 0, $unit, allowZero: true);
        $sku = strtoupper(trim((string) ($d['sku'] ?? '')));
        if ($sku !== '' && Product::where('sku', $sku)->exists()) {
            throw new ApiException('SKU_TAKEN', "Another product already uses the code {$sku}.", 409, 'validation.duplicate');
        }

        $product = DB::transaction(function () use ($d, $user, $category, $unit, $initial, $sku) {
            $product = Product::create([
                'sku' => $sku !== '' ? $sku : $this->nextSku(),
                'name' => trim($d['name']),
                'category_id' => $category->id,
                'unit_id' => $unit->id,
                'description' => $this->text($d['description'] ?? null),
                'purchase_price' => round((float) ($d['purchasePrice'] ?? 0), 2),
                'selling_price' => isset($d['sellingPrice']) && $d['sellingPrice'] !== '' ? round((float) $d['sellingPrice'], 2) : null,
                'min_stock' => $this->quantity($d['minStock'] ?? 0, $unit, allowZero: true),
                'supplier_id' => $this->activeSupplier($d['supplierId'] ?? null)?->id,
                'expiry_date' => $d['expiryDate'] ?? null,
                'status' => 'active',
                'created_by' => $user->id,
            ]);
            if ($initial > 0) {
                $locked = Product::whereKey($product->id)->lockForUpdate()->first();
                $this->move($locked, 'initial', $initial, 'Opening stock when the product was registered', $user);
            }

            return $product;
        });

        $this->logger->log('PRODUCT_CREATED', 'Product Added', 'system', 'products', (string) $product->id,
            sprintf('%s (%s) added in %s with %s %s.', $product->name, $product->sku, $category->name, $this->fmt($initial), $unit->name));

        return $product->fresh(['category', 'unit', 'supplier']);
    }

    /** Edits product details. The quantity is never edited here: use a purchase, usage or adjustment. */
    public function updateProduct(Product $product, array $d, User $user): Product
    {
        $before = $product->only(['name', 'sku', 'category_id', 'unit_id', 'purchase_price', 'selling_price', 'min_stock', 'supplier_id', 'expiry_date', 'status']);
        $unit = array_key_exists('unitId', $d) ? $this->activeUnit($d['unitId']) : $product->unit;
        if (array_key_exists('sku', $d)) {
            $sku = strtoupper(trim((string) $d['sku']));
            if ($sku === '' || Product::where('sku', $sku)->whereKeyNot($product->id)->exists()) {
                throw new ApiException('SKU_TAKEN', $sku === '' ? 'The product code cannot be empty.' : "Another product already uses the code {$sku}.", 409, 'validation.duplicate');
            }
            $product->sku = $sku;
        }

        $map = [
            'name' => fn ($v) => trim($v),
            'categoryId' => fn ($v) => ['category_id', $this->activeCategory($v)->id],
            'unitId' => fn ($v) => ['unit_id', $unit->id],
            'description' => fn ($v) => $this->text($v),
            'purchasePrice' => fn ($v) => ['purchase_price', round((float) $v, 2)],
            'sellingPrice' => fn ($v) => ['selling_price', $v === null || $v === '' ? null : round((float) $v, 2)],
            'minStock' => fn ($v) => ['min_stock', $this->quantity($v, $unit, allowZero: true)],
            'supplierId' => fn ($v) => ['supplier_id', $this->activeSupplier($v)?->id],
            'expiryDate' => fn ($v) => ['expiry_date', $v ?: null],
            'status' => fn ($v) => $v,
        ];
        foreach ($map as $key => $convert) {
            if (array_key_exists($key, $d)) {
                $value = $convert($d[$key]);
                [$column, $value] = is_array($value) ? $value : [match ($key) { 'name' => 'name', 'description' => 'description', 'status' => 'status' }, $value];
                $product->{$column} = $value;
            }
        }

        DB::transaction(function () use ($product) {
            $product->save();
            $this->evaluateStockAlerts($product->fresh());
        });

        $after = $product->only(array_keys($before));
        $changed = array_keys(array_filter($after, fn ($v, $k) => (string) $v !== (string) $before[$k], ARRAY_FILTER_USE_BOTH));
        if ($changed) {
            $this->logger->log('PRODUCT_UPDATED', 'Product Updated', 'system', 'products', (string) $product->id,
                sprintf('%s (%s): changed %s.', $product->name, $product->sku, str_replace('_', ' ', implode(', ', $changed))),
                array_intersect_key($before, array_flip($changed)), array_intersect_key($after, array_flip($changed)));
        }

        return $product->fresh(['category', 'unit', 'supplier']);
    }

    // ------------------------------------------------------------------ purchases

    /**
     * One invoice with one or more products. Raises stock, keeps the latest unit cost per product and
     * records the Finance expense once. Sending the same requestId again returns the first purchase.
     *
     * @param  array{supplierId?: ?int, purchaseDate: string, reference?: ?string, paymentMethod?: ?string, notes?: ?string, requestId?: ?string,
     *     items: array<array{productId: int, quantity: float|string, unitCost: float|string, batchNumber?: ?string, expiryDate?: ?string}>}  $d
     */
    public function recordPurchase(array $d, User $user): StockPurchase
    {
        if (! empty($d['requestId']) && ($existing = StockPurchase::where('request_id', $d['requestId'])->first())) {
            return $existing->load(['items.product.unit', 'supplier', 'creator']);
        }
        $this->assertNotFuture($d['purchaseDate']);
        $supplier = $this->activeSupplier($d['supplierId'] ?? null);
        $reference = $this->text($d['reference'] ?? null);
        if ($reference && $supplier && StockPurchase::where('supplier_id', $supplier->id)->whereRaw('LOWER(reference) = ?', [mb_strtolower($reference)])->exists()) {
            throw new ApiException('DUPLICATE_INVOICE', "Invoice {$reference} from {$supplier->name} is already recorded.", 409, 'validation.duplicate');
        }

        $ids = collect($d['items'])->pluck('productId')->map(fn ($id) => (int) $id);
        if ($ids->duplicates()->isNotEmpty()) {
            throw new ApiException('DUPLICATE_LINE', 'Each product can appear once per invoice; add the quantities together.', 400, 'validation.invalid_input');
        }

        try {
            $purchase = DB::transaction(function () use ($d, $user, $supplier, $reference, $ids) {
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
                    'supplier_id' => $supplier?->id,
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
                    if (! $product->supplier_id && $purchase->supplier_id) {
                        $product->supplier_id = $purchase->supplier_id;
                    }
                    $this->move($product, 'purchase', $line['qty'], sprintf('Purchase%s%s', $reference ? " {$reference}" : '', $purchase->supplier_id ? ' from '.$supplier->name : ''), $user,
                        ['unit_cost' => $line['cost'], 'source_type' => 'stock_purchase', 'source_id' => $purchase->id]);
                }

                // Finance: the money spent, recorded once for this purchase.
                Expense::create([
                    'category' => 'stock_purchase',
                    'description' => sprintf('Stock purchase%s%s (%d item%s)', $reference ? " {$reference}" : '', $supplier ? ' · '.$supplier->name : '', $lines->count(), $lines->count() === 1 ? '' : 's'),
                    'amount' => $purchase->total_cost,
                    'expense_date' => $purchase->purchase_date->toDateString(),
                    'payment_method' => $purchase->payment_method,
                    'source_type' => 'stock_purchase',
                    'source_id' => $purchase->id,
                    'created_by' => $user->id,
                ]);

                $this->logger->log('STOCK_PURCHASE', 'Stock Purchase Recorded', 'system', 'stock_purchases', (string) $purchase->id,
                    sprintf('%s Birr%s%s: %s.', number_format($purchase->total_cost, 2), $reference ? " · invoice {$reference}" : '', $supplier ? " · {$supplier->name}" : '',
                        $lines->map(fn ($l) => $this->fmt($l['qty']).' × '.$l['product']->name)->implode(', ')));

                return $purchase;
            });
        } catch (UniqueConstraintViolationException $e) {
            // The same form arrived twice at the same moment: the first one won.
            if (! empty($d['requestId']) && ($existing = StockPurchase::where('request_id', $d['requestId'])->first())) {
                return $existing->load(['items.product.unit', 'supplier', 'creator']);
            }
            throw $e;
        }

        return $purchase->load(['items.product.unit', 'supplier', 'creator']);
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
            return $done->load(['product.unit', 'employee', 'reporter', 'approver']);
        }
        $this->assertNotFuture($d['usageDate']);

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
        // Related booking: its id or its booking code (HAWI-2026-0001).
        if (! empty($d['bookingId'])) {
            $ref = trim((string) $d['bookingId']);
            $d['bookingId'] = Booking::where('id', $ref)->orWhere('booking_code', strtoupper($ref))->value('id')
                ?? throw new ApiException('BOOKING_NOT_FOUND', "No booking found for {$ref}.", 400, 'validation.invalid_input');
        }
        $ids = collect($d['items'])->pluck('productId')->map(fn ($id) => (int) $id);
        if ($ids->duplicates()->isNotEmpty()) {
            throw new ApiException('DUPLICATE_LINE', 'Each product can appear once per report; add the quantities together.', 400, 'validation.invalid_input');
        }

        $usages = DB::transaction(function () use ($d, $user, $selfReport, $employee, $ids) {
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
                    'booking_id' => $d['bookingId'] ?? null,
                    'reason' => $d['reason'],
                    'usage_date' => $d['usageDate'],
                    'notes' => $this->text($d['notes'] ?? null),
                    'status' => $selfReport ? 'pending' : 'approved',
                    'reported_by' => $user->id,
                    'approved_by' => $selfReport ? null : $user->id,
                    'approved_at' => $selfReport ? null : now(),
                    'unit_cost' => $selfReport ? null : $product->purchase_price,
                    'request_id' => $d['requestId'] ?? null,
                ]);
                if (! $selfReport) {
                    $this->applyUsage($usage, $product, $user);
                }
                $rows->push($usage);
            }

            $summary = $rows->map(fn ($u) => $this->fmt($u->quantity).' × '.$products->get($u->product_id)->name)->implode(', ');
            $this->logger->log($selfReport ? 'STOCK_USAGE_REPORTED' : 'STOCK_USAGE', $selfReport ? 'Stock Usage Reported' : 'Stock Usage Recorded', 'system', 'stock_usages',
                (string) $rows->first()->id, sprintf('%s (%s): %s%s.', $employee?->full_name ?? $user->name, StockUsage::REASON_LABELS[$d['reason']], $summary, $selfReport ? ' — waiting for approval' : ''),
                actorName: $selfReport ? $employee->full_name : null);

            if ($selfReport) {
                $this->notifier->send($this->notifier->owners(), 'stock_usage_reported', 'Stock usage to review',
                    sprintf('%s (%s) reported using %s (%s).', $employee->full_name, $employee->roleLabel(), $summary, StockUsage::REASON_LABELS[$d['reason']]),
                    ['usageIds' => $rows->pluck('id')->all()]);
            }

            return $rows;
        });

        return $usages->each->load(['product.unit', 'employee', 'reporter', 'approver']);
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

            return $locked->load(['product.unit', 'employee', 'reporter', 'approver']);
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

            return $locked->load(['product.unit', 'employee', 'reporter', 'approver']);
        });
    }

    // ------------------------------------------------------------------ adjustments and reversals

    /**
     * Stock correction with a reason:
     *  - adjustment: set to the counted quantity (`countedQuantity`) or change by a signed `quantity`;
     *  - return (to the supplier), damaged, expired: `quantity` taken out of stock.
     */
    public function adjust(Product $product, array $d, User $user): StockMovement
    {
        $reason = trim((string) ($d['reason'] ?? ''));
        if ($reason === '') {
            throw new ApiException('REASON_REQUIRED', 'Give a reason for the stock correction.', 400, 'validation.reason_required');
        }

        return DB::transaction(function () use ($product, $d, $user, $reason) {
            $locked = Product::with('unit')->whereKey($product->id)->lockForUpdate()->firstOrFail();
            $type = $d['type'];
            if ($type === 'adjustment' && array_key_exists('countedQuantity', $d) && $d['countedQuantity'] !== null) {
                $counted = $this->quantity($d['countedQuantity'], $locked->unit, allowZero: true);
                $change = round($counted - $locked->quantity, 3);
                $description = "Stock count: {$this->fmt($counted)} counted. {$reason}";
            } else {
                $raw = (float) ($d['quantity'] ?? 0);
                $qty = $this->quantity(abs($raw), $locked->unit);
                $change = $type === 'adjustment' ? ($raw < 0 ? -$qty : $qty) : -$qty;
                $description = ['adjustment' => 'Manual adjustment', 'return' => 'Returned to supplier', 'damaged' => 'Damaged', 'expired' => 'Expired'][$type].": {$reason}";
            }
            if ($change == 0.0) {
                throw new ApiException('NOTHING_CHANGED', 'The counted quantity is the same as the stock on record.', 400, 'validation.invalid_input');
            }
            $movement = $this->move($locked, $type, $change, $description, $user);
            $this->logger->log('STOCK_'.strtoupper($type), 'Stock '.ucfirst($type), 'system', 'products', (string) $locked->id,
                sprintf('%s (%s): %s%s → %s. %s', $locked->name, $locked->sku, $change > 0 ? '+' : '', $this->fmt($change), $this->fmt($movement->quantity_after), $reason));

            return $movement->load(['product.unit', 'user']);
        });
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
                ['unit_cost' => $movement->unit_cost, 'source_type' => 'stock_movement', 'source_id' => $movement->id]);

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

    /** Low / out of stock: opens an alert (and notifies the owner) only when the condition starts. */
    public function evaluateStockAlerts(Product $product): void
    {
        $status = $product->status === 'active' ? $product->stockStatus() : 'inactive';
        $unit = $product->unit?->name ?? '';

        if ($status === 'out_of_stock') {
            $this->openAlert($product, 'out_of_stock', "{$product->name} is out of stock.");
        } else {
            $this->resolveAlerts($product, ['out_of_stock']);
        }
        if ($status === 'low_stock' && $product->min_stock > 0) {
            $this->openAlert($product, 'low_stock', sprintf('%s is low: %s %s left (minimum %s).', $product->name, $this->fmt($product->quantity), $unit, $this->fmt($product->min_stock)));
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
        return max(1, (int) SiteSetting::get(self::EXPIRY_DAYS_KEY, self::EXPIRY_DAYS_DEFAULT));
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
            'user_id' => $user->id,
            'employee_id' => $ctx['employee_id'] ?? null,
        ]);
        $this->evaluateStockAlerts($locked);

        return $movement;
    }

    private function applyUsage(StockUsage $usage, Product $locked, User $user): void
    {
        $who = $usage->employee ? " by {$usage->employee->full_name}" : '';
        $this->move($locked, $usage->movementType(), -$usage->quantity,
            sprintf('%s%s%s', StockUsage::REASON_LABELS[$usage->reason], $who, $usage->notes ? ": {$usage->notes}" : ''), $user,
            ['unit_cost' => $locked->purchase_price, 'source_type' => 'stock_usage', 'source_id' => $usage->id, 'employee_id' => $usage->employee_id]);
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
        $this->notifier->send($this->notifier->owners(), 'stock_'.$type, $titles[$type], $message, ['productId' => $product->id]);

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
    private function quantity(mixed $value, StockUnit $unit, bool $allowZero = false): float
    {
        $q = round((float) $value, 3);
        if (! is_numeric($value) || $q < 0 || (! $allowZero && $q <= 0)) {
            throw new ApiException('INVALID_QUANTITY', 'Enter a quantity greater than zero.', 400, 'validation.invalid_amount');
        }
        if (! $unit->allows_decimals && floor($q) != $q) {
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

    private function activeSupplier(mixed $id): ?Supplier
    {
        if ($id === null || $id === '') {
            return null;
        }
        $s = Supplier::find($id);
        if (! $s || ! $s->is_active) {
            throw new ApiException('SUPPLIER_INVALID', 'Choose an active supplier.', 400, 'validation.invalid_input');
        }

        return $s;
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

    /** PRD-0001, PRD-0002… (same sequence table as booking and employee codes). */
    private function nextSku(): string
    {
        DB::table('sequences')->insertOrIgnore(['name' => 'product_sku', 'value' => 0]);
        $value = (int) DB::table('sequences')->where('name', 'product_sku')->lockForUpdate()->value('value');
        do {
            $value++;
            $sku = sprintf('PRD-%04d', $value);
        } while (Product::where('sku', $sku)->exists());
        DB::table('sequences')->where('name', 'product_sku')->update(['value' => $value]);

        return $sku;
    }
}
