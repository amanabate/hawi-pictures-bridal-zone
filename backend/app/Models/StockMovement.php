<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

/** Insert-only stock history. Mistakes are corrected with an adjustment or reversal, never by editing. */
class StockMovement extends Model
{
    public const TYPES = ['initial', 'purchase', 'usage', 'distribution', 'employee_return', 'return', 'damaged', 'wasted', 'lost', 'expired', 'adjustment', 'reversal'];

    public const UPDATED_AT = null;

    protected $fillable = ['product_id', 'type', 'quantity_before', 'quantity_change', 'quantity_after', 'unit_cost', 'source_type', 'source_id', 'description', 'movement_date', 'user_id', 'employee_id', 'booking_id', 'customer_id', 'employee_name', 'customer_name'];

    protected function casts(): array
    {
        return ['quantity_before' => 'float', 'quantity_change' => 'float', 'quantity_after' => 'float', 'unit_cost' => 'float', 'movement_date' => 'date:Y-m-d'];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('Stock history cannot be edited.'));
        static::deleting(fn () => throw new LogicException('Stock history cannot be deleted.'));
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function booking(): BelongsTo
    {
        return $this->belongsTo(Booking::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }
}
