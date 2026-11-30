<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A day the studio is closed to customer bookings. */
class ClosedDate extends Model
{
    protected $primaryKey = 'date';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = ['date', 'reason', 'closed_by'];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d'];
    }
}
