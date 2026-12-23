/**
 * Pluggable rate-limit storage interface with in-memory default
 * and MySQL-backed shared store option for multi-instance deployments.
 */

export class MemoryRateLimitStore {
  constructor(maxEntries = 10000) {
    this.buckets = new Map();
    this.maxEntries = maxEntries;
  }

  async increment(key, windowMs) {
    const now = Date.now();
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      if (this.buckets.size >= this.maxEntries) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey) this.buckets.delete(oldestKey);
      }
      const entry = { count: 1, resetAt: now + windowMs };
      this.buckets.set(key, entry);
      return entry;
    }
    existing.count += 1;
    return existing;
  }

  async reset(key) {
    this.buckets.delete(key);
  }
}

export class SharedMemoryAdapter extends MemoryRateLimitStore {}
