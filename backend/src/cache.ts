// Small in-memory TTL cache for external API responses.
//
// - Concurrent misses for the same key share one in-flight request.
// - Only successful results are stored: if `fetcher` throws, nothing is cached
//   and the caller falls back as before.
// - The store is capped; the oldest entry is evicted when full.
//
// Per-process only: a restart clears it, and multiple instances don't share it.

const MAX_ENTRIES = 500;

const store = new Map<string, { value: unknown; expiresAt: number }>();
const inFlight = new Map<string, Promise<unknown>>();

export const cached = async <T>(key: string, ttlMs: number, fetcher: () => Promise<T>): Promise<T> => {
  const hit = store.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value as T;
  if (hit) store.delete(key);

  const pending = inFlight.get(key);
  if (pending) return pending as Promise<T>;

  const request = fetcher()
    .then((value) => {
      if (store.size >= MAX_ENTRIES) {
        store.delete(store.keys().next().value as string);
      }
      store.set(key, { value, expiresAt: Date.now() + ttlMs });
      return value;
    })
    .finally(() => inFlight.delete(key));

  inFlight.set(key, request);
  return request;
};

export const MINUTE = 60 * 1000;
