/**
 * Chime for new-booking alerts while the admin dashboard is open.
 *
 * Generated with Web Audio (no sound file), so it works offline. Browsers only
 * let a page play sound after the user has interacted with it; the dashboard
 * calls unlockNotificationSound() on the first click/tap so later alerts can
 * play. When the dashboard is closed, the phone/computer plays its own
 * notification sound for the push notification (browsers do not allow custom
 * sounds there).
 */

const STORAGE_KEY = 'hawi_admin_notify_sound';

let ctx: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  return ctx;
}

export function isNotificationSoundEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
  } catch {
    // storage blocked: the setting lasts until reload
  }
}

/** Call from a user gesture (click/tap) so the browser allows sound later. */
export function unlockNotificationSound(): void {
  const c = audioContext();
  if (c && c.state === 'suspended') void c.resume();
}

/** Three rising bell-like notes (about 0.9 s). Resolves false if the browser blocked audio. */
export async function playNotificationSound(): Promise<boolean> {
  const c = audioContext();
  if (!c) return false;
  if (c.state === 'suspended') {
    try {
      await c.resume();
    } catch {
      return false;
    }
  }
  if (c.state !== 'running') return false;

  const start = c.currentTime + 0.02;
  // E5, G#5, B5: a bright major-third arpeggio
  [659.25, 830.61, 987.77].forEach((freq, i) => {
    const t = start + i * 0.16;
    for (const [mult, level] of [[1, 0.22], [2, 0.06]] as const) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq * mult;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(level, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.6);
    }
  });
  return true;
}
