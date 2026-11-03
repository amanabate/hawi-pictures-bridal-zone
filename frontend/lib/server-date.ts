/**
 * Server-side date utilities using Africa/Addis_Ababa timezone
 * All date operations must go through these functions to ensure consistency
 */

import { DateTime } from 'luxon';

export const TIMEZONE = 'Africa/Addis_Ababa';

/**
 * Get current server time in Africa/Addis_Ababa timezone
 */
export function getServerNow(): DateTime {
  return DateTime.now().setZone(TIMEZONE);
}

/**
 * Get today's date in YYYY-MM-DD format (server timezone)
 */
export function getServerToday(): string {
  return getServerNow().toISODate() || '';
}

/**
 * Get current time in HH:mm:ss format (server timezone)
 */
export function getServerTime(): string {
  return getServerNow().toFormat('HH:mm:ss');
}

/**
 * Check if a date string is in the past (before today)
 */
export function isDateInPast(dateStr: string): boolean {
  const today = getServerToday();
  return dateStr < today;
}

/**
 * Check if a date string is today
 */
export function isDateToday(dateStr: string): boolean {
  return dateStr === getServerToday();
}

/**
 * Check if a specific time has passed today
 * @param timeStr - Time in HH:mm or HH:mm:ss format
 */
export function hasTimePassed(timeStr: string): boolean {
  const now = getServerNow();
  const [hours, minutes] = timeStr.split(':').map(Number);
  const cutoff = now.set({ hour: hours, minute: minutes, second: 0, millisecond: 0 });
  return now >= cutoff;
}

/**
 * Add days to a date string
 */
export function addDays(dateStr: string, days: number): string {
  const dt = DateTime.fromISO(dateStr, { zone: TIMEZONE });
  return dt.plus({ days }).toISODate() || dateStr;
}

/**
 * Calculate the minimum bookable date based on advance notice days
 */
export function getMinimumBookableDate(minDaysAhead: number): string {
  return addDays(getServerToday(), minDaysAhead);
}

/**
 * Validate date format (YYYY-MM-DD)
 */
export function isValidDateFormat(dateStr: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
}

/**
 * Get server date information for API responses
 */
export interface ServerDateInfo {
  today: string;
  time: string;
  timezone: string;
  timestamp: number;
}

export function getServerDateInfo(): ServerDateInfo {
  const now = getServerNow();
  return {
    today: now.toISODate() || '',
    time: now.toFormat('HH:mm:ss'),
    timezone: TIMEZONE,
    timestamp: now.toMillis()
  };
}
