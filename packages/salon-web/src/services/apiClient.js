import { getGuestCartToken } from "../utils/guestCartToken";

import { API_URL } from "../config/apiUrl";

const ACCESS_KEY = "api_access_token";
const REFRESH_KEY = "api_refresh_token";
const ACCESS_EXPIRES_AT_KEY = "api_access_expires_at";
/** Cross-tab mutex so only one tab rotates the refresh token at a time. */
const REFRESH_LOCK_KEY = "api_refresh_lock";
/** Bumped on every login/logout/refresh so other tabs can sync via the `storage` event. */
export const AUTH_REVISION_KEY = "api_auth_revision";

function bumpAuthRevision() {
  try {
    localStorage.setItem(AUTH_REVISION_KEY, String(Date.now()));
  } catch {
    /* private mode / quota */
  }
}

/** Decode JWT exp (ms) without verifying — client expiry hint only. */
function readJwtExpMs(token) {
  if (!token || typeof token !== "string") return null;
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 === 0 ? b64 : b64 + "=".repeat(4 - (b64.length % 4));
    const decoded = globalThis.atob(pad);
    const payload = JSON.parse(decoded);
    return typeof payload?.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function resolveAccessExpiresAt(accessToken, expiresInSec) {
  const fromServer = Number(expiresInSec);
  if (Number.isFinite(fromServer) && fromServer > 0) {
    return Date.now() + fromServer * 1000;
  }
  return readJwtExpMs(accessToken);
}

export function getApiTokens() {
  const expiresRaw = localStorage.getItem(ACCESS_EXPIRES_AT_KEY);
  const accessExpiresAt = expiresRaw ? Number(expiresRaw) : null;
  return {
    access: localStorage.getItem(ACCESS_KEY),
    refresh: localStorage.getItem(REFRESH_KEY),
    accessExpiresAt: Number.isFinite(accessExpiresAt) ? accessExpiresAt : null,
  };
}

/**
 * Always replace both tokens on login/refresh (backend rotates refresh).
 * @param {string} access
 * @param {string} refresh
 * @param {{ expiresIn?: number }} [meta]
 */
export function setApiTokens(access, refresh, meta = {}) {
  if (access) localStorage.setItem(ACCESS_KEY, access);
  if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  if (access) {
    const at = resolveAccessExpiresAt(access, meta?.expiresIn);
    if (at != null) localStorage.setItem(ACCESS_EXPIRES_AT_KEY, String(at));
    else localStorage.removeItem(ACCESS_EXPIRES_AT_KEY);
  }
  bumpAuthRevision();
}

export function clearApiTokens() {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(ACCESS_EXPIRES_AT_KEY);
  try {
    localStorage.removeItem(REFRESH_LOCK_KEY);
  } catch {
    /* ignore */
  }
  bumpAuthRevision();
}

function notifyAuthSessionExpired() {
  if (typeof window === "undefined") return;
  // Demo mode has no real tokens — never treat missing auth as a logout.
  try {
    // Lazy import avoided: sync check via localStorage flag (same key as demoMode.js)
    if (localStorage.getItem("tts_demo_mode") === "true") return;
    if (sessionStorage.getItem("tts_demo_mode") === "true") return;
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new CustomEvent("auth_session_expired"));
  } catch {
    /* empty */
  }
}

export function isAccessTokenExpiringSoon(accessToken, skewSec = 60, accessExpiresAt = null) {
  if (!accessToken) return true;
  const expMs =
    accessExpiresAt != null && Number.isFinite(Number(accessExpiresAt))
      ? Number(accessExpiresAt)
      : readJwtExpMs(accessToken);
  if (expMs == null) return true;
  return Date.now() >= expMs - skewSec * 1000;
}

export function apiUrl() {
  return API_URL;
}

/** Short-lived SSE ticket (preferred over putting access_token in the EventSource URL). */
export async function eventsTicket() {
  return apiRequest("/api/v1/events/ticket", { method: "POST", body: {} });
}

/**
 * Build SSE stream URL. Prefers `?ticket=...` from POST /events/ticket;
 * falls back to `access_token` only if the ticket endpoint fails (compat).
 */
export async function eventsUrl(salonId) {
  const params = new URLSearchParams();
  try {
    const data = await eventsTicket();
    if (data?.ticket) params.set("ticket", data.ticket);
  } catch {
    const { access } = getApiTokens();
    if (access) params.set("access_token", access);
  }
  if (salonId) params.set("salonId", salonId);
  const query = params.toString();
  return `${API_URL}/api/v1/events/stream${query ? `?${query}` : ""}`;
}

