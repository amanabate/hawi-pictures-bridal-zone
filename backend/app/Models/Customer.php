<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A client of the studio (phone is unique). Bookings link to it by customer_id. */
class Customer extends Model
{
    protected $fillable = ['full_name', 'phone', 'telegram_username', 'email', 'notes', 'created_by'];

    public function bookings(): HasMany
    {
        return $this->hasMany(Booking::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
