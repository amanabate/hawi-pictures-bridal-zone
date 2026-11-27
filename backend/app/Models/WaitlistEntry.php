<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class WaitlistEntry extends Model
{
    use HasUuids;

    protected $table = 'waitlist';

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
        return ['preferred_date' => 'date:Y-m-d'];
    }
}