function qs(query = {}) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  });
  const text = params.toString();
  return text ? `?${text}` : "";
}

let refreshPromise = null;

/** Cross-tab refresh coordination — refresh tokens rotate; only one tab may refresh. */
const REFRESH_LOCK_TTL_MS = 10000;
const TAB_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

function readRefreshLock() {
  try {
    const raw = localStorage.getItem(REFRESH_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.owner || !parsed?.at) return null;
    return parsed;
  } catch {
    return null;
  }
}

function tryAcquireRefreshLock() {
  try {
    const now = Date.now();
    const existing = readRefreshLock();
    if (existing && existing.owner !== TAB_ID && now - existing.at < REFRESH_LOCK_TTL_MS) {
      return false;
    }
    const lock = { owner: TAB_ID, at: now };
    localStorage.setItem(REFRESH_LOCK_KEY, JSON.stringify(lock));
    const verify = readRefreshLock();
    return !!(verify && verify.owner === TAB_ID);
  } catch {
    return true; // private mode — fall back to single-tab refreshPromise
  }
}

function releaseRefreshLock() {
  try {
    const existing = readRefreshLock();
    if (existing?.owner === TAB_ID) {
      localStorage.removeItem(REFRESH_LOCK_KEY);
    }
  } catch {
    /* ignore */
  }
}

function hasUsableAccess(tokens = getApiTokens()) {
  return !!(
    tokens.access &&
    !isAccessTokenExpiringSoon(tokens.access, 60, tokens.accessExpiresAt)
  );
}

/** Wait for another tab to finish rotating tokens into localStorage. */
async function waitForPeerRefresh(refreshUsed, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const tokens = getApiTokens();
    if (!tokens.refresh && !tokens.access) return false;
    if (tokens.refresh && tokens.refresh !== refreshUsed && tokens.access) {
      return true;
    }
    if (hasUsableAccess(tokens)) return true;
    await new Promise((r) => setTimeout(r, 120));
  }
  return hasUsableAccess() || !!(getApiTokens().refresh && getApiTokens().refresh !== refreshUsed);
}

