import { useEffect, useSyncExternalStore } from 'react';
import { apiRequest, reportApiError } from '@/lib/api-client';

/**
 * Per-day booking status for the calendars (GET /api/public/availability).
 * Each day takes up to the owner's daily limit of pending + confirmed
 * bookings; closed days take none. Months are fetched once and cached until
 * something changes them (a booking, a closed day, a new limit).
 */

export type DayStatus = 'available' | 'full' | 'closed';

export interface DayInfo {
  date: string; // YYYY-MM-DD
  booked: number;
  /** This day's limit: its own limit if the owner set one, otherwise the daily limit. */
  limit: number;
  customLimit: boolean;
  status: DayStatus;
  reason: string | null;
}

export interface MonthAvailability {
  month: string; // YYYY-MM
  limit: number;
  days: Record<string, DayInfo>;
}

const months = new Map<string, MonthAvailability>();
const pending = new Set<string>();
let listeners: Array<() => void> = [];
let version = 0;

const notify = () => {
  version++;
  listeners.forEach((l) => l());
};

function load(month: string): void {
  if (pending.has(month) || !/^\d{4}-\d{2}$/.test(month)) return;
  pending.add(month);
  apiRequest<{ month: string; limit: number; days: DayInfo[] }>(`/api/public/availability?month=${month}`, { auth: false })
    .then((data) => {
      months.set(month, { month, limit: data.limit, days: Object.fromEntries(data.days.map((d) => [d.date, d])) });
      notify();
    })
    .catch(reportApiError)
    .finally(() => pending.delete(month));
}

/** Drops cached months (after a booking or a schedule change) and refetches the ones on screen. */
export function refreshAvailability(): void {
  const shown = [...months.keys()];
  months.clear();
  notify();
  shown.forEach(load);
}

function subscribe(listener: () => void) {
  listeners.push(listener);
  return () => {
    listeners = listeners.filter((l) => l !== listener);
  };
}

/**
 * Availability for several Gregorian months at once (an Ethiopian month spans two).
 * Returns the merged days and the daily limit, or null until every month has loaded.
 */
export function useAvailabilityForMonths(monthKeys: string[]): { limit: number; days: Record<string, DayInfo> } | null {
  useSyncExternalStore(subscribe, () => version, () => 0);
  const joined = monthKeys.join(',');
  useEffect(() => {
    joined.split(',').forEach((m) => {
      if (m && !months.has(m)) load(m);
    });
  }, [joined]);
  const loaded = monthKeys.map((m) => months.get(m));
  if (loaded.some((m) => !m)) return null;
  return {
    limit: loaded[0]!.limit,
    days: Object.assign({}, ...loaded.map((m) => m!.days)),
  };
}

/** Status of one date from the cache, or null if its month has not loaded yet. */
export function getDayInfo(date: string): DayInfo | null {
  return months.get(date.slice(0, 7))?.days[date] ?? null;
}
