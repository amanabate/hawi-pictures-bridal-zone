import React, { useState, useEffect } from 'react';
import { WifiOff, Wifi, WifiLow } from 'lucide-react';
import { useConnectionStatus } from '@/hooks/use-connection-status';

/**
 * Visual indicator for connection status
 * Shows a banner when offline or on slow connection
 */
export default function ConnectionIndicator() {
  const { isOnline, isSlow, effectiveType } = useConnectionStatus();
  const [show, setShow] = useState(false);
  const [hasBeenOffline, setHasBeenOffline] = useState(false);

  useEffect(() => {
    if (!isOnline) {
      setShow(true);
      setHasBeenOffline(true);
    } else if (hasBeenOffline) {
      // Show "back online" message briefly
      setShow(true);
      const timer = setTimeout(() => setShow(false), 3000);
      return () => clearTimeout(timer);
    } else if (isSlow) {
      // Show slow connection warning
      setShow(true);
    } else {
      setShow(false);
    }
  }, [isOnline, isSlow, hasBeenOffline]);

  if (!show) return null;

  return (
    <div
      className={`fixed top-0 left-0 right-0 z-[9999] transition-transform duration-300 ${
        show ? 'translate-y-0' : '-translate-y-full'
      }`}
      role="status"
      aria-live="polite"
    >
      <div
        className={`px-4 py-2 text-sm font-medium text-white flex items-center justify-center gap-2 ${
          !isOnline
            ? 'bg-red-600'
            : isSlow
            ? 'bg-orange-500'
            : 'bg-green-600'
        }`}
      >
        {!isOnline ? (
          <>
            <WifiOff className="w-4 h-4" />
            <span>You are offline. Some features may not work.</span>
          </>
        ) : isSlow ? (
          <>
            <WifiLow className="w-4 h-4" />
            <span>
              Slow connection detected ({effectiveType}). Content may load slowly.
            </span>
          </>
        ) : (
          <>
            <Wifi className="w-4 h-4" />
            <span>Back online!</span>
          </>
        )}
      </div>
    </div>
  );
}
