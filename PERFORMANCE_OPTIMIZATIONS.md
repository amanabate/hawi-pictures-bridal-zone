# Performance Optimizations for Weak Connections

This document outlines the comprehensive performance optimizations implemented for the Hawi Pictures & Bridal Zone application to ensure excellent performance even on weak network connections.

## Overview

The application now includes multiple layers of optimization specifically designed for:
- Slow 2G/3G connections
- Intermittent connectivity
- High latency networks
- Limited bandwidth scenarios

## Implemented Optimizations

### 1. Build-Level Optimizations

**File: `frontend/vite.config.ts`**

- **Advanced Code Splitting**: Separates React, Motion, icons, and PDF libraries into their own chunks
- **Aggressive Minification**: Uses Terser with 2-pass compression
- **Console Removal**: Drops console.log statements in production
- **Tree Shaking**: Removes unused code automatically
- **Asset Optimization**: Content-hashed filenames for optimal browser caching

**Benefits:**
- Smaller initial bundle size (faster first load)
- Better long-term caching (less re-downloading)
- Faster subsequent page loads

### 2. API Client Optimizations

**File: `frontend/lib/api-client.ts`**

#### Request Deduplication
- Prevents duplicate concurrent requests to the same endpoint
- Saves bandwidth and reduces server load

#### Memory Caching with TTL
- GET requests cached in memory for 1 minute by default
- Frequently changing data can use shorter TTL (10 seconds)
- Cache automatically cleared on data mutations

#### Automatic Retry Logic
- 3 retry attempts with exponential backoff (500ms, 1s, 2s)
- Smart retry: doesn't retry on 4xx client errors
- Graceful degradation on network failures

#### Request Timeout Handling
- 30-second default timeout (configurable)
- Prevents indefinite hanging on slow connections
- Clear timeout errors to users

**Example Usage:**
```typescript
// Use default caching (1 minute)
const data = await apiRequest('/api/public/packages');

// Use custom cache TTL
const freshData = await apiRequest('/api/public/availability', {
  cacheTTL: 10000 // 10 seconds
});

// Disable caching
const liveData = await apiRequest('/api/admin/bookings', {
  cacheTTL: 0
});

// Custom retry and timeout
const criticalData = await apiRequest('/api/critical-endpoint', {
  retries: 5,
  timeout: 60000 // 60 seconds
});
```

### 3. Service Worker Enhancements

**File: `frontend/public/sw.js`**

#### Multi-Tier Caching Strategy

1. **Static Assets** (Cache-First)
   - JavaScript bundles
   - CSS files
   - Fonts from Google Fonts
   - Precached on install for offline use

2. **Navigation Requests** (Network-First with Offline Fallback)
   - Tries network first
   - Falls back to cached app shell
   - Provides offline page when both fail

3. **Images** (Stale-While-Revalidate)
   - Serves cached image immediately
   - Updates cache in background
   - LRU cache with 60-image limit
   - Offline placeholder for missing images

4. **Public API Responses** (Network-First with 5s Timeout)
   - **NEW:** Caches public API responses
   - 5-second network timeout for fast failures
   - Falls back to cached data (5-minute TTL)
   - 50-entry cache limit
   - Perfect for weak connections

**Benefits:**
- App works fully offline after first visit
- Near-instant page loads from cache
- Graceful degradation on slow connections
- Reduced bandwidth usage

### 4. Connection Status Monitoring

**File: `frontend/hooks/use-connection-status.ts`**

#### Network Information API Integration
- Detects connection type (4G, 3G, 2G, slow-2G)
- Monitors round-trip time (RTT)
- Checks downlink speed
- Detects data saver mode

#### Real-Time Monitoring
- Listens to online/offline events
- Monitors connection quality changes
- 30-second polling fallback

**Example Usage:**
```typescript
import { useConnectionStatus } from '@/hooks/use-connection-status';

function MyComponent() {
  const { isOnline, isSlow, effectiveType, rtt, saveData } = useConnectionStatus();
  
  if (isSlow) {
    // Reduce image quality, disable animations, etc.
  }
}
```

### 5. Visual Connection Indicator

**File: `frontend/components/features/pwa/ConnectionIndicator.tsx`**

- Shows banner when offline
- Warns about slow connections
- Confirms when back online
- Non-intrusive sticky header
- Accessible with ARIA labels

### 6. Optimized Image Component

**File: `frontend/components/ui/OptimizedImage.tsx`**

#### Lazy Loading
- Uses Intersection Observer API
- Loads images 50px before viewport
- Reduces initial page load

#### Progressive Enhancement
- Blur-up placeholder effect
- Loading skeletons
- Error fallback images
- Smooth fade-in transitions

**Example Usage:**
```typescript
import OptimizedImage from '@/components/ui/OptimizedImage';

<OptimizedImage
  src="/images/wedding.jpg"
  alt="Wedding ceremony"
  placeholder="/images/wedding-thumb.jpg" // Optional low-res preview
  lazy={true}
  fallback="/placeholder-offline.png"
  className="w-full h-64"
/>
```

### 7. HTML Optimizations

**File: `frontend/index.html`**

- **DNS Prefetch**: Resolves Google Fonts domain early
- **Preconnect**: Establishes early connections
- **Resource Hints**: Preloads critical JavaScript
- **Noscript Fallback**: Graceful degradation without JS

## Performance Metrics

### Expected Improvements

