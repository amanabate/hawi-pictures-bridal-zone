<?php

namespace App\Services;

use App\Models\Booking;
use App\Models\SiteSetting;
use App\Support\StudioClock;

/**
 * Daily "tomorrow's appointments" reminders: to the desk (owner and receptionists) and to each
 * employee working on one of them. Sent once per day, however often it runs.
 */
class AppointmentReminders
{
    public const LAST_RUN_KEY = 'appointment_reminders_last_date';

    public function __construct(private readonly StudioNotifier $notifier) {}

    public function run(): int
    {
        $tomorrow = StudioClock::now()->addDay()->toDateString();
        if (SiteSetting::get(self::LAST_RUN_KEY) === $tomorrow) {
            return 0;
        }
        SiteSetting::put(self::LAST_RUN_KEY, $tomorrow);

        $bookings = Booking::active()->whereDate('event_date', $tomorrow)->orderBy('period')->get();
        if ($bookings->isEmpty()) {
            return 0;
        }

        $sent = $this->notifier->send(
            $this->notifier->bookingDesk(), 'appointment_reminder', 'Tomorrow’s appointments',
            sprintf('%d booking%s tomorrow: %s.', $bookings->count(), $bookings->count() === 1 ? '' : 's',
                $bookings->map(fn (Booking $b) => "{$b->customer_name} ({$b->booking_code}, ".str_replace('_', ' ', $b->period).')')->implode('; '))
        );
        foreach ($bookings as $b) {
            $sent += $this->notifier->send(
                $this->notifier->assignedUsers($b), 'appointment_reminder', 'Reminder: appointment tomorrow',
                sprintf('%s · %s%s.', StudioNotifier::bookingLine($b), $b->time_of_day ?: str_replace('_', ' ', $b->period), $b->venue ? ' · '.$b->venue : ''),
                StudioNotifier::bookingExtra($b)
            );
        }

        return $sent;
    }
}
