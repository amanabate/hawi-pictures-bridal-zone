<?php

namespace App\Services;

use App\Models\Booking;
use App\Models\Employee;
use App\Models\User;
use App\Notifications\StudioNotification;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;

/**
 * In-app notifications (the Notifications page of every login), plus a push alert to the
 * person's devices when they turned push on. Rows are written in the caller's transaction;
 * push goes out only after it commits.
 */
class StudioNotifier
{
    public function __construct(private readonly PushNotifier $push) {}

    /**
     * @param  iterable<User>|User  $users
     */
    /**
     * @param  bool  $push  false when the event already has its own push alert (new customer bookings)
     */
    public function send(iterable|User $users, string $kind, string $title, string $body, array $extra = [], bool $push = true): int
    {
        $recipients = collect($users instanceof User ? [$users] : $users)
            ->filter(fn ($u) => $u instanceof User && $u->is_active)
            ->unique('id')
            ->values();
        if ($recipients->isEmpty()) {
            return 0;
        }

        Notification::sendNow($recipients, new StudioNotification($kind, $title, $body, $extra));

        if (! $push) {
            return $recipients->count();
        }
        $ids = $recipients->pluck('id')->all();
        DB::afterCommit(fn () => $this->push->notifyUsers($ids, $title, $body, $kind.'-'.($extra['bookingId'] ?? $extra['assignmentId'] ?? uniqid())));

        return $recipients->count();
    }

    /** Owner and receptionist logins (the people who run bookings), optionally without the one who acted. */
    public function bookingDesk(?User $except = null): Collection
    {
        return User::where('is_active', true)
            ->whereIn('role', [User::ROLE_OWNER, User::ROLE_RECEPTIONIST])
            ->when($except, fn ($q) => $q->whereKeyNot($except->id))
            ->get();
    }

    /** Owner logins (the Admin). */
    public function owners(?User $except = null): Collection
    {
        return User::where('is_active', true)->where('role', User::ROLE_OWNER)
            ->when($except, fn ($q) => $q->whereKeyNot($except->id))->get();
    }

    /** Who looks after stock: the owner(s) and every active stock manager. */
    public function stockTeam(): Collection
    {
        return User::where('is_active', true)->whereIn('role', [User::ROLE_OWNER, User::ROLE_STOCK_MANAGER])->get();
    }

    /** Logins of the employees working on a booking. */
    public function assignedUsers(Booking $booking): Collection
    {
        return User::whereIn('id', Employee::whereIn('id', $booking->assignments()->pluck('employee_id'))->whereNotNull('user_id')->pluck('user_id'))->get();
    }

    /** Short booking line used in notification text: "Hanna Girma · HAWI-2026-0004 · 2026-12-15". */
    public static function bookingLine(Booking $booking): string
    {
        return sprintf('%s · %s · %s', $booking->customer_name, $booking->booking_code, $booking->event_date->toDateString());
    }

    public static function bookingExtra(Booking $booking, array $more = []): array
    {
        return ['bookingId' => $booking->id, 'bookingCode' => $booking->booking_code] + $more;
    }
}
