/**
 * Client for the Laravel API. Requests go to same-origin /api/* and are proxied
 * to the backend by next.config.ts rewrites.
 * 
 * Optimized for weak connections with:
 * - Request deduplication
 * - Memory caching with TTL
 * - Automatic retries with exponential backoff
 * - Request timeout handling
 */

const TOKEN_KEY = 'hawi_admin_token';
export const AUTH_CHANGED_EVENT = 'hawi:auth-changed';
export const API_ERROR_EVENT = 'hawi:api-error';
/** Fired after any successful admin save (the server writes audit-log entries). */
export const DATA_CHANGED_EVENT = 'hawi:data-changed';

// Request cache for GET requests (in-memory, session-scoped)
interface CacheEntry<T> {
  data: T;
  timestamp: number;
  expiresAt: number;
}

const requestCache = new Map<string, CacheEntry<unknown>>();
const pendingRequests = new Map<string, Promise<unknown>>();

// Cache configuration
const CACHE_TTL = 60000; // 1 minute default TTL for GET requests
const SHORT_CACHE_TTL = 10000; // 10 seconds for frequently changing data

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
    public readonly messageKey?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getAdminToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setAdminToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event(AUTH_CHANGED_EVENT));
}

export function hasAdminSession(): boolean {
  return getAdminToken() !== null;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Attach the admin bearer token (default true when a session exists). */
  auth?: boolean;
  /** Cache TTL in milliseconds (only for GET requests). Set to 0 to disable cache. */
  cacheTTL?: number;
  /** Number of retry attempts for failed requests (default: 3) */
  retries?: number;
  /** Request timeout in milliseconds (default: 30000) */
  timeout?: number;
}

/**
 * Generate a cache key from request parameters
 * Includes query parameters and body for better cache discrimination
 */
function getCacheKey(path: string, options: RequestOptions): string {
  const method = options.method ?? 'GET';
  const auth = options.auth === false ? 'noauth' : 'auth';
  
  // Include query parameters in cache key
  const url = new URL(path, 'http://localhost'); // Base URL doesn't matter, just for parsing
  const searchParams = url.searchParams.toString();
  const pathWithQuery = url.pathname + (searchParams ? `?${searchParams}` : '');
  
  // For POST requests with small body, include in cache key (for idempotent requests)
  let bodyKey = '';
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    try {
      const bodyStr = JSON.stringify(options.body);
      if (bodyStr.length < 200) { // Only cache small body requests
        bodyKey = `:${bodyStr}`;
      }
    } catch {
      // Ignore circular references
    }
  }
  
  return `${method}:${auth}:${pathWithQuery}${bodyKey}`;
}

/**
 * Get cached response if available and not expired
 */
function getCachedResponse<T>(cacheKey: string): T | null {
  const cached = requestCache.get(cacheKey) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  if (cached) {
    requestCache.delete(cacheKey);
  }
  return null;
}

/**
 * Store response in cache
 */
function setCachedResponse<T>(cacheKey: string, data: T, ttl: number): void {
  requestCache.set(cacheKey, {
    data,
    timestamp: Date.now(),
    expiresAt: Date.now() + ttl,
  });
}

/**
 * Clear cache entries matching a pattern
 */
export function clearCache(pattern?: string): void {
  if (!pattern) {
    requestCache.clear();
    return;
  }
  const regex = new RegExp(pattern);
  for (const key of requestCache.keys()) {
    if (regex.test(key)) {
      requestCache.delete(key);
    }
  }
}

/**
 * Sleep utility for retry backoff
 */
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Fetch with timeout
 */
async function fetchWithTimeout(
  path: string,
  options: RequestInit,
  timeout: number
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);
  
  try {
    const response = await fetch(path, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    return response;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError('Request timed out. Please check your connection.', 0, 'TIMEOUT');
    }
    throw error;
  }
}

/** Performs a request and returns the `data` field of a successful envelope. */
export async function apiRequest<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const json = await apiRequestRaw<{ data: T }>(path, options);
  return json.data;
}

