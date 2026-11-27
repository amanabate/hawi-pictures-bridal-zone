<?php

namespace App\Services;

use App\Models\ActivityLog;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Request;

/**
 * Writes the insert-only audit trail shown in the admin Activity Log.
 */
class ActivityLogger
{
    /**
     * @param  string  $action  machine code, e.g. BOOKING_CONFIRMED
     * @param  string  $title  label shown in the admin UI, e.g. "Booking Confirmed"
     * @param  string  $category  packages | gallery | bookings | system
     */
    public function log(
        string $action,
        string $title,
        string $category,
        string $entity,
        string $entityId,
        string $details,
        ?array $before = null,
        ?array $after = null,
        ?string $actorName = null,
    ): ActivityLog {
        $user = Auth::user();

        return ActivityLog::create([
            'actor_id' => $user?->id,
            'actor_name' => $actorName ?? ($user ? $user->roleLabel() : 'System'),
            'action' => $action,
            'title' => $title,
            'category' => $category,
            'entity' => $entity,
            'entity_id' => $entityId,
            'details' => $details,
            'before' => $before,
            'after' => $after,
            'ip_address' => Request::ip(),
        ]);
    }
}
