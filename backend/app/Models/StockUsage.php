<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockUsage extends Model
{
    public const REASONS = ['makeup_service', 'hair_service', 'cleaning', 'photography', 'general', 'damaged', 'expired', 'other'];

    public const REASON_LABELS = [
        'makeup_service' => 'Makeup service',
        'hair_service' => 'Hair service',
        'cleaning' => 'Cleaning',
        'photography' => 'Photography',
        'general' => 'General salon usage',
        'damaged' => 'Damaged or wasted',
        'expired' => 'Expired',
        'other' => 'Other',
    ];

    protected $fillable = ['product_id', 'quantity', 'employee_id', 'booking_id', 'reason', 'usage_date', 'notes', 'status', 'unit_cost', 'reported_by', 'approved_by', 'approved_at', 'rejection_reason', 'request_id'];

    protected function casts(): array
    {
        return ['quantity' => 'float', 'unit_cost' => 'float', 'usage_date' => 'date:Y-m-d', 'approved_at' => 'datetime'];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function booking(): BelongsTo
    {
        return $this->belongsTo(Booking::class);
    }

    public function reporter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reported_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    /** Movement type for this usage: damaged and expired products are recorded as such. */
    public function movementType(): string
    {
        return in_array($this->reason, ['damaged', 'expired'], true) ? $this->reason : 'usage';
    }
}
