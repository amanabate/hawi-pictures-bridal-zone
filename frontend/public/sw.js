// Hawi Pictures & Bridal Zone - Progressive Web App Service Worker

// Filled in by `npm run build` (see vite.config.ts): a hash of the build and the
// list of its JS/CSS files. A new build therefore changes this file, which makes
// browsers install the new worker, precache the new app shell and drop old caches.
const BUILD_ID = 'dev';
const BUILD_ASSETS = [];

const CACHE_VERSION = `hawi-${BUILD_ID}`;
const STATIC_CACHE = `hawi-static-${CACHE_VERSION}`;
const IMAGE_CACHE = `hawi-images-${CACHE_VERSION}`;
const API_CACHE = `hawi-api-${CACHE_VERSION}`;

const MAX_IMAGE_CACHE_ENTRIES = 60;
const MAX_API_CACHE_ENTRIES = 50;
const API_CACHE_TTL = 5 * 60 * 1000; // 5 minutes for API responses

// The single-page app's HTML shell. Every public route is rendered from it.
const APP_SHELL = '/';

// Static assets precached on install: the app shell, its JS/CSS, icons and offline fallbacks
const PRECACHE_ASSETS = [
  APP_SHELL,
  ...BUILD_ASSETS,
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/admin-icon-192.png',
  '/icons/shortcut-booking.png',
  '/icons/shortcut-packages.png',
  '/icons/shortcut-admin.png',
  '/placeholder-offline.png',
  '/placeholder-offline.svg'
];

/**
 * Strict Privacy & Security Blacklist:
 * NEVER cache admin pages, bookings, payment screenshots, customer personal data,
 * or API routes with sensitive responses.
 */
function isBlacklisted(url, request) {
  if (request.method !== 'GET') return true;

  const pathname = url.pathname.toLowerCase();

  // Strict exclusions
  if (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/api') ||
    pathname.includes('receipt') ||
    pathname.includes('payment') ||
    pathname.includes('booking') ||
    pathname.includes('customer') ||
    pathname.includes('client') ||
    pathname.includes('telegram') ||
    pathname.includes('secret')
  ) {
    return true;
  }

  // Exclude non-http(s) schemes
  if (!url.protocol.startsWith('http')) {
    return true;
  }

  // Exclude requests with Authorization header
  if (request.headers && request.headers.has('Authorization')) {
    return true;
  }

  return false;
}

/**
 * Cache LRU trimmer to enforce size limits (e.g. max 60 images)
 */
async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      await cache.delete(keys[0]);
      return trimCache(cacheName, maxItems);
    }
  } catch (err) {
    console.warn('[Hawi SW] Trim cache error:', err);
  }
}

// Installation event: precache essential shell assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      // The shell and its bundles are required for offline use: fail the install if any is missing.
      await cache.addAll([APP_SHELL, ...BUILD_ASSETS]);
      await Promise.allSettled(
        PRECACHE_ASSETS.filter((asset) => asset !== APP_SHELL && !BUILD_ASSETS.includes(asset)).map((asset) =>
          cache.add(asset).catch((err) => {
            console.warn(`[Hawi SW] Precache omitted for ${asset}:`, err);
          })
        )
      );
    })
  );
});

// Activation event: delete all legacy version caches and claim clients
self.addEventListener('activate', (event) => {
  const activeCaches = [STATIC_CACHE, IMAGE_CACHE, API_CACHE];
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((name) => {
            if (name.startsWith('hawi-') && !activeCaches.includes(name)) {
              console.log(`[Hawi SW] Purging old cache version: ${name}`);
              return caches.delete(name);
            }
          })
        );
      })
      .then(() => self.clients.claim())
  );
});

// Client communication listener
self.addEventListener('message', (event) => {
  if (!event.data) return;

  // Manual skip-waiting trigger
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }

  // Clear private caches on user logout
  if (event.data.type === 'CLEAR_USER_DATA') {
    caches.delete(IMAGE_CACHE);
    caches.delete(API_CACHE);
  }
});

