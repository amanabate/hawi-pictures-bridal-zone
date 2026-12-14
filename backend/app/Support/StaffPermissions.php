<?php

namespace App\Support;

use App\Exceptions\ApiException;
use App\Models\SiteSetting;
use App\Models\User;

/**
 * Switches the owner controls in Settings → Staff permissions.
 * receptionist_can_record_payments: receptionists may record customer payments and refunds (default on,
 * which keeps how the studio already worked; the owner can turn it off).
 */
class StaffPermissions
{
    public const KEY = 'staff_permissions';

    public const DEFAULTS = ['receptionist_can_record_payments' => true];

    public static function all(): array
    {
        return array_merge(self::DEFAULTS, array_intersect_key((array) SiteSetting::get(self::KEY, []), self::DEFAULTS));
    }

    public static function canRecordPayments(User $user): bool
    {
        return $user->isOwner() || ($user->role === User::ROLE_RECEPTIONIST && self::all()['receptionist_can_record_payments']);
    }

    public static function assertCanRecordPayments(User $user): void
    {
        if (! self::canRecordPayments($user)) {
            throw new ApiException('PAYMENTS_NOT_AUTHORIZED', 'The studio owner has not authorized your account to record customer payments.', 403, 'errors.forbidden');
        }
    }
}
