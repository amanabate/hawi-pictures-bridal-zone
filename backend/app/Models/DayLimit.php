<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Booking limit for one date, overriding the studio-wide daily limit. */
class DayLimit extends Model
{
    protected $primaryKey = 'date';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['date', 'max_bookings', 'set_by'];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d', 'max_bookings' => 'integer'];
    }
}