/** Like apiRequest but returns the whole JSON envelope (data, meta, warning). */
export async function apiRequestRaw<T = Record<string, unknown>>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const retries = options.retries ?? 3;
  const timeout = options.timeout ?? 30000;
  const cacheTTL = options.cacheTTL ?? (method === 'GET' ? CACHE_TTL : 0);
  
  // Check cache for GET requests
  if (method === 'GET' && cacheTTL > 0) {
    const cacheKey = getCacheKey(path, options);
    
    // Return cached response if available
    const cached = getCachedResponse<T>(cacheKey);
    if (cached) {
      return cached;
    }
    
    // Deduplicate concurrent requests
    const pending = pendingRequests.get(cacheKey);
    if (pending) {
      return pending as Promise<T>;
    }
    
    // Create new request promise
    const requestPromise = executeRequest<T>(path, options, retries, timeout, cacheTTL);
    pendingRequests.set(cacheKey, requestPromise);
    
    try {
      const result = await requestPromise;
      return result;
    } finally {
      pendingRequests.delete(cacheKey);
    }
  }
  
  // Non-GET or non-cached requests
  return executeRequest<T>(path, options, retries, timeout, cacheTTL);
}

/**
 * Execute the actual HTTP request with retry logic
 */
async function executeRequest<T>(
  path: string,
  options: RequestOptions,
  retries: number,
  timeout: number,
  cacheTTL: number
): Promise<T> {
  const method = options.method ?? 'GET';
  let lastError: Error | null = null;
  
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      const token = options.auth === false ? null : getAdminToken();
      if (token) headers.Authorization = `Bearer ${token}`;

      let body: BodyInit | undefined;
      if (options.body instanceof FormData) {
        body = options.body;
      } else if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(options.body);
      }

      const res = await fetchWithTimeout(path, { method, headers, body }, timeout);

      let json: Record<string, unknown> | null = null;
      try {
        json = await res.json();
      } catch {
        // Non-JSON response (e.g. proxy error page)
      }

      if (!res.ok || !json || json.success === false) {
        const err = (json?.error ?? {}) as { code?: string; message?: string; messageKey?: string };
        if (res.status === 401 && token) {
          // Session expired or revoked: drop the token so the admin UI returns to login.
          setAdminToken(null);
        }
        throw new ApiError(err.message || `Request failed (${res.status})`, res.status, err.code || 'SERVER_ERROR', err.messageKey);
      }

      const result = json as T;
      
      // Cache successful GET responses
      if (method === 'GET' && cacheTTL > 0) {
        const cacheKey = getCacheKey(path, options);
        setCachedResponse(cacheKey, result, cacheTTL);
      }
      
      return result;
    } catch (error) {
      lastError = error instanceof Error ? error : new Error('Unknown error');
      
      // Don't retry on authentication errors or client errors (4xx)
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 403 || error.status === 404 || (error.status >= 400 && error.status < 500)) {
          throw error;
        }
      }
      
      // Don't retry if this was the last attempt
      if (attempt >= retries) {
        break;
      }
      
      // Exponential backoff: 500ms, 1s, 2s
      const backoffMs = Math.min(500 * Math.pow(2, attempt), 5000);
      await sleep(backoffMs);
    }
  }
  
  // All retries failed
  if (lastError instanceof ApiError) {
    throw lastError;
  }
  throw new ApiError(
    'Unable to reach the server. Check your connection and try again.',
    0,
    'NETWORK_ERROR'
  );
}

/** Surfaces a failed background save to the admin UI (AdminDashboard shows a toast). */
export function reportApiError(error: unknown): void {
  const message = error instanceof Error ? error.message : 'Something went wrong while saving.';
  console.error('[API]', error);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(API_ERROR_EVENT, { detail: { message } }));
  }
}

export function notifyDataChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
    // Clear cache on data changes to ensure fresh data on next fetch
    clearCache();
  }
}
