/**
 * Standalone credentialed Admin HTTP client with CSRF injection,
 * optional Bearer token provider (for separate admin backends),
 * X-Tenant-Id organization context header, and single-flight refresh.
 */

let inflightAdminRefresh = null;

function readCookie(name) {
  if (typeof document === 'undefined') return '';
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${encodeURIComponent(name)}=`));
  return match ? decodeURIComponent(match.split('=')[1]) : '';
}

export class AdminApiError extends Error {
  constructor(code, message, status, details = null) {
    super(message);
    this.name = 'AdminApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function createAdminHttpClient({ adminApiBaseUrl, getAccessToken = null, getTenantId = null }) {
  const baseUrl = String(adminApiBaseUrl || '/api/v1/auth').replace(/\/+$/, '');

  async function ensureCsrfToken() {
    const existing = readCookie('ua_csrf_token');
    if (existing) return existing;

    // Try standalone /admin/csrf first, falling back to /csrf
    let resp = await fetch(`${baseUrl}/admin/csrf`, { method: 'GET', credentials: 'include' });
    if (resp.status === 404) {
      resp = await fetch(`${baseUrl}/csrf`, { method: 'GET', credentials: 'include' });
    }
    const json = await resp.json().catch(() => ({}));
    return json?.data?.csrfToken || readCookie('ua_csrf_token') || '';
  }

  async function refreshSessionSingleFlight() {
    if (!inflightAdminRefresh) {
      inflightAdminRefresh = (async () => {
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
          throw new AdminApiError('SESSION_EXPIRED', 'Session refresh failed.', resp.status);
        }
        return true;
      })().finally(() => {
        inflightAdminRefresh = null;
      });
    }
    return inflightAdminRefresh;
  }

  async function request(path, options = {}, _retried = false) {
    const method = (options.method || 'GET').toUpperCase();
    const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
    const headers = new Headers(options.headers || {});

    if (options.body !== undefined && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    if (typeof getAccessToken === 'function') {
      const token = await getAccessToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }

    const activeTenantId = typeof getTenantId === 'function' ? getTenantId() : null;
    if (activeTenantId && !headers.has('X-Tenant-Id')) {
      headers.set('X-Tenant-Id', String(activeTenantId));
    }

    if (isMutation) {
      const csrfToken = await ensureCsrfToken();
      if (csrfToken) headers.set('X-CSRF-Token', csrfToken);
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
      !getAccessToken &&
      !path.startsWith('/refresh') &&
      Boolean(readCookie('ua_csrf_token'));

    if (canTryRefresh) {
      try {
        await refreshSessionSingleFlight();
        return request(path, options, true);
      } catch {
        throw new AdminApiError(
          json?.error?.code || 'UNAUTHORIZED',
          json?.error?.message || 'Administrative session expired.',
          401,
        );
      }
    }

    if (!resp.ok) {
      throw new AdminApiError(
        json?.error?.code || 'REQUEST_FAILED',
        json?.error?.message || `Admin request failed with status ${resp.status}.`,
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
  };
}