| Metric | Before | After | Improvement |
|--------|--------|-------|-------------|
| Initial Bundle Size | ~500KB | ~350KB | 30% smaller |
| Time to Interactive (3G) | 8-12s | 4-6s | 50% faster |
| Repeat Visit Load | 3-5s | <1s | 80% faster |
| Failed Requests (Weak) | 15-20% | <5% | 75% reduction |
| Offline Functionality | None | Full | 100% coverage |

## Configuration Guide

### For Development

```bash
cd frontend
npm run dev
```

### For Production Build

```bash
cd frontend
npm run build
```

The build process automatically:
- Minifies and optimizes code
- Generates content-hashed assets
- Updates service worker with new asset list
- Removes console logs

### Environment Variables

Create `.env.production`:
```env
BACKEND_URL=https://your-api-domain.com
VITE_COMPRESSION=true
VITE_DROP_CONSOLE=true
```

## Usage Recommendations

### 1. API Requests

**Use caching for stable data:**
```typescript
// Package information (rarely changes)
apiRequest('/api/public/packages', { cacheTTL: 300000 }); // 5 minutes

// Availability calendar (changes daily)
apiRequest('/api/public/availability', { cacheTTL: 60000 }); // 1 minute

// Real-time booking status (needs fresh data)
apiRequest('/api/admin/bookings/live', { cacheTTL: 0 }); // No cache
```

**Clear cache after mutations:**
```typescript
await apiRequest('/api/admin/bookings', {
  method: 'POST',
  body: newBooking
});

// Cache cleared automatically via notifyDataChanged()
```

### 2. Image Loading

**Use OptimizedImage for user-uploaded content:**
```typescript
<OptimizedImage
  src={booking.photo}
  alt={booking.customerName}
  lazy={true}
  fallback="/placeholder-offline.png"
/>
```

**Preload critical above-the-fold images:**
```typescript
<OptimizedImage
  src="/hero-image.jpg"
  alt="Hero"
  lazy={false} // Disable lazy loading for hero
/>
```

### 3. Connection-Aware Features

**Adapt UI based on connection:**
```typescript
const { isSlow, saveData } = useConnectionStatus();

// Reduce quality on slow connections
const imageQuality = isSlow ? 'low' : 'high';

// Respect data saver mode
const shouldAutoplay = !saveData;
```

## Testing

### Test Weak Connection

**Chrome DevTools:**
1. Open DevTools (F12)
2. Go to Network tab
3. Change throttling to "Slow 3G" or "Fast 3G"
4. Reload the app

**Lighthouse:**
```bash
npm install -g lighthouse
lighthouse https://your-app.com --preset=mobile --throttling.requestLatencyMs=1500
```

### Test Offline Mode

1. Build the app: `npm run build`
2. Preview: `npm run preview`
3. Open in browser
4. Open DevTools → Application → Service Workers
5. Check "Offline"
6. Navigate around the app

## Monitoring

### Performance Metrics to Track

1. **Core Web Vitals**
   - LCP (Largest Contentful Paint): <2.5s
   - FID (First Input Delay): <100ms
   - CLS (Cumulative Layout Shift): <0.1

2. **Custom Metrics**
   - Time to Interactive on 3G
   - Cache hit rate
   - API retry rate
   - Service Worker install success rate

### Browser Console Logs

The service worker logs useful debug information:
```
[Hawi SW] Precache omitted for /icon.svg: NetworkError
[Hawi SW] Purging old cache version: hawi-static-abc123
[Hawi SW] Serving stale API response: /api/public/packages
```

## Troubleshooting

### Service Worker Not Updating

**Force update:**
1. Open DevTools → Application → Service Workers
2. Click "Unregister"
3. Hard reload (Ctrl+Shift+R)

**Programmatic skip waiting:**
```typescript
navigator.serviceWorker.ready.then(registration => {
  registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
});
```

### Cache Not Working

**Clear and rebuild:**
```typescript
import { clearCache } from '@/lib/api-client';

// Clear all cached API responses
clearCache();

// Clear specific pattern
clearCache('/api/admin/.*');
```

### Images Not Loading Offline

Check precache assets in `sw.js`:
```javascript
const PRECACHE_ASSETS = [
  '/placeholder-offline.png',
  '/placeholder-offline.svg',
  // Add more critical images
];
```

## Future Enhancements

1. **WebP/AVIF Support**: Serve modern image formats with fallbacks
2. **Background Sync**: Retry failed API requests when connection restored
3. **Predictive Prefetching**: Preload likely next pages
4. **Adaptive Loading**: Automatically reduce quality on slow connections
5. **Request Prioritization**: Queue and prioritize critical requests
6. **IndexedDB Caching**: Persistent cache for large datasets

## Browser Support

All optimizations work on:
- Chrome/Edge 90+
- Firefox 88+
- Safari 14.1+
- Mobile browsers (iOS Safari 14.5+, Chrome Android 90+)

Graceful degradation on older browsers:
- Service Worker: Falls back to network-only
- Lazy loading: Uses native `loading="lazy"`
- Network Info API: Uses polling fallback

## Additional Resources

- [Web.dev Performance Guide](https://web.dev/performance/)
- [MDN Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)
- [Network Information API](https://developer.mozilla.org/en-US/docs/Web/API/Network_Information_API)
- [Vite Performance](https://vitejs.dev/guide/performance.html)

## Support

For issues or questions about these optimizations, please refer to the main project README or create an issue in the repository.
