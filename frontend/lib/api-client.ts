/**
 * Client for the Laravel API. Requests go to same-origin /api/* and are proxied
 * to the backend by next.config.ts rewrites.
 */

const TOKEN_KEY = 'hawi_admin_token';
export const AUTH_CHANGED_EVENT = 'hawi:auth-changed';
export const API_ERROR_EVENT = 'hawi:api-error';
/** Fired after any successful admin save (the server writes audit-log entries). */
export const DATA_CHANGED_EVENT = 'hawi:data-changed';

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
}

/** Performs a request and returns the `data` field of a successful envelope. */
export async function apiRequest<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const json = await apiRequestRaw<{ data: T }>(path, options);
  return json.data;
}

/** Like apiRequest but returns the whole JSON envelope (data, meta, warning). */
export async function apiRequestRaw<T = Record<string, unknown>>(path: string, options: RequestOptions = {}): Promise<T> {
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

  let res: Response;
  try {
    res = await fetch(path, { method: options.method ?? 'GET', headers, body });
  } catch {
    throw new ApiError('Unable to reach the server. Check your connection and try again.', 0, 'NETWORK_ERROR');
  }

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

  return json as T;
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
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
}
