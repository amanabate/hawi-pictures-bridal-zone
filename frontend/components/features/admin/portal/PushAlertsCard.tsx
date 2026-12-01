import React, { useEffect, useState } from 'react';
import { BellRing, BellOff, Smartphone } from 'lucide-react';
import { disablePush, enablePush, isPushSupported, sendTestPush, syncPushSubscription } from '@/lib/push-notifications';
import { cardClass, plainButton, goldButton } from '../employees/ui';

/**
 * Phone / desktop alerts for this device (every role): notifications also pop up on the device, even when
 * the app is closed — salary paid, new assignments, booking changes, stock alerts…
 */
export default function PushAlertsCard() {
  const supported = isPushSupported();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [blocked, setBlocked] = useState(() => supported && Notification.permission === 'denied');

  useEffect(() => {
    if (!supported) return;
    syncPushSubscription().then(setOn).catch((err) => setMessage(err instanceof Error ? err.message : ''));
  }, [supported]);

  const toggle = async () => {
    setBusy(true);
    setMessage('');
    try {
      if (on) {
        await disablePush();
        setOn(false);
        setMessage('Alerts are off on this device. You still see everything here in Notifications.');
      } else {
        await enablePush();
        setOn(true);
        setMessage('Alerts are on. This device will pop up and sound when something new arrives.');
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not change alerts on this device.');
    } finally {
      setBlocked(supported && Notification.permission === 'denied');
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMessage('');
    try {
      const n = await sendTestPush();
      setMessage(`Test alert sent to ${n} device${n === 1 ? '' : 's'}. It should appear in a few seconds.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'The test alert could not be sent.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${cardClass} p-4 space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <Smartphone className="w-5 h-5 text-[var(--gold)] mt-0.5 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="font-semibold text-sm text-[var(--text)]">Phone & desktop alerts</h2>
            <p className="text-xs text-[var(--text-muted)]">
              {!supported
                ? 'This browser cannot show alerts. On iPhone, add the app to the Home Screen first.'
                : blocked
                  ? 'Alerts are blocked for this site. Allow notifications in the browser settings, then turn them on here.'
                  : on
                    ? 'On for this device: new notifications pop up even when the app is closed.'
                    : 'Get a pop-up on this device when your salary is paid or something new arrives.'}
            </p>
          </div>
        </div>
        {supported && !blocked && (
          <div className="flex gap-2">
            {on && <button type="button" className={plainButton} onClick={test} disabled={busy}>Send test</button>}
            <button type="button" className={on ? plainButton : goldButton} onClick={toggle} disabled={busy} aria-pressed={on}>
              {on ? <><BellOff className="w-4 h-4" /> Turn off</> : <><BellRing className="w-4 h-4" /> Turn on alerts</>}
            </button>
          </div>
        )}
      </div>
      {message && <p role="status" className="text-xs text-[var(--text)]">{message}</p>}
    </section>
  );
}
