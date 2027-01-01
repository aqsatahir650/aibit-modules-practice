import { BookingError, ERROR_CODES } from '../config/errorCodes.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Guards state-changing requests authenticated via browser cookies against CSRF.
 * Non-cookie (Bearer token / server-to-server) requests and safe methods pass through.
 */
export function createCsrfGuard({ allowedOrigins = [] } = {}) {
  const normalizedAllowed = new Set(allowedOrigins.map((o) => o.replace(/\/$/, '').toLowerCase()));

  return function csrfGuard(req, _res, next) {
    if (SAFE_METHODS.has(req.method)) return next();

    const hasCookieAuth = Boolean(req.headers.cookie && !req.headers.authorization);
    if (!hasCookieAuth) return next();

    // Custom non-simple request header guarantees CORS preflight
    if (req.headers['x-requested-with'] || req.headers['x-booking-csrf']) {
      return next();
    }

    const origin = req.headers.origin;
    const referer = req.headers.referer;
    const candidate = origin || (referer ? (() => {
      try {
        return new URL(referer).origin;
      } catch {
        return null;
      }
    })() : null);

    if (!candidate) {
      return next(new BookingError(403, ERROR_CODES.FORBIDDEN, 'Missing origin verification for cookie-authenticated request.'));
    }

    const normalizedCandidate = candidate.replace(/\/$/, '').toLowerCase();
    if (normalizedAllowed.has(normalizedCandidate)) return next();

    const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    try {
      const candidateHost = new URL(normalizedCandidate).host.toLowerCase();
      if (host && candidateHost === host) return next();
    } catch {
      // fall through to reject
    }

    return next(new BookingError(403, ERROR_CODES.FORBIDDEN, 'Cross-origin state-changing request rejected.'));
  };
}
