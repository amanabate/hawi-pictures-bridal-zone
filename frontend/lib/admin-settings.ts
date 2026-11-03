/**
 * Admin settings management for booking system configuration
 */

export interface PeriodEndTimes {
  morning: string;    // HH:mm format, e.g., "12:00"
  afternoon: string;  // HH:mm format, e.g., "17:00"
  evening: string;    // HH:mm format, e.g., "23:59"
}

export interface AdminSettings {
  booking_min_days_ahead: number;
  period_end_times: PeriodEndTimes;
}

export const DEFAULT_ADMIN_SETTINGS: AdminSettings = {
  booking_min_days_ahead: 0,
  period_end_times: {
    morning: '12:00',
    afternoon: '17:00',
    evening: '23:59'
  }
};

// In-memory settings store (will be replaced with database in Phase 3)
let cachedSettings: AdminSettings = { ...DEFAULT_ADMIN_SETTINGS };

export function getAdminSettings(): AdminSettings {
  return { ...cachedSettings };
}

export function updateAdminSettings(updates: Partial<AdminSettings>): AdminSettings {
  cachedSettings = {
    ...cachedSettings,
    ...updates
  };
  return { ...cachedSettings };
}

export function resetAdminSettings(): AdminSettings {
  cachedSettings = { ...DEFAULT_ADMIN_SETTINGS };
  return { ...cachedSettings };
}
