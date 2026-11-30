<?php

namespace App\Services;

use App\Models\Booking;
use App\Models\PushSubscription;
use App\Models\User;
use GuzzleHttp\Client as GuzzleClient;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Log;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use Psr\Http\Client\ClientInterface;
use Throwable;

/**
 * Sends Web Push notifications to admin devices that turned on
 * "Notify me about new bookings". Failures are logged, never thrown, so a
 * push outage can't break booking submission. Subscriptions the push service
 * reports as gone (404/410) are deleted.
 */
class PushNotifier
{
    /** Roles alerted about new customer bookings (staff only see bookings assigned to them). */
    public const BOOKING_ALERT_ROLES = [User::ROLE_OWNER, User::ROLE_RECEPTIONIST];

    public function isConfigured(): bool
    {
        return filled(config('hawi.push.public_key')) && filled(config('hawi.push.private_key'));
    }

    public function publicKey(): ?string
    {
        return $this->isConfigured() ? config('hawi.push.public_key') : null;
    }

    /** Alert owner and receptionist devices about a booking a customer just submitted. */
    public function notifyNewBooking(Booking $booking): void
    {
        $subscriptions = PushSubscription::query()
            ->whereHas('user', fn ($q) => $q->where('is_active', true)->whereIn('role', self::BOOKING_ALERT_ROLES))
            ->get();

        $this->send($subscriptions, [
            'title' => 'New booking received',
            'body' => sprintf(
                '%s · %s · %s',
                $booking->customer_name,
                $booking->package_name_snapshot,
                $booking->event_date->toDateString()
            ),
            'url' => '/admin',
            'tag' => 'booking-'.$booking->booking_code,
        ]);
    }

    /** Push a short alert to these users' devices (whoever turned notifications on). */
    public function notifyUsers(array $userIds, string $title, string $body, string $tag): int
    {
        if ($userIds === []) {
            return 0;
        }

        return $this->send(PushSubscription::whereIn('user_id', $userIds)->get(), [
            'title' => $title, 'body' => $body, 'url' => '/admin', 'tag' => $tag,
        ]);
    }

    /**
     * Push a test message to one user's devices.
     *
     * @return int number of devices the push service accepted
     */
    public function sendTest(User $user): int
    {
        return $this->send($user->pushSubscriptions()->get(), [
            'title' => 'Hawi test notification',
            'body' => 'Push notifications are working on this device.',
            'url' => '/admin',
            'tag' => 'hawi-test',
        ]);
    }

    /**
     * @param  Collection<int, PushSubscription>  $subscriptions
     * @return int number of deliveries the push service accepted
     */
    protected function send(Collection $subscriptions, array $payload): int
    {
        if (! $this->isConfigured() || $subscriptions->isEmpty()) {
            return 0;
        }

        try {
            $webPush = new WebPush(['VAPID' => [
                'subject' => config('hawi.push.subject'),
                'publicKey' => config('hawi.push.public_key'),
                'privateKey' => config('hawi.push.private_key'),
            ]], ['TTL' => 86400, 'urgency' => 'high'], $this->httpClient());

            $byEndpoint = $subscriptions->keyBy('endpoint');
            $json = json_encode($payload, JSON_UNESCAPED_UNICODE);
            foreach ($subscriptions as $sub) {
                $webPush->queueNotification(new Subscription(
                    $sub->endpoint, $sub->public_key, $sub->auth_token, $sub->content_encoding
                ), $json);
            }

            $delivered = 0;
            foreach ($webPush->flush() as $report) {
                if ($report->isSuccess()) {
                    $delivered++;
                } elseif ($report->isSubscriptionExpired()) {
                    $byEndpoint->get($report->getEndpoint())?->delete();
                } else {
                    Log::warning('Web push delivery failed', ['reason' => $report->getReason()]);
                }
            }

            return $delivered;
        } catch (Throwable $e) {
            Log::warning('Web push send failed', ['error' => $e->getMessage()]);

            return 0;
        }
    }

    protected function httpClient(): ClientInterface
    {
        return new GuzzleClient(['timeout' => 10]);
    }
}
