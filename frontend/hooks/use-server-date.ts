/**
 * React hook for accessing server date synchronized with Africa/Addis_Ababa timezone
 */

import { useState, useEffect, useCallback } from 'react';

export interface ServerDateInfo {
  today: string;       // YYYY-MM-DD
  time: string;        // HH:mm:ss
  timezone: string;    // Africa/Addis_Ababa
  timestamp: number;   // Unix timestamp in ms
}

interface UseServerDateOptions {
  refreshInterval?: number; // Refresh interval in milliseconds (default: 60000 = 1 minute)
}

export function useServerDate(options: UseServerDateOptions = {}) {
  const { refreshInterval = 60000 } = options;
  
  const [serverDate, setServerDate] = useState<ServerDateInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchServerDate = useCallback(async () => {
    try {
      const response = await fetch('/api/server-date');
      const result = await response.json();
      
      if (result.success && result.data) {
        setServerDate(result.data);
        setError(null);
      } else {
        setError('Failed to fetch server date');
      }
    } catch (err) {
      console.error('[useServerDate] Error fetching server date:', err);
      setError('Network error');
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial fetch and periodic refresh
  useEffect(() => {
    fetchServerDate();
    
    const interval = setInterval(fetchServerDate, refreshInterval);
    
    return () => clearInterval(interval);
  }, [fetchServerDate, refreshInterval]);

  // Refresh on tab/window focus
  useEffect(() => {
    function handleVisibilityChange() {
      if (!document.hidden) {
        fetchServerDate();
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [fetchServerDate]);

  return {
    serverDate,
    today: serverDate?.today || '',
    time: serverDate?.time || '',
    loading,
    error,
    refresh: fetchServerDate
  };
}
