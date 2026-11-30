<?php

namespace App\Services;

use App\Support\StudioClock;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * The 15-minute housekeeping run: expire stale holds, then alert the owner on
 * Telegram when anything expired or is waiting on a reminder.
 */
class HoldExpiry
{
    public function __construct(private readonly BookingService $bookings) {}

    public function run(): array
    {
        $result = $this->bookings->expireStale();

        $token = config('hawi.telegram.bot_token');
        $chatId = config('hawi.telegram.owner_chat_id');
        $holdHours = (int) config('hawi.booking.hold_hours', 48);
        if ($token && $chatId && ($result['expiredCount'] > 0 || $result['remindersDue'] > 0)) {
            try {
                Http::timeout(10)->post("https://api.telegram.org/bot{$token}/sendMessage", [
                    'chat_id' => $chatId,
                    'parse_mode' => 'Markdown',
                    'text' => "🔔 *Hawi Studio Booking Notice*\n\n"
                        ."• Expired holds ({$holdHours}h): {$result['expiredCount']}\n"
                        ."• Pending reminders due (>24h): {$result['remindersDue']}\n"
                        .'• Timestamp: '.StudioClock::now()->format('Y-m-d H:i'),
                ])->throw();
            } catch (Throwable $e) {
                Log::warning('Telegram owner alert failed', ['error' => $e->getMessage()]);
            }
        }

        return $result;
    }
}
