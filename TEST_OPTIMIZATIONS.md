# Testing Performance Optimizations

This guide helps you test all the performance optimizations to ensure they work correctly.

## Pre-Testing Setup

### 1. Build the Application
```bash
cd frontend
npm run build:verify
```

Expected output:
```
✓ Build directory exists
✓ Service worker properly configured
✓ Code splitting successful: X JS chunks
✓ All assets are properly content-hashed
✓ HTML includes performance optimizations
✓ Total JS bundle size: ~350KB
✓ Service worker precaches critical assets
✓ Service worker has API caching
```

### 2. Start Preview Server
```bash
npm run preview
```

Access at: http://127.0.0.1:3000

## Test Scenarios

### Test 1: Normal Connection ✅

**Goal:** Verify app works normally

**Steps:**
1. Open http://127.0.0.1:3000
2. Navigate to different pages
3. Open DevTools → Network tab
4. Look for:
   - Content-hashed JS files (`main.abc123.js`)
   - Service worker installing
   - Requests completing successfully

**Expected:**
- Fast page loads
- No errors in console
- Service worker shows "activated" status

---

### Test 2: Slow 3G Connection 🐌

**Goal:** Verify app remains usable on slow connections

**Steps:**
1. Open DevTools (F12)
2. Network tab → Throttling → "Slow 3G"
3. Navigate to: Home → Packages → Booking
4. Watch for:
   - Orange "Slow connection" banner appears
   - Pages still load (may be slower)
   - Cached content loads fast
   - API requests retry on failure

**Expected:**
- Connection indicator shows slow connection warning
- Cached pages load instantly
- New pages load within 10 seconds
- No requests fail permanently

**How to verify caching:**
1. Visit Packages page (first time - slow)
2. Go back to Home
3. Visit Packages again (should be instant from cache)

---

### Test 3: Offline Mode 📵

**Goal:** Verify full offline functionality

**Steps:**
1. With app open in browser
2. DevTools → Application → Service Workers
3. Check "Offline" checkbox
4. Navigate between pages
5. Try to submit forms

**Expected:**
- Red "You are offline" banner appears
- Already-visited pages work perfectly
- Images show (from cache) or placeholder
- Forms save to localStorage
- Clear messaging about offline status

**Test these offline:**
- ✅ Home page navigation
- ✅ View packages (if previously cached)
- ✅ Booking form (saves draft locally)
- ✅ Image viewing (cached images work)
- ❌ Submit forms (shows offline message)
- ❌ Fresh API data (uses cache or shows error)

---

### Test 4: Cache Functionality 💾

**Goal:** Verify caching works correctly

**Steps:**
1. Clear browser cache (Ctrl+Shift+Del)
2. Visit http://127.0.0.1:3000
3. Open DevTools → Network
4. Navigate to Packages page
5. Note the API request time
6. Navigate away and back
7. Check Network tab again

**Expected:**
- First request: Shows in Network tab (~500-1000ms)
- Second request: Instant (from memory cache)
- Status: "(memory cache)" or very fast (<10ms)

**Advanced test:**
```javascript
// Open browser console
// Make a request
await fetch('/api/public/packages').then(r => r.json())

// Make same request again - should be instant
await fetch('/api/public/packages').then(r => r.json())
```

---

### Test 5: Service Worker Caching 🔄

**Goal:** Verify service worker caches correctly

**Steps:**
1. DevTools → Application → Cache Storage
2. Look for caches:
   - `hawi-static-{version}` (HTML, JS, CSS)
   - `hawi-images-{version}` (Images)
   - `hawi-api-{version}` (API responses)
3. Click each cache to see contents

**Expected caches:**

**Static Cache:**
- `/` (app shell)
- `/assets/*.js` (all JS chunks)
- `/assets/*.css` (CSS files)
- `/icons/*` (all icons)
- `/manifest.webmanifest`

**Image Cache:**
- Viewed images
- Max 60 entries

**API Cache:**
- `/api/public/*` responses
- Max 50 entries
- 5-minute TTL

---

### Test 6: Network Failure Recovery 🔧

**Goal:** Verify automatic retry works

**Steps:**
1. Keep DevTools Network tab open
2. Set throttling to "Slow 3G"
3. Refresh page multiple times quickly
4. Watch Network tab for:
   - Failed requests (shown in red)
   - Automatic retries (same URL appears again)
   - Eventually succeeds or shows cache

**Expected:**
- Failed requests retry 3 times
- Exponential backoff (500ms, 1s, 2s)
- Falls back to cache if available
- Clear error message if all retries fail

---

### Test 7: Image Optimization 🖼️

**Goal:** Verify lazy loading and optimization

**Steps:**
1. Visit page with many images (e.g., Gallery)
2. DevTools → Network → Img filter
3. Scroll slowly down the page
4. Watch for:
   - Images load as you scroll
   - Placeholder/skeleton appears first
   - Smooth fade-in transition

**Expected:**
- Only visible images load initially
- Images 50px before viewport start loading
- Blur-up placeholder if configured
- Error fallback for broken images

---

### Test 8: Connection Status Detection 📡

**Goal:** Verify connection monitoring works