async function performTokenRefresh() {
  // Peer tab may have finished while we waited for the lock.
  const before = getApiTokens();
  if (hasUsableAccess(before)) return true;
  if (!before.refresh) return false;
  const refreshUsed = before.refresh;

  try {
    const response = await fetch(`${API_URL}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: refreshUsed }),
    });
    if (response.status === 401 || response.status === 403) {
      const current = getApiTokens();
      // Peer already rotated — adopt their tokens instead of wiping the session.
      if (current.refresh && current.refresh !== refreshUsed && current.access) {
        return true;
      }
      if (current.refresh === refreshUsed) {
        clearApiTokens();
        notifyAuthSessionExpired();
      }
      return false;
    }
    const json = await response.json().catch(() => null);
    if (!response.ok || json?.success === false || !json?.data?.accessToken) {
      const current = getApiTokens();
      if (current.refresh && current.refresh !== refreshUsed && current.access) {
        return true;
      }
      return false;
    }
    setApiTokens(json.data.accessToken, json.data.refreshToken, {
      expiresIn: json.data.expiresIn,
    });
    return true;
  } catch {
    const current = getApiTokens();
    if (current.refresh && current.refresh !== refreshUsed && current.access) {
      return true;
    }
    return false;
  }
}

async function refreshTokensOnce() {
  const initial = getApiTokens();
  if (hasUsableAccess(initial)) return true;
  if (!initial.refresh) return false;
  const refreshUsed = initial.refresh;

  const runExclusive = async () => {
    if (hasUsableAccess()) return true;
    return performTokenRefresh();
  };

  // Prefer Web Locks when available (Chrome/Edge); falls back to localStorage lock.
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    try {
      return await navigator.locks.request("timeless-api-token-refresh", runExclusive);
    } catch {
      /* fall through */
    }
  }

  if (!tryAcquireRefreshLock()) {
    const peerOk = await waitForPeerRefresh(refreshUsed);
    if (peerOk) return true;
    if (!tryAcquireRefreshLock()) {
      return waitForPeerRefresh(refreshUsed);
    }
  }

  try {
    return await runExclusive();
  } finally {
    releaseRefreshLock();
  }
}

async function refreshTokens() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = refreshTokensOnce().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

/** Proactive refresh when access expires within ~60s. Does not force logout if refresh works. */
export async function ensureValidSession() {
  const { access, refresh, accessExpiresAt } = getApiTokens();
  if (!access && !refresh) return false;
  if (access && !isAccessTokenExpiringSoon(access, 60, accessExpiresAt)) return true;
  if (!refresh) return false;
  return refreshTokens();
}

function hasStoredSessionTokens() {
  const tokens = getApiTokens();
  return !!(tokens.access || tokens.refresh);
}

export async function apiRequest(
  path,
  { method = "GET", body, salonId, headers: extra, isForm, skipAuth = false } = {},
  retried = false
) {
  const headers = { ...(extra || {}) };
  if (!isForm) headers["Content-Type"] = "application/json";

  if (!skipAuth && !retried) {
    await ensureValidSession().catch(() => false);
  }

  if (!skipAuth) {
    const { access } = getApiTokens();
    if (access) headers.Authorization = `Bearer ${access}`;
  }
  if (salonId) headers["X-Salon-Id"] = salonId;

  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body == null ? undefined : isForm ? body : JSON.stringify(body),
  });

  if (response.status === 401 && !retried && !skipAuth) {
    const refreshed = await refreshTokens();
    if (refreshed) {
      return apiRequest(path, { method, body, salonId, headers: extra, isForm, skipAuth }, true);
    }
    // Only force login when tokens are actually gone (not a cross-tab / network blip).
    if (!hasStoredSessionTokens()) {
      notifyAuthSessionExpired();
    }
  }

  const json = await response.json().catch(() => null);

  if (response.status === 403 && json?.error?.message === "Account is inactive") {
    clearApiTokens();
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("account_deactivated", { detail: { message: json.error.message } })
      );
    }
  }

  if (!response.ok || json?.success === false) {
    const err = new Error(json?.error?.message || `API ${response.status}`);
    err.details = json?.error?.details;
    err.code = json?.error?.code;
    err.status = response.status;
    throw err;
  }
  return json.data;
}

export const api = {
  register: (payload) =>
    apiRequest("/api/v1/auth/register", {
      method: "POST",
      body: { ...payload, audience: "customer_web" },
      skipAuth: true,
    }),
  login: async (email, password) => {
    const data = await apiRequest("/api/v1/auth/login", {
      method: "POST",
      body: { email, password, audience: "customer_web" },
      skipAuth: true,
    });
    setApiTokens(data.accessToken, data.refreshToken, { expiresIn: data.expiresIn });
    return data;
  },
  oauth: async (payload) => {
    const data = await apiRequest("/api/v1/auth/oauth", {
      method: "POST",
      body: { ...payload, audience: "customer_web" },
      skipAuth: true,
    });
    setApiTokens(data.accessToken, data.refreshToken, { expiresIn: data.expiresIn });
    return data;
  },
  logout: async () => {
    const { refresh } = getApiTokens();
    if (refresh) {
      try {
        await apiRequest("/api/v1/auth/logout", {
          method: "POST",
          body: { refreshToken: refresh },
          skipAuth: true,
        });
      } catch {
        /* ignore */
      }
    }
    clearApiTokens();
  },
  verifyEmail: (token, email) =>
    apiRequest("/api/v1/auth/verify-email", {
      method: "POST",
      body: email ? { token, code: token, email } : { token, code: token },
    }),
  emailPolicy: () => apiRequest("/api/v1/auth/email-policy"),
  resendVerification: (email) =>
    apiRequest("/api/v1/auth/resend-verification", { method: "POST", body: { email } }),
  forgotPassword: (email) =>
    apiRequest("/api/v1/auth/forgot-password", { method: "POST", body: { email } }),
  resetPassword: (token, password) =>
    apiRequest("/api/v1/auth/reset-password", { method: "POST", body: { token, password } }),
  verifyResetOtp: (email, code) =>
    apiRequest("/api/v1/auth/verify-reset-otp", { method: "POST", body: { email, code } }),
  deleteAccount: (password) =>
    apiRequest("/api/v1/auth/delete-account", { method: "POST", body: { password } }),
  changePassword: (currentPassword, nextPassword) => {
    const body = { nextPassword };
    if (currentPassword) body.currentPassword = currentPassword;
    return apiRequest("/api/v1/auth/change-password", { method: "POST", body });
  },
  me: () => apiRequest("/api/v1/auth/me"),
  profile: () => apiRequest("/api/v1/auth/profile"),
  updateProfile: (body) => apiRequest("/api/v1/auth/profile", { method: "PATCH", body }),
  // Public catalog reads: never block on token refresh (new-tab race was wiping these).
  salons: () => apiRequest("/api/v1/salons", { skipAuth: true }),
  salon: (id) => apiRequest(`/api/v1/salons/${id}`, { skipAuth: true }),
  categories: (salonId) => apiRequest("/api/v1/categories", { salonId, skipAuth: true }),
  services: (salonId, includeInactive = false) =>
    apiRequest(`/api/v1/services${includeInactive ? "?includeInactive=true" : ""}`, {
      salonId,
      skipAuth: true,
    }),
  professionals: (salonId, includeInactive = false) =>
    apiRequest(`/api/v1/professionals${includeInactive ? "?includeInactive=true" : ""}`, {
      salonId,
      skipAuth: true,
    }),
  schedule: (id) => apiRequest(`/api/v1/professionals/${id}/schedule`),
  availability: (date, professionalIds, opts = {}) => {
    const params = new URLSearchParams({
      date,
      professionalIds: (professionalIds || []).join(","),
    });
    if (opts.durationMinutes) params.set("durationMinutes", String(opts.durationMinutes));
    if (opts.salonId) params.set("salonId", opts.salonId);
    if (opts.excludeAppointmentId) {
      params.set("excludeAppointmentId", String(opts.excludeAppointmentId));
    }
    if (Array.isArray(opts.excludeAppointmentIds) && opts.excludeAppointmentIds.length) {
      params.set("excludeAppointmentIds", opts.excludeAppointmentIds.join(","));
    }
    if (opts.includeUserBusy) params.set("includeUserBusy", "true");
    if (opts.includeDiagnostics) params.set("includeDiagnostics", "1");
    if (opts.suggestAlternatives) params.set("suggestAlternatives", "1");
    if (opts.includeCartConflicts) params.set("includeCartConflicts", "1");
    if (opts.editingCartItemId) {
      params.set("editingCartItemId", String(opts.editingCartItemId));
    }
    const guestHeaders = {};
    const guest = getGuestCartToken();
    if (guest) guestHeaders["X-Guest-Cart-Token"] = guest;
    return apiRequest(`/api/v1/appointments/availability?${params.toString()}`, {
      salonId: opts.salonId,
      headers: guestHeaders,
    });
  },
  appointments: (query, salonId) => apiRequest(`/api/v1/appointments${qs(query)}`, { salonId }),
  appointment: (id) => apiRequest(`/api/v1/appointments/${id}`),
  book: (payload, salonId) =>
    apiRequest("/api/v1/appointments", {
      method: "POST",
      body: payload,
      salonId,
      headers: {
        "Idempotency-Key":
          payload?.idempotencyKey ||
          `web-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      },
    }),
  durationSplitPreview: (body, salonId) =>
    apiRequest("/api/v1/appointments/duration-split-preview", {
      method: "POST",
      body,
      salonId,
    }),
  cancelAppointment: (id, body = {}) =>
    apiRequest(`/api/v1/appointments/${id}/cancel`, { method: "POST", body }),
  cancelPreview: (id) => apiRequest(`/api/v1/appointments/${id}/cancel-preview`),
  cancelGroupPreview: (groupId) =>
    apiRequest(`/api/v1/appointments/group/${groupId}/cancel-preview`),
  reschedulePreview: (id) => apiRequest(`/api/v1/appointments/${id}/reschedule-preview`),
  missedPreview: (id) => apiRequest(`/api/v1/appointments/${id}/missed-preview`),
  cancelGroup: (groupId, body = {}) =>
    apiRequest(`/api/v1/appointments/group/${groupId}/cancel`, { method: "POST", body }),
  mainBooking: (mainIdOrRef) =>
    apiRequest(`/api/v1/main-bookings/${encodeURIComponent(String(mainIdOrRef))}`),
  cancelMainBooking: (mainIdOrRef, body = {}) =>
    apiRequest(`/api/v1/main-bookings/${encodeURIComponent(String(mainIdOrRef))}/cancel`, {
      method: "POST",
      body,
    }),
  rescheduleAppointment: (id, body) =>
    apiRequest(`/api/v1/appointments/${id}/reschedule`, { method: "POST", body }),
  confirmPayment: (id, paymentIntentId) =>
    apiRequest(`/api/v1/appointments/${id}/confirm-payment`, {
      method: "POST",
      body: { paymentIntentId },
    }),
  confirmRescheduleFee: (id, paymentIntentId) =>
    apiRequest(`/api/v1/appointments/${id}/confirm-reschedule-fee`, {
      method: "POST",
      body: { paymentIntentId },
    }),
  createPaymentIntent: (body) =>
    apiRequest("/api/v1/payments/intents", {
      method: "POST",
      body,
      headers: {
        "Idempotency-Key":
          body?.idempotencyKey ||
          `web-pi-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      },
    }),
  createRescheduleFee: (body) =>
    apiRequest("/api/v1/payments/reschedule-fee", { method: "POST", body }),
  /** Cash cancel/reschedule dues summary for the signed-in customer (BUG-027). */
  outstandingFees: (query) =>
    apiRequest(`/api/v1/payments/outstanding${qs(query)}`),
  createOutstandingFeesIntent: (body = {}) =>
    apiRequest("/api/v1/payments/outstanding/intent", {
      method: "POST",
      body,
      headers: {
        "Idempotency-Key":
          body?.idempotencyKey ||
          `web-dues-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      },
    }),
  confirmOutstandingFees: (body) =>
    apiRequest("/api/v1/payments/outstanding/confirm", { method: "POST", body }),
  quoteBooking: (body) => apiRequest("/api/v1/bookings/quote", { method: "POST", body }),
  validatePromo: (code) =>
    apiRequest("/api/v1/promos/validate", { method: "POST", body: { code } }),
  policies: (salonId) => apiRequest("/api/v1/policies", { salonId }),
  offers: (salonId) => apiRequest("/api/v1/offers", { salonId }),
  reviews: (salonId) => apiRequest("/api/v1/reviews", { salonId }),
  addReview: (body) => apiRequest("/api/v1/reviews", { method: "POST", body }),
  favorites: () => apiRequest("/api/v1/favorites"),
  toggleFavoriteService: (serviceId, professionalId) => {
    const body = { serviceId };
    if (professionalId) body.professionalId = professionalId;
    return apiRequest("/api/v1/favorites/services", { method: "POST", body });
  },
  toggleFavoriteProfessional: (professionalId) =>
    apiRequest("/api/v1/favorites/professionals", {
      method: "POST",
      body: { professionalId },
    }),
  toggleFavoriteAppointment: (appointmentIdOrBody, appointmentData) => {
    const body =
      appointmentIdOrBody && typeof appointmentIdOrBody === "object"
        ? appointmentIdOrBody
        : {
            appointmentId: appointmentIdOrBody || undefined,
            appointmentData: appointmentData || undefined,
          };
    return apiRequest("/api/v1/favorites/appointments", { method: "POST", body });
  },
  deleteFavoriteAppointment: (id) =>
    apiRequest(`/api/v1/favorites/appointments/${id}`, { method: "DELETE" }),
  notifications: (query) => apiRequest(`/api/v1/notifications${qs(query)}`),
  markNotificationRead: (id) =>
    apiRequest(`/api/v1/notifications/${id}/read`, { method: "PATCH" }),
  legal: (salonId) => apiRequest(`/api/v1/legal${qs({ salonId })}`),
  legalPrivacyPolicy: (salonId) =>
    apiRequest(`/api/v1/legal/privacy-policy${qs({ salonId })}`),
  legalTermsOfService: (salonId) =>
    apiRequest(`/api/v1/legal/terms-of-service${qs({ salonId })}`),
  legalTermsOfUse: (salonId) =>
    apiRequest(`/api/v1/legal/terms-of-use${qs({ salonId })}`),
  legalContact: (salonId) => apiRequest(`/api/v1/legal/contact${qs({ salonId })}`),
  support: () => apiRequest("/api/v1/support"),
  createSupport: (body) => apiRequest("/api/v1/support", { method: "POST", body }),
  /** Browser File upload */
  upload: async (file, bucket = "profile-images") => {
    const form = new FormData();
    form.append("file", file);
    form.append("bucket", bucket);
    return apiRequest("/api/v1/uploads", { method: "POST", body: form, isForm: true });
  },
  eventsTicket: () => apiRequest("/api/v1/events/ticket", { method: "POST", body: {} }),
  theme: () => apiRequest("/api/v1/theme", { skipAuth: true }),
  getTheme: () => apiRequest("/api/v1/theme", { skipAuth: true }),
};

/**
 * SSE catalog updates — returns unsubscribe().
 * Uses ticket when possible; falls back to access_token query.
 */
export function subscribeCatalogEvents(salonId, onEvent) {
  let closed = false;
  let source = null;
  let retryTimer = null;

  const connect = async () => {
    if (closed) return;
    try {
      const url = await eventsUrl(salonId);
      source = new EventSource(url);
      source.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (typeof onEvent === "function") onEvent(data);
        } catch {
          if (typeof onEvent === "function") onEvent(ev.data);
        }
      };
      source.onerror = () => {
        try {
          source?.close();
        } catch {
          /* empty */
        }
        source = null;
        if (!closed) {
          clearTimeout(retryTimer);
          retryTimer = setTimeout(connect, 4000);
        }
      };
    } catch {
      if (!closed) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(connect, 4000);
      }
    }
  };

  connect();

  return () => {
    closed = true;
    clearTimeout(retryTimer);
    try {
      source?.close();
    } catch {
      /* empty */
    }
  };
}
