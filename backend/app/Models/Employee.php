<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Employee extends Model
{
    public const ROLES = ['camera_man', 'makeup_artist', 'receptionist', 'cleaner', 'stock_manager'];

    public const ROLE_LABELS = [
        'camera_man' => 'Camera Man',
        'makeup_artist' => 'Makeup Artist',
        'receptionist' => 'Receptionist',
        'cleaner' => 'Cleaner',
        'stock_manager' => 'Stock Manager',
    ];

    public const STATUSES = ['active', 'inactive', 'suspended'];

    /** Jobs that are assigned to bookings (they get "My Assigned" / "My Bookings"). */
    public const ASSIGNABLE_ROLES = ['camera_man', 'makeup_artist'];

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

    public function assignments(): HasMany
    {
        return $this->hasMany(BookingAssignment::class);
    }

    public function isAssignable(): bool
    {
        return in_array($this->role, self::ASSIGNABLE_ROLES, true);
    }

    /**
     * Login role for a job: receptionists work with customers, bookings and payments; stock managers run
     * Stock Management; everyone else is staff (own work, notifications and salary).
     */
    public static function userRoleFor(string $role): string
    {
        return match ($role) {
            'receptionist' => User::ROLE_RECEPTIONIST,
            'stock_manager' => User::ROLE_STOCK_MANAGER,
            default => User::ROLE_STAFF,
        };
    }

    public function roleLabel(): string
    {
        return self::ROLE_LABELS[$this->role] ?? $this->role;
    }
}
