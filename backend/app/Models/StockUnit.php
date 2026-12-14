<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Suggested units of measurement (Pieces, Bottles, Kilograms…). Products store their unit as text (products.amount_unit). */
class StockUnit extends Model
{
    protected $fillable = ['name', 'abbreviation', 'allows_decimals', 'is_active'];

    protected function casts(): array
    {
        return ['allows_decimals' => 'boolean', 'is_active' => 'boolean'];
    }
}
