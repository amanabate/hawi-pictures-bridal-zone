/**
 * Browser Web Push for admin "Notify me about new bookings" alerts.
 * The server (Laravel, minishlink/web-push) holds the VAPID key pair and stores
 * each device's subscription; it pushes when a customer submits a booking.
 */
import { apiRequest, ApiError } from '@/lib/api-client';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

/** VAPID public keys are base64url; PushManager wants the raw bytes. */
function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64Url.length % 4)) % 4);
  const raw = atob((base64Url + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(a: ArrayBuffer | null, b: Uint8Array): boolean {
  if (!a || a.byteLength !== b.byteLength) return false;
  const view = new Uint8Array(a);
  return view.every((byte, i) => byte === b[i]);
}

function contentEncoding(): 'aes128gcm' | 'aesgcm' {
  const supported = (PushManager as unknown as { supportedContentEncodings?: string[] }).supportedContentEncodings;
  return !supported || supported.includes('aes128gcm') ? 'aes128gcm' : 'aesgcm';
}

async function saveOnServer(sub: PushSubscription): Promise<void> {
  await apiRequest('/api/admin/push/subscriptions', {
    method: 'POST',
    body: { ...sub.toJSON(), contentEncoding: contentEncoding() },
  });
}

export async function getDeviceSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}

/**
 * Asks for permission (if needed), subscribes this browser with the server's
 * VAPID key and registers the subscription for the signed-in admin.
 */
export async function enablePush(): Promise<void> {
  const { enabled, publicKey } = await apiRequest<{ enabled: boolean; publicKey: string | null }>('/api/admin/push/key');
  if (!enabled || !publicKey) {
    throw new ApiError('Push notifications are not set up on the server yet.', 503, 'PUSH_NOT_CONFIGURED');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new ApiError(
      permission === 'denied'
        ? 'Notification permission is blocked by your browser. Allow notifications in site settings.'
        : 'Notification permission was not granted.',
      0,
      'PUSH_PERMISSION_' + permission.toUpperCase()
    );
  }

  const key = urlBase64ToUint8Array(publicKey);
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // A subscription made with an older server key can't receive pushes; replace it.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });

  try {
    await saveOnServer(sub);
  } catch (err) {
    await sub.unsubscribe().catch(() => {});
    throw err;
  }
}

/** Removes this device from the server and from the browser's push service. */
export async function disablePush(): Promise<void> {
  const sub = await getDeviceSubscription();
  if (!sub) return;
  try {
    await apiRequest('/api/admin/push/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } });
  } finally {
    await sub.unsubscribe().catch(() => {});
  }
}

/**
 * On dashboard load: re-register an existing browser subscription so the
 * server links it to whoever is signed in now. Returns whether one exists.
 */
export async function syncPushSubscription(): Promise<boolean> {
  const sub = await getDeviceSubscription();
  if (!sub || Notification.permission !== 'granted') return false;
  await saveOnServer(sub);
  return true;
}

/** Has the server send a real push to this admin's devices. */
export async function sendTestPush(): Promise<number> {
  const res = await apiRequest<{ delivered: number }>('/api/admin/push/test', { method: 'POST' });
  return res.delivered;
}
