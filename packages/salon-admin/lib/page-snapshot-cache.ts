/**
 * In-memory page snapshots so admin tab switches paint instantly
 * (Next.js unmounts route pages; React state alone cannot survive navigation).
 */
const TTL_MS = 5 * 60_000;
const store = new Map<string, { ts: number; data: unknown }>();

export function pageSnapshotKey(page: string, salonId?: string | null) {
  return `${page}::${salonId || 'all'}`;
}

export function getPageSnapshot<T>(key: string): T | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.ts > TTL_MS) {
    store.delete(key);
    return undefined;
  }
  return entry.data as T;
}

export function setPageSnapshot<T>(key: string, data: T) {
  store.set(key, { ts: Date.now(), data });
}

export function clearPageSnapshots(pagePrefix?: string) {
  if (!pagePrefix) {
    store.clear();
    return;
  }
  for (const key of [...store.keys()]) {
    if (key.startsWith(pagePrefix)) store.delete(key);
  }
}
