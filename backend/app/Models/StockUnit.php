<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** Unit of measurement (Pieces, Bottles, Kilograms…). Decimal quantities only where allows_decimals. */
class StockUnit extends Model
{
    protected $fillable = ['name', 'abbreviation', 'allows_decimals', 'is_active'];

    protected function casts(): array
    {
        return ['allows_decimals' => 'boolean', 'is_active' => 'boolean'];
    }

    public function products(): HasMany
    {
        return $this->hasMany(Product::class, 'unit_id');
    }
}
