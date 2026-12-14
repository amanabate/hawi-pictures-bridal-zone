<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Booking extends Model
{
    use HasUuids;

    public const STATUSES = ['pending', 'confirmed', 'completed', 'rejected', 'cancelled', 'expired'];

    /** Statuses that hold a slot on the calendar. */
    public const ACTIVE_STATUSES = ['pending', 'confirmed'];

    public const PERIODS = ['morning', 'afternoon', 'evening', 'full_day'];

    protected $guarded = [];

    /**
     * New rows get UUIDs, but records migrated from the old app keep their
     * original ids (e.g. "HAWI-2026-9142"), so any non-empty id is routable.
     */
    protected function isValidUniqueId($value): bool
    {
        return is_string($value) && $value !== '' && strlen($value) <= 64;
    }

    protected function casts(): array
    {
        return [
            'event_date' => 'date:Y-m-d',
            'phone_only' => 'boolean',
            'package_price_snapshot' => 'float',
            'deposit_amount_snapshot' => 'float',
            'hold_expires_at' => 'datetime',
            'notified_at' => 'datetime',
            'assigned_staff_names' => 'array',
        ];
    }

    public function package(): BelongsTo
    {
        return $this->belongsTo(Package::class)->withTrashed();
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }

    public function assignments(): HasMany
    {
        return $this->hasMany(BookingAssignment::class);
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(Customer::class);
    }

    /** Every booking belongs to a customer record (matched by phone; created on first booking). */
    protected static function booted(): void
    {
        static::saving(function (Booking $booking) {
            if (! $booking->customer_id && $booking->phone) {
                $booking->customer_id = Customer::firstOrCreate(
                    ['phone' => $booking->phone],
                    ['full_name' => $booking->customer_name, 'telegram_username' => $booking->telegram_username, 'created_by' => $booking->created_by]
                )->id;
            }
        });
    }

    /** Cancelled, rejected or expired: no work happens on it. */
    public function isClosed(): bool
    {
        return in_array($this->status, ['cancelled', 'rejected', 'expired'], true);
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->whereIn('status', self::ACTIVE_STATUSES);
    }

    /**
     * Map a UI label ("Morning (8:00 AM - 12:00 PM)", "Full Day (All Day & Evening)",
     * "3 Full Days (VIP Extended)") to a period. Full-day labels are checked first
     * because they can mention "Evening".
     */
    public static function periodFromLabel(?string $label): string
    {
        $label = strtolower((string) $label);
        if ($label === '' || str_contains($label, 'full day') || str_contains($label, 'days')) {
            return 'full_day';
        }
        foreach (['morning', 'afternoon', 'evening'] as $period) {
            if (str_contains($label, $period)) {
                return $period;
            }
        }

        return 'full_day';
    }
}
