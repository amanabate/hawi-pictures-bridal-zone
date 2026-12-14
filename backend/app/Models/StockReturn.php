<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Products an employee handed back to the store (they go back on the shelf). */
class StockReturn extends Model
{
    protected $fillable = ['product_id', 'employee_id', 'employee_name', 'quantity', 'unit_cost', 'reason', 'return_date', 'request_id', 'recorded_by'];

    protected function casts(): array
    {
        return ['quantity' => 'float', 'unit_cost' => 'float', 'return_date' => 'date:Y-m-d'];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }
}
