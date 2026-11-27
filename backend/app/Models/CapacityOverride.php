<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CapacityOverride extends Model
{
    public $incrementing = false;

    protected $primaryKey = 'date';

    protected $keyType = 'string';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'max_per_day' => 'integer',
            'max_per_period' => 'integer',
        ];
    }
}
