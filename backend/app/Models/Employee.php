<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Employee extends Model
{
    public const ROLES = ['camera_man', 'makeup_artist', 'receptionist', 'cleaner'];

    public const ROLE_LABELS = [
        'camera_man' => 'Camera Man',
        'makeup_artist' => 'Makeup Artist',
        'receptionist' => 'Receptionist',
        'cleaner' => 'Cleaner',
    ];

    public const STATUSES = ['active', 'inactive', 'suspended'];

    protected $fillable = ['employee_code', 'user_id', 'full_name', 'phone', 'email', 'role', 'status', 'start_date', 'created_by'];

    protected function casts(): array
    {
        return ['start_date' => 'date:Y-m-d'];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function salaryRates(): HasMany
    {
        return $this->hasMany(EmployeeSalaryRate::class);
    }

    public function salaryMonths(): HasMany
    {
        return $this->hasMany(EmployeeSalaryMonth::class);
    }

    public function roleLabel(): string
    {
        return self::ROLE_LABELS[$this->role] ?? $this->role;
    }
}
