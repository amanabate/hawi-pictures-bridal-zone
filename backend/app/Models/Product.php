<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A stocked product. `quantity` is never edited directly: StockService changes it together with a
 * stock_movements row, under a row lock.
 */
class Product extends Model
{
    protected $fillable = ['sku', 'name', 'category_id', 'unit_id', 'description', 'purchase_price', 'selling_price', 'min_stock', 'supplier_id', 'expiry_date', 'status', 'created_by'];

    protected function casts(): array
    {
        return [
            'purchase_price' => 'float',
            'selling_price' => 'float',
            'quantity' => 'float',
            'min_stock' => 'float',
            'expiry_date' => 'date:Y-m-d',
        ];
    }

    public function category(): BelongsTo
    {
        return $this->belongsTo(ProductCategory::class, 'category_id');
    }

    public function unit(): BelongsTo
    {
        return $this->belongsTo(StockUnit::class, 'unit_id');
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function movements(): HasMany
    {
        return $this->hasMany(StockMovement::class);
    }

    /** out_of_stock (0) · low_stock (≤ minimum) · in_stock */
    public function stockStatus(): string
    {
        return match (true) {
            $this->quantity <= 0 => 'out_of_stock',
            $this->quantity <= $this->min_stock => 'low_stock',
            default => 'in_stock',
        };
    }

    public function scopeStockStatus(Builder $q, string $status): Builder
    {
        return match ($status) {
            'out_of_stock' => $q->where('quantity', '<=', 0),
            'low_stock' => $q->where('quantity', '>', 0)->whereColumn('quantity', '<=', 'min_stock'),
            'in_stock' => $q->whereColumn('quantity', '>', 'min_stock')->where('quantity', '>', 0),
            default => $q,
        };
    }
}
