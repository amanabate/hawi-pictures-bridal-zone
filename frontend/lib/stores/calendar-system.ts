import { useSyncExternalStore } from 'react';

/**
 * Which calendar the date pickers show: Gregorian (GC) or Ethiopian (EC).
 * Remembered per browser; dates are always stored as Gregorian ISO strings.
 */
export type CalendarSystem = 'gc' | 'ec';

const KEY = 'hawi_calendar_system';
const EVENT = 'hawi:calendar-system';

function read(): CalendarSystem {
  if (typeof window === 'undefined') return 'gc';
  try {
    return localStorage.getItem(KEY) === 'ec' ? 'ec' : 'gc';
  } catch {
    return 'gc';
  }
}

export function setCalendarSystem(system: CalendarSystem): void {
  try {
    localStorage.setItem(KEY, system);
  } catch {
    // storage blocked: the choice still applies until reload
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(callback: () => void) {
  window.addEventListener(EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

export function useCalendarSystem(): CalendarSystem {
  return useSyncExternalStore(subscribe, read, () => 'gc');
}
