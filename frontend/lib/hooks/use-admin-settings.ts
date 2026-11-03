'use client';

import { useEffect, useState } from 'react';

export interface AdminSettings {
  minimumDaysAhead: number;
  periodEndTimes: {
    morning: string;    // "12:00"
    afternoon: string;  // "17:00"
    evening: string;    // "23:59"
  };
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
      
      const response = await fetch('/api/admin/settings', {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch settings: ${response.statusText}`);
      }

      const data = await response.json();
      setSettings(data.settings);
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