// Fetch event: Apply tailored caching strategies
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // 1. NAVIGATION REQUESTS (pages): network-first, falling back to the cached app shell.
  // All public routes share the same HTML (the React app picks the page from the URL), so
  // the shell is enough to render any page offline, including /booking with its offline notice.
  // The admin area is never served from cache.
  if (request.mode === 'navigate') {
    if (url.origin !== self.location.origin || url.pathname.startsWith('/admin')) {
      return;
    }
    event.respondWith(
      fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const responseClone = networkResponse.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(APP_SHELL, responseClone));
          }
          return networkResponse;
        })
        .catch(async () => {
          const shell = await caches.match(APP_SHELL);
          if (shell) {
            return shell;
          }

          return new Response(
            '<!DOCTYPE html><html><head><title>Offline - Hawi Pictures</title></head><body style="font-family:sans-serif;text-align:center;padding:50px;background:#FAF7F2;color:#14110E"><h1>Hawi Pictures & Bridal Zone</h1><p>You are offline. Please reconnect to access this page.</p></body></html>',
            { headers: { 'Content-Type': 'text/html' } }
          );
        })
    );
    return;
  }

  // 2. STATIC BUILD ASSETS (Vite content-hashed /assets/*) & GOOGLE FONTS: Cache-First.
  // Checked before the privacy blacklist: these are code bundles with no customer data,
  // and their file names can contain blacklisted words (e.g. BookingPage-*.js).
  const isStaticChunk =
    (url.origin === self.location.origin && url.pathname.startsWith('/assets/')) ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com';

  if (isStaticChunk) {
    event.respondWith(
      // ignoreVary: servers often send "Vary: Origin", and module imports carry an Origin
      // header that the precached copies were stored without. Hashed files never change.
      caches.match(request, { ignoreVary: true }).then((cachedResponse) => {
        if (cachedResponse) {
          return cachedResponse;
        }

        return fetch(request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const clone = networkResponse.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  // Directly pass through blacklisted requests without touching cache
  if (isBlacklisted(url, request)) {
    return;
  }

  // 3. IMAGE ASSETS: Stale-While-Revalidate with size limit & offline placeholder
  const isImage =
    request.destination === 'image' ||
    url.pathname.match(/\.(png|jpg|jpeg|svg|webp|gif|avif|ico)$/i);

  if (isImage) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then(async (cache) => {
        const cachedResponse = await cache.match(request);

        const fetchPromise = fetch(request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              cache.put(request, networkResponse.clone());
              // Enforce maximum cache size
              trimCache(IMAGE_CACHE, MAX_IMAGE_CACHE_ENTRIES);
            }
            return networkResponse;
          })
          .catch(() => null);

        // If cached, return immediately while revalidating
        if (cachedResponse) {
          return cachedResponse;
        }

        // Wait for network response if not cached
        const netRes = await fetchPromise;
        if (netRes) {
          return netRes;
        }

        // Uncached image requested while offline: return elegant offline placeholder
        const placeholder = await caches.match('/placeholder-offline.png');
        if (placeholder) {
          return placeholder;
        }

        const svgPlaceholder = await caches.match('/placeholder-offline.svg');
        if (svgPlaceholder) {
          return svgPlaceholder;
        }

        return new Response('', { status: 408, headers: { 'Content-Type': 'image/png' } });
      })
    );
    return;
  }

  // 4. PUBLIC API RESPONSES (packages, availability): Cache for weak connections
  // Only cache safe, public GET requests that don't contain sensitive data
  const isPublicApiRequest =
    url.origin === self.location.origin &&
    url.pathname.startsWith('/api/public/') &&
    request.method === 'GET';

  if (isPublicApiRequest) {
    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        try {
          // Network-first with timeout for fast failures on weak connections
          const networkPromise = Promise.race([
            fetch(request),
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('timeout')), 5000)
            ),
          ]);

          const networkResponse = await networkPromise;
          
          if (networkResponse && networkResponse.status === 200) {
            const responseToCache = networkResponse.clone();
            // Store response with timestamp for TTL checking
            const headers = new Headers(responseToCache.headers);
            headers.set('sw-cached-at', Date.now().toString());
            const modifiedResponse = new Response(responseToCache.body, {
              status: responseToCache.status,
              statusText: responseToCache.statusText,
              headers: headers,
            });
            cache.put(request, modifiedResponse);
            trimCache(API_CACHE, MAX_API_CACHE_ENTRIES);
          }
          
          return networkResponse;
        } catch (error) {
          // Network failed or timed out, try cache
          const cachedResponse = await cache.match(request);
          
          if (cachedResponse) {
            const cachedAt = cachedResponse.headers.get('sw-cached-at');
            const age = cachedAt ? Date.now() - parseInt(cachedAt, 10) : Infinity;
            
            // Return cached response if within TTL
            if (age < API_CACHE_TTL) {
              console.log('[Hawi SW] Serving stale API response:', url.pathname);
              return cachedResponse;
            }
          }
          
          // No valid cache, return error
          return new Response(
            JSON.stringify({ 
              success: false, 
              error: { 
                code: 'OFFLINE', 
                message: 'Unable to reach the server. Please check your connection.' 
              } 
            }),
            { 
              status: 503, 
              headers: { 'Content-Type': 'application/json' } 
            }
          );
        }
      })
    );
    return;
  }

});

// ==========================================
// PUSH NOTIFICATIONS
// ==========================================
// Sent by the Laravel API (App\Services\PushNotifier) to admin devices that turned on
// "Notify me about new bookings". Payload: {title, body, url, tag}.
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'Hawi Pictures & Bridal Zone';
  const options = {
    body: payload.body || 'A new booking has been submitted.',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    vibrate: [200, 100, 200, 100, 300],
    // Never silent: the device plays its notification sound (custom sounds are not supported for web push).
    silent: false,
    data: { url: payload.url || '/admin', receivedAt: Date.now() }
  };
  if (payload.tag) {
    options.tag = payload.tag;
    // Sound and vibrate again even if an earlier alert with the same tag is still shown.
    options.renotify = true;
  }

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(title, options),
      // Open dashboard tabs play their own chime and refresh the bookings list.
      clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) =>
        windowClients.forEach((client) => client.postMessage({ type: 'HAWI_PUSH', title, body: options.body, tag: payload.tag || null }))
      )
    ])
  );
});

// Notification click: focus an open admin window, or open one
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || '/admin', self.location.origin);

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (new URL(client.url).pathname.startsWith(targetUrl.pathname) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl.href);
      }
    })
  );
});
