<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class CapacityRule extends Model
{
    public $incrementing = false;

    protected $keyType = 'string';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'default_per_day' => 'integer',
            'morning_limit' => 'integer',
            'afternoon_limit' => 'integer',
            'evening_limit' => 'integer',
            'per_weekday' => 'array',
            'service_limits' => 'array',
            'expiration_hours' => 'integer',
            'telegram_templates' => 'array',
        ];
    }

    public static function current(): self
    {
        return static::findOrFail('default');
    }

    public function periodLimit(string $period): int
    {
        return match ($period) {
            'morning' => $this->morning_limit,
            'afternoon' => $this->afternoon_limit,
            'evening' => $this->evening_limit,
            default => max($this->morning_limit, $this->afternoon_limit, $this->evening_limit),
        };
    }
}
