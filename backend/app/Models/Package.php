<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class Package extends Model
{
    use SoftDeletes;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'name' => 'array',
            'description' => 'array',
            'included_items' => 'array',
            'features' => 'array',
            'deliverables' => 'array',
            'price_birr' => 'float',
            'deposit_value' => 'float',
            'old_price' => 'float',
            'sort_order' => 'integer',
            'discount_ends_at' => 'datetime',
        ];
    }

    public function bookings(): HasMany
    {
        return $this->hasMany(Booking::class);
    }

    /**
     * Deposit owed at booking time: a percentage or fixed value when configured,
     * otherwise 30% of the package price.
     */
    public function depositAmount(): float
    {
        if ($this->deposit_type === 'percent' && $this->deposit_value) {
            return round($this->price_birr * $this->deposit_value / 100);
        }
        if ($this->deposit_value && $this->deposit_value > 0) {
            return (float) $this->deposit_value;
        }

        return round($this->price_birr * 0.3);
    }
}
