<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class StockPurchase extends Model
{
    protected $fillable = ['reference', 'supplier_id', 'purchase_date', 'total_cost', 'payment_method', 'notes', 'request_id', 'created_by'];

    protected function casts(): array
    {
        return ['purchase_date' => 'date:Y-m-d', 'total_cost' => 'float'];
    }

    public function items(): HasMany
    {
        return $this->hasMany(StockPurchaseItem::class, 'purchase_id');
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
