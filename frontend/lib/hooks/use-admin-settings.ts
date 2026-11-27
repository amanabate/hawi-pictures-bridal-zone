import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api-client';

export interface AdminSettings {
  minimumDaysAhead: number;
  periodEndTimes: {
    morning: string;    // "12:00"
    afternoon: string;  // "17:00"
    evening: string;    // "23:59"
  };
}

interface ApiBookingPolicies {
  booking_min_days_ahead: number;
  period_end_times: AdminSettings['periodEndTimes'];
}

interface UseAdminSettingsResult {
  settings: AdminSettings | null;
  loading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

export function useAdminSettings(): UseAdminSettingsResult {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSettings = async () => {
    try {
      setLoading(true);
      setError(null);

      // Public endpoint: the booking form reads these policies too.
      const data = await apiRequest<ApiBookingPolicies>('/api/admin/settings', { auth: false });
      setSettings({
        minimumDaysAhead: data.booking_min_days_ahead,
        periodEndTimes: data.period_end_times,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch admin settings';
      setError(message);
      console.error('Error fetching admin settings:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  return {
    settings,
    loading,
    error,
    refetch: fetchSettings,
  };
}
