<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use LogicException;

/**
 * Append-only audit trail. Updates and deletes are refused here and, on MySQL,
 * by database triggers.
 */
class ActivityLog extends Model
{
    use HasUuids;

    public const UPDATED_AT = null;

    protected $table = 'activity_log';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'before' => 'array',
            'after' => 'array',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('activity_log is immutable.'));
        static::deleting(fn () => throw new LogicException('activity_log is immutable.'));
    }
}
