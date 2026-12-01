<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\PushSubscription;
use App\Services\PushNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

/** Devices that turned on alerts: every login receives push for its own notifications (new bookings, salary, stock…). */
class PushSubscriptionController extends Controller
{
    /** VAPID public key the browser needs to subscribe; null while push is not configured. */
    public function key(PushNotifier $push): JsonResponse
    {
        return response()->json(['success' => true, 'data' => [
            'enabled' => $push->isConfigured(),
            'publicKey' => $push->publicKey(),
        ]]);
    }

    /** Save (or move to the signed-in user) a browser's PushSubscription.toJSON(). */
    public function store(Request $request, PushNotifier $push): JsonResponse
    {
        $this->ensureConfigured($push);

        $data = $request->validate([
            'endpoint' => ['required', 'url:https', 'max:2048'],
            'keys.p256dh' => ['required', 'string', 'max:255'],
            'keys.auth' => ['required', 'string', 'max:255'],
            'contentEncoding' => ['nullable', 'in:aes128gcm,aesgcm'],
        ]);

        PushSubscription::updateOrCreate(
            ['endpoint_hash' => PushSubscription::hashEndpoint($data['endpoint'])],
            [
                'user_id' => $request->user()->id,
                'endpoint' => $data['endpoint'],
                'public_key' => $data['keys']['p256dh'],
                'auth_token' => $data['keys']['auth'],
                'content_encoding' => $data['contentEncoding'] ?? 'aes128gcm',
                'user_agent' => Str::limit((string) $request->userAgent(), 250, ''),
            ]
        );

        return response()->json(['success' => true, 'data' => ['subscribed' => true]]);
    }

    /** Forget this device. Only the owner of a subscription can remove it. */
    public function destroy(Request $request): JsonResponse
    {
        $data = $request->validate(['endpoint' => ['required', 'string', 'max:2048']]);

        $request->user()->pushSubscriptions()
            ->where('endpoint_hash', PushSubscription::hashEndpoint($data['endpoint']))
            ->delete();

        return response()->json(['success' => true, 'data' => ['subscribed' => false]]);
    }

    /** Send a real push through the push service to the signed-in user's devices. */
    public function test(Request $request, PushNotifier $push): JsonResponse
    {
        $this->ensureConfigured($push);

        $user = $request->user();
        if (! $user->pushSubscriptions()->exists()) {
            throw new ApiException('PUSH_NOT_SUBSCRIBED', 'Turn on notifications on this device first.', 400);
        }

        $delivered = $push->sendTest($user);
        if ($delivered === 0) {
            throw new ApiException('PUSH_DELIVERY_FAILED', 'The push service did not accept the test notification. Turn notifications off and on again.', 502);
        }

        return response()->json(['success' => true, 'data' => ['delivered' => $delivered]]);
    }

    private function ensureConfigured(PushNotifier $push): void
    {
        if (! $push->isConfigured()) {
            throw new ApiException('PUSH_NOT_CONFIGURED', 'Push notifications are not set up on the server yet (missing VAPID keys).', 503);
        }
    }
}
