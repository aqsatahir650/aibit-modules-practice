import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

/**
 * Rate limiter with automatic expired-bucket cleanup, max-entry bounding,
 * standard X-RateLimit-* headers, and an optional pluggable `store`
 * ({ increment(key, windowMs) => Promise<{ count, resetAt }> }) for Redis/multi-instance deployments.
 */
export function createRateLimiter({
  windowMs = 60000,
  max = 120,
  maxBuckets = 10000,
  disabled = false,
  store = null,
} = {}) {
  const buckets = new Map();
  let lastPrune = Date.now();

  function pruneExpired(now) {
    if (now - lastPrune < Math.min(windowMs, 30000) && buckets.size < maxBuckets) return;
    lastPrune = now;
    for (const [k, v] of buckets) {
      if (now >= v.resetAt) buckets.delete(k);
    }
    if (buckets.size > maxBuckets) {
      const overflow = buckets.size - maxBuckets;
      let removed = 0;
      for (const k of buckets.keys()) {
        buckets.delete(k);
        removed += 1;
        if (removed >= overflow) break;
      }
    }
  }

  function memoryIncrement(key, now) {
    pruneExpired(now);
    const existing = buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      const fresh = { count: 1, resetAt: now + windowMs };
      buckets.set(key, fresh);
      return fresh;
    }
    existing.count += 1;
    return existing;
  }

  return async function rateLimiter(req, res, next) {
    if (disabled) return next();
    try {
      const now = Date.now();
      const rawIp = req.ip || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'global';
      const key = `${rawIp}`;
      const entry = store ? await store.increment(key, windowMs) : memoryIncrement(key, now);
      const remaining = Math.max(0, max - entry.count);

      if (res?.setHeader) {
        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(remaining));
        res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));
      }

      if (entry.count > max) {
        const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
        if (res?.setHeader) res.setHeader('Retry-After', String(retryAfterSec));
        return next(
          new BookingError(
            429,
            ERROR_CODES.RATE_LIMIT_EXCEEDED,
            'Too many booking requests. Please try again shortly.'
          )
        );
      }
      return next();
    } catch {
      // Fail open on transient external store errors to avoid taking down bookings
      return next();
    }
  };
}
