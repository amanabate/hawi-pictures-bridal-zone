<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StockUsage extends Model
{
    /** distribution: handed to an employee (held until used or returned); usage: older records of products used up. */
    public const KINDS = ['usage', 'distribution'];

    protected $fillable = ['kind', 'product_id', 'quantity', 'employee_id', 'booking_id', 'customer_id', 'employee_name', 'customer_name', 'reason_id', 'usage_date', 'notes', 'status', 'unit_cost', 'reported_by', 'approved_by', 'approved_at', 'rejection_reason', 'request_id'];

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

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    public function reporter(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reported_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function reason(): BelongsTo
    {
        return $this->belongsTo(StockUsageReason::class, 'reason_id');
    }

    /** Movement type for this usage, from its reason: usage, damaged, wasted, lost or expired. */
    public function movementType(): string
    {
        return $this->reason?->movement_type ?? 'usage';
    }
}
