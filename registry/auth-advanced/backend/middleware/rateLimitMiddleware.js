import { extractClientIp } from '../utils/ip.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export function createRateLimiter({ store, windowMs, max, keyPrefix = 'rl' }) {
  return async (req, res, next) => {
    try {
      const ip = extractClientIp(req);
      const key = `${keyPrefix}:${ip}`;
      const bucket = await store.increment(key, windowMs);
      const remaining = Math.max(max - bucket.count, 0);
      res.setHeader('X-RateLimit-Limit', String(max));
      res.setHeader('X-RateLimit-Remaining', String(remaining));

      if (bucket.count > max) {
        const retryAfter = Math.max(Math.ceil((bucket.resetAt - Date.now()) / 1000), 1);
        res.setHeader('Retry-After', String(retryAfter));
        return next(
          new AuthError(
            ERROR_CODES.RATE_LIMITED,
            'Too many requests. Please slow down and try again shortly.',
            429,
            { retryAfterSeconds: retryAfter },
          ),
        );
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
