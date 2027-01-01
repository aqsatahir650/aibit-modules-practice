/**
 * Credentialed HTTP client with automatic CSRF header injection and
 * single-flight refresh handling to prevent concurrent refresh races.
 */

let inflightRefreshPromise = null;

function getCookieValue(name) {
  if (typeof document === 'undefined') return '';
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${encodeURIComponent(name)}=`));
  return match ? decodeURIComponent(match.split('=')[1]) : '';
}

export class ApiClientError extends Error {
  constructor(code, message, status, details = null) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function createHttpClient(apiBaseUrl) {
  const baseUrl = String(apiBaseUrl).replace(/\/+$/, '');

  async function ensureCsrfToken() {
    let token = getCookieValue('ua_csrf_token');
    if (token) return token;
    const resp = await fetch(`${baseUrl}/csrf`, {
      method: 'GET',
      credentials: 'include',
    });
    const json = await resp.json().catch(() => ({}));
    return json?.data?.csrfToken || getCookieValue('ua_csrf_token') || '';
  }

  async function refreshSessionSingleFlight() {
    if (!inflightRefreshPromise) {
      inflightRefreshPromise = (async () => {
        const csrfToken = await ensureCsrfToken();
        const resp = await fetch(`${baseUrl}/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
          },
        });
        if (!resp.ok) {
          throw new ApiClientError('SESSION_EXPIRED', 'Session refresh failed.', resp.status);
        }
        return true;
      })().finally(() => {
        inflightRefreshPromise = null;
      });
    }
    return inflightRefreshPromise;
  }

  async function request(path, options = {}, _retried = false) {
    const method = (options.method || 'GET').toUpperCase();
    const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    const headers = new Headers(options.headers || {});

    if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body !== undefined) {
      headers.set('Content-Type', 'application/json');
    }

    if (isMutation) {
      const csrfToken = await ensureCsrfToken();
      if (csrfToken) {
        headers.set('X-CSRF-Token', csrfToken);
      }
    }

    const resp = await fetch(`${baseUrl}${path}`, {
      ...options,
      method,
      headers,
      credentials: 'include',
      body:
        options.body && !(options.body instanceof FormData) && typeof options.body !== 'string'
          ? JSON.stringify(options.body)
          : options.body,
    });

    const json = await resp.json().catch(() => ({}));

    const canTryRefresh =
      resp.status === 401 &&
      !_retried &&
      !path.startsWith('/login') &&
      !path.startsWith('/refresh') &&
      !path.startsWith('/mfa/challenge') &&
      !path.startsWith('/forgot-password') &&
      !path.startsWith('/reset-password') &&
      (path !== '/me' || json?.error?.code === 'TOKEN_EXPIRED' || Boolean(getCookieValue('ua_csrf_token')));

    if (canTryRefresh) {
      try {
        await refreshSessionSingleFlight();
        return request(path, options, true);
      } catch {
        throw new ApiClientError(
          json?.error?.code || 'UNAUTHORIZED',
          json?.error?.message || 'Session expired.',
          401,
        );
      }
    }

    if (!resp.ok) {
      throw new ApiClientError(
        json?.error?.code || 'REQUEST_FAILED',
        json?.error?.message || `Request failed with status ${resp.status}.`,
        resp.status,
        json?.error?.details || null,
      );
    }

    return json?.data ?? json;
  }

  return {
    get: (path, opts) => request(path, { ...opts, method: 'GET' }),
    post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
    put: (path, body, opts) => request(path, { ...opts, method: 'PUT', body }),
    patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
    delete: (path, body, opts) => request(path, { ...opts, method: 'DELETE', body }),
    refreshSessionSingleFlight,
  };
}
