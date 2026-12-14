<?php

namespace App\Notifications;

use Illuminate\Notifications\Notification;

/**
 * In-app notification (database channel). `kind` drives the icon/filter in the UI, e.g.
 * assignment_new, assignment_completed, booking_rescheduled, booking_cancelled, new_booking,
 * customer_updated, appointment_reminder, announcement, instruction, schedule_reminder.
 */
class StudioNotification extends Notification
{
    public function __construct(
        public readonly string $kind,
        public readonly string $title,
        public readonly string $body,
        public readonly array $extra = [],
    ) {}

    public function via(object $notifiable): array
    {
        return ['database'];
    }

    public function databaseType(object $notifiable): string
    {
        return $this->kind;
    }

    public function toArray(object $notifiable): array
    {
        return ['kind' => $this->kind, 'title' => $this->title, 'body' => $this->body] + $this->extra;
    }
}
