<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EmployeeInvitation extends Model
{
    protected $fillable = [
        'invitee_name', 'phone', 'email', 'role', 'proposed_salary', 'token_hash', 'token_encrypted', 'status',
        'expires_at', 'accepted_at', 'revoked_at', 'send_count', 'last_sent_at', 'employee_id', 'created_by',
    ];

    protected $hidden = ['token_hash', 'token_encrypted'];

    protected function casts(): array
    {
        return [
            'proposed_salary' => 'float',
            'expires_at' => 'datetime',
            'accepted_at' => 'datetime',
            'revoked_at' => 'datetime',
            'last_sent_at' => 'datetime',
            'token_encrypted' => 'encrypted',
        ];
    }

    /** pending / accepted / revoked as stored, or "expired" for a pending link past its expiry. */
    public function effectiveStatus(): string
    {
        return $this->status === 'pending' && $this->expires_at->isPast() ? 'expired' : $this->status;
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }
}
