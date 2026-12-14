import { useState, useEffect } from 'react';

export type ConnectionType = 'slow-2g' | '2g' | '3g' | '4g' | 'unknown';
export type EffectiveConnectionType = ConnectionType;

export interface ConnectionStatus {
  /** Whether the browser is online */
  isOnline: boolean;
  /** Whether the connection is considered slow (2g or slow-2g) */
  isSlow: boolean;
  /** Effective connection type from Network Information API */
  effectiveType: EffectiveConnectionType;
  /** Round-trip time in milliseconds (if available) */
  rtt?: number;
  /** Downlink speed in Mbps (if available) */
  downlink?: number;
  /** Whether the user has enabled data saver mode */
  saveData: boolean;
}

// Extend Navigator type for Network Information API
interface NavigatorWithConnection extends Navigator {
  connection?: {
    effectiveType?: EffectiveConnectionType;
    rtt?: number;
    downlink?: number;
    saveData?: boolean;
    addEventListener?: (type: string, listener: EventListener) => void;
    removeEventListener?: (type: string, listener: EventListener) => void;
  };
}

/**
 * Hook to detect connection status and quality
 * Uses Network Information API when available
 */
export function useConnectionStatus(): ConnectionStatus {
  const [status, setStatus] = useState<ConnectionStatus>(() => getConnectionStatus());

  useEffect(() => {
    const updateStatus = () => {
      setStatus(getConnectionStatus());
    };

    // Listen for online/offline events
    window.addEventListener('online', updateStatus);
    window.addEventListener('offline', updateStatus);

    // Listen for connection changes (Network Information API)
    const nav = navigator as NavigatorWithConnection;
    const connection = nav.connection;
    
    if (connection?.addEventListener) {
      connection.addEventListener('change', updateStatus);
    }

    // Poll connection status every 30 seconds as a fallback
    const pollInterval = setInterval(updateStatus, 30000);

    return () => {
      window.removeEventListener('online', updateStatus);
      window.removeEventListener('offline', updateStatus);
      
      if (connection?.removeEventListener) {
        connection.removeEventListener('change', updateStatus);
      }
      
      clearInterval(pollInterval);
    };
  }, []);

  return status;
}

/**
 * Get current connection status
 */
function getConnectionStatus(): ConnectionStatus {
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  
  const nav = navigator as NavigatorWithConnection;
  const connection = nav.connection;
  
  const effectiveType: EffectiveConnectionType = connection?.effectiveType || 'unknown';
  const rtt = connection?.rtt;
  const downlink = connection?.downlink;
  const saveData = connection?.saveData || false;
  
  const isSlow = effectiveType === 'slow-2g' || effectiveType === '2g' || (rtt !== undefined && rtt > 1000);

  return {
    isOnline,
    isSlow,
    effectiveType,
    rtt,
    downlink,
    saveData,
  };
}

/**
 * Hook to get a simplified online/offline status
 */
export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(() => 
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
