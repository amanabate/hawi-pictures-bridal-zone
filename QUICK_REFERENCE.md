# Performance Optimizations - Quick Reference

## 🚀 Quick Commands

```bash
# Build with verification
cd frontend
npm run build:verify

# Just build
npm run build

# Just verify
npm run verify

# Preview locally
npm run preview
```

## 📊 Expected Performance

| Scenario | Load Time |
|----------|-----------|
| First visit (3G) | 4-6s |
| Repeat visit | <1s |
| Offline (cached) | <100ms |
| API cache hit | ~10ms |

## 🎯 Key Features at a Glance

### ✅ Build Optimizations
- 30% smaller bundles
- Code splitting (5+ chunks)
- Console removal in production

### ✅ API Client
- 1-minute memory cache
- 3 auto-retries with backoff
- 30-second timeout
- Request deduplication

### ✅ Service Worker
- 5-minute API cache
- 60 image cache (LRU)
- Full offline support
- Stale-while-revalidate

### ✅ Connection Aware
- Real-time monitoring
- Visual indicators
- Adaptive loading

### ✅ Images
- Lazy loading
- Progressive enhancement
- Error fallbacks

## 🧪 Quick Test Checklist

- [ ] `npm run build:verify` passes
- [ ] Service worker installs
- [ ] Works with Slow 3G throttling
- [ ] Works offline (after first visit)
- [ ] Images lazy load on scroll
- [ ] Connection indicator appears
- [ ] Cache hit rate > 60%
- [ ] Lighthouse score > 90

## 💡 Usage Examples

### API Caching
```typescript
// Long cache (5 min)
apiRequest('/api/public/packages', { 
  cacheTTL: 300000 
});

// Short cache (10 sec)
apiRequest('/api/public/availability', { 
  cacheTTL: 10000 
});

// No cache
apiRequest('/api/admin/bookings', { 
  cacheTTL: 0 
});
```

### Optimized Images
```typescript
import OptimizedImage from '@/components/ui/OptimizedImage';

<OptimizedImage
  src="/path/to/image.jpg"
  alt="Description"
  lazy={true}
  placeholder="/thumb.jpg"
  fallback="/offline.png"
/>
```

### Connection Status
```typescript
import { useConnectionStatus } from '@/hooks/use-connection-status';

const { isSlow, isOnline } = useConnectionStatus();

if (isSlow) {
  // Reduce features
}
```

## 🔧 Configuration

### Cache TTL (api-client.ts)
```typescript
const CACHE_TTL = 60000;        // 1 min
const SHORT_CACHE_TTL = 10000;  // 10 sec
```

### SW Cache Limits (sw.js)
```javascript
const MAX_IMAGE_CACHE_ENTRIES = 60;
const MAX_API_CACHE_ENTRIES = 50;
const API_CACHE_TTL = 5 * 60 * 1000; // 5 min
```

### Request Settings
```typescript
apiRequest('/endpoint', {
  timeout: 30000,  // 30s
  retries: 3,      // 3 attempts
  cacheTTL: 60000  // 1 min
});
```

## 🐛 Troubleshooting

### Service Worker Not Working
```
DevTools → Application → Service Workers → Unregister
Then: Ctrl+Shift+R (hard reload)
```

### Clear Cache
```typescript
import { clearCache } from '@/lib/api-client';
clearCache(); // All
clearCache('/api/admin/.*'); // Pattern
```

### Check Caches
```
DevTools → Application → Cache Storage
Should see:
- hawi-static-{version}
- hawi-images-{version}
- hawi-api-{version}
```

## 📖 Full Documentation

- **OPTIMIZATION_SUMMARY.md** - Overview
- **QUICK_START_OPTIMIZATIONS.md** - Build & test
- **PERFORMANCE_OPTIMIZATIONS.md** - Technical details
- **TEST_OPTIMIZATIONS.md** - Testing guide
- **ARCHITECTURE_OPTIMIZATIONS.md** - Architecture diagrams

## 🎯 Target Metrics

- Performance: > 90
- Accessibility: > 90
- Best Practices: > 90
- PWA: Yes
- LCP: < 2.5s
- FID: < 100ms
- CLS: < 0.1

## 🌐 Browser Support

- Chrome/Edge 90+
- Firefox 88+
- Safari 14.1+
- Chrome Android 90+
- iOS Safari 14.5+

Graceful degradation on older browsers.

---

**Keep this handy for quick reference!** 📌