**Steps:**
1. Normal connection → no banner
2. DevTools → Network → "Slow 3G" → orange banner
3. DevTools → Application → Service Workers → "Offline" → red banner
4. Uncheck "Offline" → green "Back online" banner (3s)

**Expected:**
- Banner appears/disappears correctly
- Colors: Red (offline), Orange (slow), Green (back online)
- Messages clear and helpful
- Banner doesn't block content

---

### Test 9: Code Splitting 📦

**Goal:** Verify only needed code loads

**Steps:**
1. Clear cache
2. Visit Home page
3. DevTools → Network tab
4. Note JS files loaded
5. Navigate to Admin area
6. Check for new JS files

**Expected:**
- Home page: Loads only home-related chunks
- Admin page: Loads admin chunk on demand
- Separate chunks for:
  - `react.{hash}.js`
  - `motion.{hash}.js`
  - `vendor.{hash}.js`
  - `icons.{hash}.js`
  - Page-specific chunks

---

### Test 10: Build Output Verification 🏗️

**Goal:** Verify build produces optimized output

**Steps:**
```bash
cd frontend
npm run build
ls -lh dist/assets/
```

**Check:**
1. Multiple JS chunks (at least 5)
2. Content-hashed filenames
3. Each chunk < 200KB (ideally)
4. Total size < 800KB

**Example output:**
```
-rw-r--r-- 1 user user  45K main.a1b2c3d4.js
-rw-r--r-- 1 user user 128K react.e5f6g7h8.js
-rw-r--r-- 1 user user  95K motion.i9j0k1l2.js
-rw-r--r-- 1 user user  82K vendor.m3n4o5p6.js
-rw-r--r-- 1 user user  38K icons.q7r8s9t0.js
```

---

## Performance Metrics to Check

### Lighthouse Audit

```bash
# Install Lighthouse CLI
npm install -g lighthouse

# Run audit
lighthouse http://127.0.0.1:3000 --view
```

**Target Scores:**
- Performance: > 90
- Accessibility: > 90
- Best Practices: > 90
- SEO: > 90
- PWA: Yes

### Key Metrics

| Metric | Target | Good | Bad |
|--------|--------|------|-----|
| First Contentful Paint | < 1.8s | < 2.5s | > 4s |
| Largest Contentful Paint | < 2.5s | < 4s | > 4s |
| Time to Interactive | < 3.8s | < 5s | > 7s |
| Total Blocking Time | < 200ms | < 300ms | > 600ms |
| Cumulative Layout Shift | < 0.1 | < 0.25 | > 0.25 |

---

## Real Device Testing

### Mobile Testing

**iOS:**
1. Build app: `npm run build`
2. Deploy to test server (must be HTTPS)
3. Open in Safari on iPhone
4. Add to Home Screen
5. Test offline: Enable Airplane mode
6. Test slow: Use cellular in area with weak signal

**Android:**
1. Same as iOS
2. Open in Chrome on Android device
3. Test connection quality: Settings → Developer Options → Network → LTE/3G

**What to test:**
- [ ] PWA installs correctly
- [ ] Offline mode works
- [ ] Service worker installs
- [ ] Images lazy load
- [ ] Forms save drafts
- [ ] Connection indicator appears
- [ ] Touch interactions smooth

---

## Browser Compatibility Testing

Test in:
- [ ] Chrome 90+ (should work perfectly)
- [ ] Firefox 88+ (should work perfectly)
- [ ] Safari 14.1+ (should work perfectly)
- [ ] Edge 90+ (should work perfectly)
- [ ] Chrome Android (should work perfectly)
- [ ] iOS Safari (should work perfectly)

---

## Troubleshooting Tests

### If tests fail:

**Service Worker not installing:**
```javascript
// Check in browser console
navigator.serviceWorker.getRegistrations().then(r => console.log(r))

// Should show registered worker
// If not, check:
// 1. HTTPS or localhost
// 2. No console errors
// 3. sw.js exists in dist/
```

**Cache not working:**
```javascript
// Check caches in console
caches.keys().then(k => console.log(k))

// Should show:
// ["hawi-static-{version}", "hawi-images-{version}", "hawi-api-{version}"]
```

**Images not lazy loading:**
- Check browser supports IntersectionObserver
- Open Network tab and watch requests
- Scroll slowly to trigger loading

**API requests failing:**
- Check Network tab for errors
- Verify backend is running
- Check CORS headers
- Try without throttling

---

## Success Criteria

All optimizations working if:

✅ Build completes without errors
✅ All verification checks pass
✅ Service worker installs and activates
✅ Offline mode works for cached content
✅ Slow 3G remains usable
✅ Images lazy load correctly
✅ API requests retry on failure
✅ Connection indicator appears/disappears
✅ Lighthouse score > 90
✅ No console errors
✅ Cache hit rate > 60%

---

## Continuous Testing

Add to your testing workflow:

1. **Before each deploy:**
   ```bash
   npm run build:verify
   ```

2. **Weekly performance audit:**
   ```bash
   lighthouse https://your-app.com --view
   ```

3. **Monitor in production:**
   - Track cache hit rates
   - Monitor API retry rates
   - Check service worker install rate
   - Review Core Web Vitals

---

**All tests passing? You're ready for production! 🚀**
