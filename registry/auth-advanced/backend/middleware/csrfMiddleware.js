import { timingSafeEqualHex } from '../utils/crypto.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function createCsrfMiddleware(config) {
  const allowedOrigins = new Set(
    [config.appUrl, ...(config.corsOrigins || [])]
      .filter(Boolean)
      .map((u) => {
        try {
          return new URL(u).origin;
        } catch {
          return u;
        }
      }),
  );

  return (req, _res, next) => {
    if (!config.csrf?.enabled || SAFE_METHODS.has(req.method)) {
      return next();
    }

    // 1. Validate Origin header if present (required in browser SameSite=None contexts)
    const originHeader = req.headers.origin;
    if (originHeader && !allowedOrigins.has(originHeader)) {
      return next(new AuthError(ERROR_CODES.CSRF_INVALID, 'Request origin is not permitted.', 403));
    }

    // 2. If Bearer authorization header is used explicitly without auth cookies, skip double-submit cookie check
    const hasAuthCookie = Boolean(req.cookies?.[config.cookies.accessCookieName] || req.cookies?.[config.cookies.refreshCookieName]);
    const hasBearer = String(req.headers.authorization || '').startsWith('Bearer ');
    if (hasBearer && !hasAuthCookie) {
      return next();
    }

    // 3. Verify double-submit CSRF token
    const cookieToken = req.cookies?.[config.cookies.csrfCookieName];
    const headerName = config.csrf.headerName || 'x-csrf-token';
    const headerToken = req.headers[headerName.toLowerCase()];

    if (!cookieToken || !headerToken || !timingSafeEqualHex(String(cookieToken), String(headerToken))) {
      return next(new AuthError(ERROR_CODES.CSRF_INVALID, 'Invalid or missing CSRF token.', 403));
    }

    return next();
  };
}
