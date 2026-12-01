<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/**
 * A usage reason (Makeup Service, Cleaning, Damaged…), managed by the owner and stock managers.
 * movement_type says how stock leaves: usage, damaged, wasted, lost or expired.
 * requires_customer: a service reason (makeup, hair, photography) needs the employee and the bride/customer.
 */
class StockUsageReason extends Model
{
    public const MOVEMENT_TYPES = ['usage', 'damaged', 'wasted', 'lost', 'expired'];

    protected $fillable = ['name', 'movement_type', 'requires_customer', 'is_active', 'sort_order'];

    protected function casts(): array
    {
        return ['is_active' => 'boolean', 'requires_customer' => 'boolean'];
    }
}
