<?php

namespace App\Models;

use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable;

    public const ROLE_OWNER = 'owner';
    public const ROLE_RECEPTIONIST = 'receptionist';
    public const ROLE_STAFF = 'staff';
    public const ROLE_STOCK_MANAGER = 'stock_manager';

    /** Labels the admin UI uses for each role. */
    public const ROLE_LABELS = [
        self::ROLE_OWNER => 'Studio Owner',
        self::ROLE_RECEPTIONIST => 'Receptionist',
        self::ROLE_STAFF => 'Staff',
        self::ROLE_STOCK_MANAGER => 'Stock Manager',
    ];

    protected $fillable = ['name', 'username', 'email', 'phone', 'role', 'is_active', 'password'];

    protected $hidden = ['password', 'remember_token'];

    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
        ];
    }

    public function pushSubscriptions(): HasMany
    {
        return $this->hasMany(PushSubscription::class);
    }

    /** The employee profile behind this login (none for the owner and the built-in accounts). */
    public function employee(): HasOne
    {
        return $this->hasOne(Employee::class);
    }

    public function isOwner(): bool
    {
        return $this->role === self::ROLE_OWNER;
    }

    public function hasRole(string ...$roles): bool
    {
        return in_array($this->role, $roles, true);
    }

    public function roleLabel(): string
    {
        return self::ROLE_LABELS[$this->role] ?? 'Staff';
    }

    /** Public profile shape returned to the admin UI. */
    public function toAdminArray(): array
    {
        return [
            'id' => (string) $this->id,
            'username' => $this->username,
            'name' => $this->name,
            'email' => $this->email,
            'phone' => $this->phone,
            'role' => $this->role,
            'roleLabel' => $this->roleLabel(),
            // Job inside the studio (camera_man, makeup_artist, receptionist, cleaner, stock_manager) when the login belongs to an employee.
            'employeeRole' => $this->employee?->role,
            'employeeRoleLabel' => $this->employee?->roleLabel(),
            'employeeCode' => $this->employee?->employee_code,
        ];
    }
}
