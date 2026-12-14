<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockPurchaseItem extends Model
{
    protected $fillable = ['purchase_id', 'product_id', 'quantity', 'unit_cost', 'line_total', 'batch_number', 'expiry_date'];

    protected function casts(): array
    {
        return ['quantity' => 'float', 'unit_cost' => 'float', 'line_total' => 'float', 'expiry_date' => 'date:Y-m-d'];
    }

    public function purchase(): BelongsTo
    {
        return $this->belongsTo(StockPurchase::class, 'purchase_id');
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }
}
