<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Finance expense ledger (money spent). One row per source record, so nothing is counted twice. */
class Expense extends Model
{
    public const CATEGORY_LABELS = ['stock_purchase' => 'Stock purchases'];

    protected $fillable = ['category', 'description', 'amount', 'expense_date', 'payment_method', 'source_type', 'source_id', 'created_by'];

    protected function casts(): array
    {
        return ['amount' => 'float', 'expense_date' => 'date:Y-m-d'];
    }
}
