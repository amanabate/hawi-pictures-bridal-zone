import { AUTH_CHANGED_EVENT, notifyDataChanged, reportApiError } from '@/lib/api-client';

/**
 * A client-side cache of server data for useSyncExternalStore.
 *
 * - Loads lazily on first subscription and reloads when the admin signs in/out.
 * - `mutate` applies an optimistic change immediately, sends the request, then
 *   either reconciles with the server response (and notifies DATA_CHANGED_EVENT listeners)
 *   or, on failure, reports the error and reloads the authoritative data.
 */
export interface ApiStore<T> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => T;
  set: (next: T) => void;
  reload: () => Promise<void>;
  mutate: <R>(
    optimistic: (current: T) => T,
    request: () => Promise<R>,
    reconcile?: (response: R, current: T) => T
  ) => void;
}

export function createApiStore<T>(initial: T, load: () => Promise<T>): ApiStore<T> {
  let data = initial;
  let state: 'idle' | 'loading' | 'loaded' = 'idle';
  let listeners: Array<() => void> = [];
  let generation = 0;

  const notify = () => listeners.forEach((l) => l());

  const set = (next: T) => {
    data = next;
    notify();
  };

  const reload = async () => {
    const gen = ++generation;
    state = 'loading';
    try {
      const next = await load();
      if (gen === generation) {
        state = 'loaded';
        set(next);
      }
    } catch (err) {
      if (gen === generation) state = 'idle';
      reportApiError(err);
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(AUTH_CHANGED_EVENT, () => {
      if (listeners.length > 0) void reload();
      else state = 'idle';
    });
  }

  return {
    subscribe(listener) {
      listeners.push(listener);
      if (state === 'idle') void reload();
      return () => {
        listeners = listeners.filter((l) => l !== listener);
      };
    },
    getSnapshot: () => data,
    set,
    reload,
    mutate(optimistic, request, reconcile) {
      set(optimistic(data));
      request()
        .then((response) => {
          if (reconcile) set(reconcile(response, data));
          notifyDataChanged();
        })
        .catch((err) => {
          reportApiError(err);
          void reload();
        });
    },
  };
}
