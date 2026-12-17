import { generateRandomToken } from './crypto.js';

export function buildCookieOptions(config, overrides = {}) {
  const isNone = String(config.cookies.sameSite || 'lax').toLowerCase() === 'none';
  return {
    httpOnly: true,
    secure: isNone ? true : Boolean(config.cookies.secure),
    sameSite: config.cookies.sameSite || 'lax',
    path: '/',
    ...(config.cookies.domain ? { domain: config.cookies.domain } : {}),
    ...overrides,
  };
}

export function setAuthCookies(res, config, { accessToken, refreshToken, refreshMaxAgeMs, csrfToken }) {
  res.cookie(
    config.cookies.accessCookieName,
    accessToken,
    buildCookieOptions(config, { maxAge: config.tokens.accessTtlSeconds * 1000 }),
  );
  res.cookie(
    config.cookies.refreshCookieName,
    refreshToken,
    buildCookieOptions(config, { maxAge: refreshMaxAgeMs }),
  );

  if (csrfToken) {
    // CSRF token cookie is intentionally readable by JS so SPA clients can mirror it in X-CSRF-Token header
    // (double-submit cookie pattern) combined with Origin verification.
    res.cookie(
      config.cookies.csrfCookieName,
      csrfToken,
      buildCookieOptions(config, {
        httpOnly: false,
        maxAge: refreshMaxAgeMs,
      }),
    );
  }
}

export function clearAuthCookies(res, config) {
  const base = buildCookieOptions(config);
  res.clearCookie(config.cookies.accessCookieName, base);
  res.clearCookie(config.cookies.refreshCookieName, base);
  res.clearCookie(config.cookies.mfaPendingCookieName, base);
  res.clearCookie(config.cookies.csrfCookieName, { ...base, httpOnly: false });
}

export function issueCsrfToken(res, config) {
  const token = generateRandomToken(32);
  res.cookie(
    config.cookies.csrfCookieName,
    token,
    buildCookieOptions(config, {
      httpOnly: false,
      maxAge: 24 * 60 * 60 * 1000,
    }),
  );
  return token;
}
