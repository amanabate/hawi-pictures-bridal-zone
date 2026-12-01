<?php

namespace App\Models;

use App\Support\StockSettings;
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
    protected $fillable = ['name', 'category_id', 'unit_id', 'description', 'purchase_price', 'low_stock_threshold', 'expiry_date', 'status', 'created_by'];

    protected function casts(): array
    {
        return [
            'purchase_price' => 'float',
            'quantity' => 'float',
            'low_stock_threshold' => 'float',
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

    public function movements(): HasMany
    {
        return $this->hasMany(StockMovement::class);
    }

    /** This product's alert level: its own (set by the owner) or the studio-wide one. 0 = no low-stock alert. */
    public function alertThreshold(): float
    {
        return $this->low_stock_threshold ?? app(StockSettings::class)->lowStockThreshold();
    }

    /** out_of_stock (nothing left) · low_stock (at or below its alert level) · in_stock */
    public function stockStatus(): string
    {
        $low = $this->alertThreshold();

        return match (true) {
            $this->quantity <= 0 => 'out_of_stock',
            $low > 0 && $this->quantity <= $low => 'low_stock',
            default => 'in_stock',
        };
    }

    public function scopeStockStatus(Builder $q, string $status): Builder
    {
        $level = 'COALESCE(products.low_stock_threshold, ?)';
        $low = app(StockSettings::class)->lowStockThreshold();

        return match ($status) {
            'out_of_stock' => $q->where('quantity', '<=', 0),
            'low_stock' => $q->where('quantity', '>', 0)->whereRaw("quantity <= $level", [$low]),
            'in_stock' => $q->where('quantity', '>', 0)->whereRaw("quantity > $level", [$low]),
            default => $q,
        };
    }
}
