import {
  applyDemoOverlayToPath,
  handleDemoWrite,
  shouldInterceptDemoWrite,
} from "@/lib/demo/demoApi";
import { isDemoMode } from "@/lib/demo";

import { API_URL } from "@/lib/api-url";

type TokenStore = {
  getAccessToken: () => string | null;
  getRefreshToken: () => string | null;
  setTokens: (access: string, refresh: string) => void;
  clear: () => void;
};

const memory: { access: string | null; refresh: string | null } = { access: null, refresh: null };

const GET_CACHE_TTL_MS = 120_000;
const getCache = new Map<string, { data: unknown; ts: number }>();
const inflightGets = new Map<string, Promise<unknown>>();
let refreshPromise: Promise<boolean> | null = null;

function getCacheKey(path: string, salonId?: string) {
  return `${salonId || ""}::${path}`;
}

function shouldCacheGet(path: string, method: string) {
  if (method !== "GET") return false;
  if (path.includes("/availability")) return false;
  if (path.includes("/auth/refresh")) return false;
  // Live badges / panels must always hit the API (SSE + polling refresh).
  if (path.includes("/admin-notifications")) return false;
  if (path.includes("/notifications")) return false;
  if (path.includes("/support/count")) return false;
  // Outstanding dues gate must stay fresh (POS / Customers collect).
  if (path.includes("/payments/outstanding")) return false;
  return true;
}

export function peekApiGet<T = unknown>(path: string, salonId?: string): T | undefined {
  const entry = getCache.get(getCacheKey(path, salonId));
  if (!entry) return undefined;
  if (Date.now() - entry.ts > GET_CACHE_TTL_MS) return undefined;
  return entry.data as T;
}

export function invalidateApiGetCache(pathPart?: string) {
  if (!pathPart) {
    getCache.clear();
    return;
  }
  for (const key of [...getCache.keys()]) {
    if (key.includes(pathPart)) getCache.delete(key);
  }
}

export const tokenStore: TokenStore = {
  getAccessToken: () => (typeof window === "undefined" ? memory.access : localStorage.getItem("api_access_token")),
  getRefreshToken: () => (typeof window === "undefined" ? memory.refresh : localStorage.getItem("api_refresh_token")),
  setTokens: (access, refresh) => {
    memory.access = access;
    memory.refresh = refresh;
    if (typeof window !== "undefined") {
      localStorage.setItem("api_access_token", access);
      localStorage.setItem("api_refresh_token", refresh);
    }
  },
  clear: () => {
    memory.access = null;
    memory.refresh = null;
    invalidateApiGetCache();
    if (typeof window !== "undefined") {
      localStorage.removeItem("api_access_token");
      localStorage.removeItem("api_refresh_token");
    }
  },
};

function qs(query?: Record<string, string | number | boolean | undefined | null>) {
  if (!query) return "";
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  });
  const text = params.toString();
  return text ? `?${text}` : "";
}

function formatErrorDetails(details: unknown): string | null {
  if (!details) return null;
  if (typeof details === "string" && details.trim()) return details;
  if (typeof details !== "object") return null;
  const rec = details as {
    fieldErrors?: Record<string, unknown>;
    formErrors?: unknown[];
    sqlMessage?: string;
  };
  if (rec.fieldErrors) {
    const parts = Object.entries(rec.fieldErrors).flatMap(([key, messages]) => {
      const list = Array.isArray(messages) ? messages : [messages];
      return list.filter(Boolean).map((msg) => `${key.replace(/_/g, " ")}: ${msg}`);
    });
    if (parts.length) return parts.join(". ");
  }
  if (Array.isArray(rec.formErrors) && rec.formErrors.length) {
    return rec.formErrors.filter(Boolean).join(". ");
  }
  if (typeof rec.sqlMessage === "string" && rec.sqlMessage.trim()) return rec.sqlMessage;
  return null;
}

function humanizeApiError(json: { error?: { message?: string; details?: unknown } } | null, status: number) {
  const err = json?.error;
  const detailsMessage = formatErrorDetails(err?.details);
  const message = typeof err?.message === "string" ? err.message.trim() : "";
  // Prefer SQL hint when present (unknown column / missing migration).
  if (
    detailsMessage &&
    typeof err?.details === "object" &&
    err?.details &&
    "sqlMessage" in (err.details as Record<string, unknown>)
  ) {
    if (message && message !== "Invalid request" && message !== "Unexpected server error") {
      return `${message} — ${detailsMessage}`;
    }
    return detailsMessage;
  }
  if (message && message !== "Invalid request" && message !== "Unexpected server error") return message;
  if (detailsMessage) return detailsMessage;
  if (message) return message;
  if (status === 429) return "Too many requests. Please wait a moment.";
  if (status === 401) return "Your session expired. Please sign in again.";
  if (status === 403) return "You do not have permission to do that.";
  if (status === 404) return "That record was not found.";
  if (status === 409) return "This record already exists.";
  if (status === 422) return "This change is not allowed.";
  if (status === 503) return "The server was busy. Please try again.";
  return `Request failed (${status})`;
}

function shouldAttemptRefresh(path: string) {
  if (!path.startsWith("/api/v1/auth/")) return true;
  return path === "/api/v1/auth/me" || path === "/api/v1/auth/profile" || path.startsWith("/api/v1/auth/change-password");
}

async function refreshTokens() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const refresh = tokenStore.getRefreshToken();
    if (!refresh) return false;
    try {
      const response = await fetch(`${API_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: refresh }),
      });
      if (response.status === 401 || response.status === 403) {
        tokenStore.clear();
        return false;
      }
      const json = await response.json().catch(() => null);
      if (!response.ok || json?.success === false || !json?.data?.accessToken) return false;
      tokenStore.setTokens(json.data.accessToken, json.data.refreshToken);
      return true;
    } catch {
      return false;
    }
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit & { salonId?: string; raw?: boolean } = {},
  retried = false,
): Promise<T> {
  const { salonId, raw: _raw, ...fetchInit } = init;
  const method = (fetchInit.method || "GET").toUpperCase();
  const cacheable = shouldCacheGet(path, method);
  const cacheKey = getCacheKey(path, salonId);

  // Try Demo: mutating calls stay in session JSON — never touch MySQL / Stripe / mail jobs.
  if (shouldInterceptDemoWrite(path, method)) {
    invalidateApiGetCache();
    return handleDemoWrite<T>(path, method, fetchInit.body, salonId);
  }

  if (method !== "GET") {
    invalidateApiGetCache();
  } else if (cacheable) {
    const cached = peekApiGet<T>(path, salonId);
    if (cached !== undefined) {
      return (isDemoMode() ? (applyDemoOverlayToPath(path, cached) as T) : cached);
    }
    const pending = inflightGets.get(cacheKey);
    if (pending) return pending as Promise<T>;
  }

  const headers = new Headers(fetchInit.headers);
  if (!headers.has("Content-Type") && !(fetchInit.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const token = tokenStore.getAccessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (salonId) headers.set("X-Salon-Id", salonId);

  const load = (async () => {
    const response = await fetch(`${API_URL}${path}`, { ...fetchInit, headers });
    if (response.status === 401 && !retried && shouldAttemptRefresh(path) && (await refreshTokens())) {
      inflightGets.delete(cacheKey);
      return apiRequest<T>(path, init, true);
    }
    const contentType = response.headers.get("content-type") ?? "";
    const json = contentType.includes("application/json") ? await response.json().catch(() => null) : null;
    if (!response.ok || json?.success === false) {
      const message = humanizeApiError(json, response.status);
      const error = new Error(message) as Error & { status?: number; code?: string; details?: unknown };
      error.status = response.status;
      error.code = json?.error?.code;
      error.details = json?.error?.details;
      throw error;
    }
    let data = (json?.data ?? json) as T;
    if (isDemoMode() && method === "GET") {
      data = applyDemoOverlayToPath(path, data) as T;
    }
    if (cacheable) {
      getCache.set(cacheKey, { data, ts: Date.now() });
    }
    return data;
  })();

  if (cacheable) {
    inflightGets.set(cacheKey, load);
    try {
      return await load;
    } finally {
      inflightGets.delete(cacheKey);
    }
  }

  return load;
}

export function apiUrl() {
  return API_URL;
}

/** Short-lived SSE ticket (preferred over putting access_token in the EventSource URL). */
export async function eventsTicket() {
  return apiRequest<{ ticket: string; expiresInSeconds?: number }>("/api/v1/events/ticket", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

/**
 * Build SSE stream URL. Prefers `?ticket=...` from POST /events/ticket;
 * falls back to `access_token` only if the ticket endpoint fails (compat).
 */
export async function eventsUrl() {
  const params = new URLSearchParams();
  try {
    const data = await eventsTicket();
    if (data?.ticket) params.set("ticket", data.ticket);
  } catch {
    const token = tokenStore.getAccessToken();
    if (token) params.set("access_token", token);
  }
  const query = params.toString();
  return `${API_URL}/api/v1/events/stream${query ? `?${query}` : ""}`;
}

export function asList<T = any>(data: unknown): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: T[] }).items;
  }
  return [];
}

export async function fetchAllPages<T = any>(
  load: (page: number, pageSize: number) => Promise<unknown>,
  pageSize = 100,
  maxPages = 30
): Promise<T[]> {
  const all: T[] = [];
  const limit = Math.max(1, maxPages);
  for (let page = 1; page <= limit; page += 1) {
    const items = asList<T>(await load(page, pageSize));
    all.push(...items);
    if (items.length < pageSize) break;
  }
  return all;
}

/** Load page 1 immediately, then optionally continue remaining pages in the background. */
export async function fetchFirstPageThenRest<T = any>(
  load: (page: number, pageSize: number) => Promise<unknown>,
  opts?: {
    pageSize?: number;
    maxPages?: number;
    onFirstPage?: (items: T[]) => void;
    onUpdate?: (items: T[]) => void;
  }
): Promise<T[]> {
  const pageSize = opts?.pageSize ?? 100;
  const maxPages = opts?.maxPages ?? 30;
  const first = asList<T>(await load(1, pageSize));
  opts?.onFirstPage?.(first);
  if (first.length < pageSize) {
    opts?.onUpdate?.(first);
    return first;
  }
  const rest = await fetchAllPages<T>(
    (page, size) => load(page + 1, size),
    pageSize,
    Math.max(0, maxPages - 1)
  );
  const all = [...first, ...rest];
  opts?.onUpdate?.(all);
  return all;
}

/**
 * Exhaustive pager for Insights (and similar full-ledger views).
 * Uses backend MAX_PAGE_SIZE (500) and continues until the last short page,
 * with a high safety ceiling so silent truncation cannot hide history.
 */
export async function fetchAllPagesExhaustive<T = any>(
  load: (page: number, pageSize: number) => Promise<unknown>,
  opts?: { pageSize?: number; maxPages?: number }
): Promise<{ items: T[]; truncated: boolean; reportedTotal: number | null }> {
  const pageSize = Math.min(500, Math.max(1, opts?.pageSize ?? 500));
  const maxPages = Math.max(1, opts?.maxPages ?? 400); // up to 200k rows
  const all: T[] = [];
  let reportedTotal: number | null = null;

  for (let page = 1; page <= maxPages; page += 1) {
    const raw = await load(page, pageSize);
    if (raw && typeof raw === "object" && "total" in (raw as object)) {
      const total = Number((raw as { total?: unknown }).total);
      if (Number.isFinite(total)) reportedTotal = total;
    }
    const items = asList<T>(raw);
    all.push(...items);
    if (items.length < pageSize) {
      return {
        items: all,
        truncated: reportedTotal != null ? all.length < reportedTotal : false,
        reportedTotal,
      };
    }
  }

  return {
    items: all,
    truncated: reportedTotal != null ? all.length < reportedTotal : true,
    reportedTotal,
  };
}

type EventListener = (type: string, payload: unknown) => void;

const eventListeners = new Set<EventListener>();
let sharedSource: EventSource | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let lastEventToken: string | null = null;

export function isEventsConnected() {
  return sharedSource?.readyState === EventSource.OPEN;
}

function notifyEventListeners(type: string, payload: unknown) {
  eventListeners.forEach((listener) => {
    try {
      listener(type, payload);
    } catch {
      /* ignore listener errors */
    }
  });
}

function closeEventSource() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  sharedSource?.close();
  sharedSource = null;
}

function openEventSource() {
  if (typeof window === "undefined") return;
  const token = tokenStore.getAccessToken();
  if (!token) return;
  if (sharedSource && lastEventToken === token && sharedSource.readyState !== EventSource.CLOSED) {
    return;
  }

  closeEventSource();
  lastEventToken = token;
  void (async () => {
    try {
      const url = await eventsUrl();
      if (!tokenStore.getAccessToken() || eventListeners.size === 0) return;
      // Another open may have won while we awaited the ticket
      if (sharedSource && sharedSource.readyState !== EventSource.CLOSED) return;
      const source = new EventSource(url);
      sharedSource = source;

      const handle = (type: string) => (event: MessageEvent) => {
        try {
          notifyEventListeners(type, event.data ? JSON.parse(event.data) : null);
        } catch {
          notifyEventListeners(type, event.data);
        }
      };

      source.addEventListener("ready", handle("ready"));
      source.addEventListener("notification.created", handle("notification.created"));
      source.addEventListener("admin_notification.created", handle("admin_notification.created"));
      source.addEventListener("support.changed", handle("support.changed"));
      source.addEventListener("catalog.changed", (event) => {
        invalidateApiGetCache();
        handle("catalog.changed")(event);
      });
      source.onopen = () => notifyEventListeners("connected", null);
      source.onerror = () => {
        source.close();
        if (sharedSource === source) sharedSource = null;
        if (eventListeners.size === 0) return;
        reconnectTimer = setTimeout(async () => {
          await refreshTokens().catch(() => false);
          if (eventListeners.size === 0 || !tokenStore.getAccessToken()) return;
          openEventSource();
        }, 4000);
      };
    } catch {
      if (eventListeners.size === 0) return;
      reconnectTimer = setTimeout(() => openEventSource(), 4000);
    }
  })();
}

export function subscribeEvents(onEvent: EventListener): () => void {
  eventListeners.add(onEvent);
  openEventSource();
  if (isEventsConnected()) {
    queueMicrotask(() => onEvent("connected", null));
  }
  return () => {
    eventListeners.delete(onEvent);
    if (eventListeners.size === 0) closeEventSource();
  };
}

export const api = {
  login: async (email: string, password: string) => {
    const data = await apiRequest<{ accessToken: string; refreshToken: string; actor: Record<string, unknown> }>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, audience: "admin" }),
    });
    tokenStore.setTokens(data.accessToken, data.refreshToken);
    return data;
  },
  logout: async () => {
    const refresh = tokenStore.getRefreshToken();
    if (refresh) {
      try {
        await apiRequest("/api/v1/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: refresh }) });
      } catch {
        /* still clear local tokens */
      }
    }
    tokenStore.clear();
  },
  me: () => apiRequest("/api/v1/auth/me"),
  profile: () => apiRequest("/api/v1/auth/profile"),
  updateProfile: (body: Record<string, unknown>) => apiRequest("/api/v1/auth/profile", { method: "PATCH", body: JSON.stringify(body) }),
  emailPolicy: () => apiRequest("/api/v1/auth/email-policy"),
  forgotPassword: (email: string) => apiRequest("/api/v1/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
  verifyResetOtp: (email: string, code: string) =>
    apiRequest("/api/v1/auth/verify-reset-otp", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    }),
  resetPassword: (token: string, password: string) =>
    apiRequest("/api/v1/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) }),
  eventsTicket,
  changePassword: (currentPassword: string, nextPassword: string) =>
    apiRequest("/api/v1/auth/change-password", { method: "POST", body: JSON.stringify({ currentPassword, nextPassword }) }),
  /** HQ: set Branch Admin password for a selected salon (verifies HQ current password). */
  setSalonAdminPassword: (salonId: string, currentPassword: string, nextPassword: string) =>
    apiRequest(`/api/v1/salons/${salonId}/admin-password`, {
      method: "POST",
      body: JSON.stringify({ currentPassword, nextPassword }),
    }),
  salons: (includeDeleted = false) => apiRequest(`/api/v1/salons${includeDeleted ? "?includeDeleted=true" : ""}`),
  salon: (id: string) => apiRequest(`/api/v1/salons/${id}`),
  createSalon: (body: Record<string, unknown>) => apiRequest("/api/v1/salons", { method: "POST", body: JSON.stringify(body) }),
  /** Atomic branch + Branch Admin create (single DB transaction). */
  createSalonWithAdmin: (body: Record<string, unknown>) =>
    apiRequest("/api/v1/salons/with-admin", { method: "POST", body: JSON.stringify(body) }),
  updateSalon: (id: string, body: Record<string, unknown>) => apiRequest(`/api/v1/salons/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSalon: (id: string) => apiRequest(`/api/v1/salons/${id}`, { method: "DELETE" }),
  checkAdminEmailAvailable: (email: string) =>
    apiRequest<{ available: boolean; message?: string }>(
      `/api/v1/admins/email-available?email=${encodeURIComponent(email.trim())}`
    ),
  categories: (salonId?: string, includeAllHq = false) =>
    apiRequest(`/api/v1/categories${includeAllHq ? "?includeAllHq=true" : ""}`, { salonId }),
  createCategory: (body: Record<string, unknown>, salonId?: string) =>
    apiRequest("/api/v1/categories", { method: "POST", body: JSON.stringify(body), salonId }),
  updateCategory: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/categories/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteCategory: (id: string) => apiRequest(`/api/v1/categories/${id}`, { method: "DELETE" }),
  services: (salonId?: string, includeInactive = false, includeAllHq = false) => {
    const params = new URLSearchParams();
    if (includeInactive) params.set("includeInactive", "true");
    if (includeAllHq) params.set("includeAllHq", "true");
    const q = params.toString();
    return apiRequest(`/api/v1/services${q ? `?${q}` : ""}`, { salonId });
  },
  branchServices: (salonId: string) => apiRequest<string[]>(`/api/v1/salons/${salonId}/branch-services`),
  toggleBranchService: (salonId: string, serviceId: string, enabled: boolean) =>
    apiRequest(`/api/v1/salons/${salonId}/branch-services/toggle`, {
      method: "POST",
      body: JSON.stringify({ serviceId, enabled }),
    }),
  batchBranchServices: (
    salonId: string,
    payload: {
      categoryId?: string;
      enableAll?: boolean;
      disableAll?: boolean;
      serviceIds?: string[];
      enabled?: boolean;
    }
  ) =>
    apiRequest(`/api/v1/salons/${salonId}/branch-services/batch`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  createService: (body: Record<string, unknown>, salonId?: string) =>
    apiRequest("/api/v1/services", { method: "POST", body: JSON.stringify(body), salonId }),
  updateService: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/services/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteService: (id: string) => apiRequest(`/api/v1/services/${id}`, { method: "DELETE" }),
  professionals: (salonId?: string, includeInactive = false) =>
    apiRequest(`/api/v1/professionals${includeInactive ? "?includeInactive=true" : ""}`, { salonId }),
  createProfessional: (body: Record<string, unknown>, salonId?: string) =>
    apiRequest("/api/v1/professionals", { method: "POST", body: JSON.stringify(body), salonId }),
  updateProfessional: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/professionals/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  setSpecializations: (
    id: string,
    categoryIds: string[],
    exclusions?: Record<string, string[]>
  ) =>
    apiRequest(`/api/v1/professionals/${id}/specializations`, {
      method: "PUT",
      body: JSON.stringify({ categoryIds, exclusions: exclusions || {} }),
    }),
  schedule: (id: string) => apiRequest(`/api/v1/professionals/${id}/schedule`),
  saveSchedule: (id: string, schedule: unknown) =>
    apiRequest(`/api/v1/professionals/${id}/schedule`, { method: "PUT", body: JSON.stringify(schedule) }),
  appointments: (query?: Record<string, string | number | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/appointments${qs(query)}`, { salonId }),
  appointmentsLedger: (query?: Record<string, string | number | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/appointments/ledger${qs(query)}`, { salonId }),
  paymentsLedgerSummary: (query?: Record<string, string | number | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/appointments/payments-summary${qs(query)}`, { salonId }),
  dashboardOverview: (query?: Record<string, string | number | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/dashboard/overview${qs(query)}`, { salonId }),
  reportsDetail: (from: string, to: string, salonId?: string) =>
    apiRequest(`/api/v1/reports/detail?from=${from}&to=${to}`, { salonId }),
  branchesSummary: (query?: Record<string, string | number | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/branches/summary${qs(query)}`, { salonId }),
  customersSummary: (salonId?: string) => apiRequest(`/api/v1/customers/summary`, { salonId }),
  /** Lightweight KPI/tab aggregates — no full ledger download. */
  appointmentsSummary: (
    query?: Record<string, string | number | undefined>,
    salonId?: string
  ) => apiRequest(`/api/v1/appointments/summary${qs(query)}`, { salonId }),
  /** Desk POS: CRM busy windows across all branches for a date. */
  customerBusy: (
    query: {
      date: string;
      salonId: string;
      customerUserId?: string;
      excludeAppointmentId?: string;
      phone?: string;
      email?: string;
    },
    salonId?: string
  ) => apiRequest(`/api/v1/appointments/customer-busy${qs(query)}`, { salonId: salonId || query.salonId }),
  /** Desk POS: create-parity overlap check (catalog durations). */
  customerOverlapCheck: (body: Record<string, unknown>, salonId?: string) =>
    apiRequest("/api/v1/appointments/customer-overlap-check", {
      method: "POST",
      body: JSON.stringify(body),
      salonId,
    }),
  appointment: <T = any>(id: string) => apiRequest<T>(`/api/v1/appointments/${id}`),
  createAppointment: (body: Record<string, unknown>, salonId?: string) =>
    apiRequest("/api/v1/appointments", { method: "POST", body: JSON.stringify(body), salonId }),
  cancelAppointment: (id: string, body: Record<string, unknown> = {}) =>
    apiRequest(`/api/v1/appointments/${id}/cancel`, { method: "POST", body: JSON.stringify(body) }),
  rescheduleAppointment: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/appointments/${id}/reschedule`, { method: "POST", body: JSON.stringify(body) }),
  adminAdjustAppointment: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/appointments/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  notifyAppointmentAdminChange: (id: string, body: { message: string; title?: string }) =>
    apiRequest(`/api/v1/appointments/${id}/notify-admin-change`, { method: "POST", body: JSON.stringify(body) }),
  updateAppointmentStatus: (
    id: string,
    status: string,
    opts?: { reason?: string; notifyCustomer?: boolean }
  ) =>
    apiRequest(`/api/v1/appointments/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({
        status,
        ...(opts?.reason ? { reason: opts.reason } : {}),
        ...(opts?.notifyCustomer === false ? { notifyCustomer: false } : {}),
      }),
    }),
  availability: (
    date: string,
    professionalIds: string[],
    opts?: {
      durationMinutes?: number;
      salonId?: string;
      excludeAppointmentId?: string;
      excludeAppointmentIds?: string[];
      includeUserBusy?: boolean;
      customerUserId?: string;
    }
  ) => {
    const params = new URLSearchParams({
      date,
      professionalIds: professionalIds.join(","),
    });
    if (opts?.durationMinutes) params.set("durationMinutes", String(opts.durationMinutes));
    if (opts?.salonId) params.set("salonId", opts.salonId);
    if (opts?.excludeAppointmentId) params.set("excludeAppointmentId", opts.excludeAppointmentId);
    if (opts?.excludeAppointmentIds?.length) {
      params.set("excludeAppointmentIds", opts.excludeAppointmentIds.join(","));
    }
    if (opts?.includeUserBusy) params.set("includeUserBusy", "1");
    if (opts?.customerUserId) params.set("customerUserId", opts.customerUserId);
    return apiRequest(`/api/v1/appointments/availability?${params.toString()}`);
  },
  payments: (query?: Record<string, string | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/payments${qs(query)}`, { salonId }),
  refund: (appointmentId: string, applyPolicy = true) =>
    apiRequest("/api/v1/payments/refunds", {
      method: "POST",
      body: JSON.stringify({ appointmentId, applyPolicy }),
    }),
  cancelPreview: (id: string) => apiRequest(`/api/v1/appointments/${id}/cancel-preview`),
  cancelGroupPreview: (groupId: string) =>
    apiRequest(`/api/v1/appointments/group/${groupId}/cancel-preview`),
  missedPreview: (id: string) => apiRequest(`/api/v1/appointments/${id}/missed-preview`),
  reschedulePreview: (id: string) => apiRequest(`/api/v1/appointments/${id}/reschedule-preview`),
  cancelGroup: (groupId: string, body: Record<string, unknown> = {}) =>
    apiRequest(`/api/v1/appointments/group/${groupId}/cancel`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  /** Mark cash visit collected (visit share for offer packages) without changing status. */
  collectCash: (id: string) =>
    apiRequest(`/api/v1/appointments/${id}/collect-cash`, { method: "POST", body: "{}" }),
  quoteBooking: (body: Record<string, unknown>) =>
    apiRequest("/api/v1/bookings/quote", { method: "POST", body: JSON.stringify(body) }),
  validatePromo: (code: string) =>
    apiRequest("/api/v1/promos/validate", { method: "POST", body: JSON.stringify({ code }) }),
  policies: (salonId?: string) => apiRequest("/api/v1/policies", { salonId }),
  savePolicies: (body: Record<string, unknown>, salonId?: string) =>
    apiRequest("/api/v1/policies", { method: "PUT", body: JSON.stringify(body), salonId }),
  theme: () => apiRequest(`/api/v1/theme?t=${Date.now()}`),
  saveTheme: (body: { mode: "default" | "custom"; colors?: Record<string, string> | null }) =>
    apiRequest("/api/v1/theme", { method: "PUT", body: JSON.stringify(body) }),
  resetTheme: () => apiRequest("/api/v1/theme/reset", { method: "POST" }),
  themePresets: () => apiRequest("/api/v1/theme/presets"),
  createThemePreset: (body: { name: string; colors?: Record<string, string> }) =>
    apiRequest("/api/v1/theme/presets", { method: "POST", body: JSON.stringify(body) }),
  updateThemePreset: (id: string, body: { name?: string; colors?: Record<string, string> }) =>
    apiRequest(`/api/v1/theme/presets/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteThemePreset: (id: string) =>
    apiRequest(`/api/v1/theme/presets/${id}`, { method: "DELETE" }),
  offers: (salonId?: string) => apiRequest("/api/v1/offers", { salonId }),
  /** SQL aggregates for offer booking badges (no appointment dump). */
  offerBookedCounts: (query?: { from?: string }, salonId?: string) =>
    apiRequest(`/api/v1/offers/booked-counts${qs(query)}`, { salonId }),
  createOffer: (body: Record<string, unknown>, salonId?: string) =>
    apiRequest("/api/v1/offers", { method: "POST", body: JSON.stringify(body), salonId }),
  updateOffer: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/offers/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteOffer: (id: string) => apiRequest(`/api/v1/offers/${id}`, { method: "DELETE" }),
  reviews: (salonId?: string) => apiRequest("/api/v1/reviews", { salonId }),
  setReviewHidden: (id: string, isHidden: boolean) =>
    apiRequest(`/api/v1/reviews/${id}`, { method: "PATCH", body: JSON.stringify({ isHidden }) }),
  favoriteSummary: (salonId?: string) =>
    apiRequest<{ services: Record<string, number>; professionals: Record<string, number> }>(
      "/api/v1/favorites/summary",
      { salonId }
    ),
  serviceFavoriters: (serviceId: string, salonId?: string) =>
    apiRequest<{ serviceId: string; userIds: string[]; count: number }>(
      `/api/v1/favorites/services/${serviceId}/users`,
      { salonId }
    ),
  notifications: (query?: Record<string, string | number | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/admin-notifications${qs(query)}`, { salonId }),
  markNotificationRead: (id: string) => apiRequest(`/api/v1/admin-notifications/${id}/read`, { method: "PATCH" }),
  support: (salonId?: string, query?: Record<string, string | number | undefined>) =>
    apiRequest(`/api/v1/support${qs(query)}`, { salonId }),
  supportCount: (salonId?: string) => apiRequest<{ openCount: number }>("/api/v1/support/count", { salonId }),
  updateSupport: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/support/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  customers: (query?: Record<string, string | number | undefined>, salonId?: string) =>
    apiRequest(`/api/v1/customers${qs(query)}`, { salonId }),
  customer: (id: string) => apiRequest(`/api/v1/customers/${id}`),
  setCustomerStatus: (
    id: string,
    status: "active" | "inactive",
    opts?: { applyPolicy?: boolean; cancelOpen?: boolean },
  ) =>
    apiRequest(`/api/v1/customers/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, ...opts }),
    }),
  /** Soft-limit outstanding cash policy fees for a customer (or current user). */
  outstandingFees: (query?: { userId?: string; salonId?: string }, salonId?: string) =>
    apiRequest(`/api/v1/payments/outstanding${qs(query as any)}`, {
      salonId: salonId || query?.salonId,
    }),
  outstandingFeeCustomers: (salonId?: string) =>
    apiRequest("/api/v1/payments/outstanding/customers", { salonId }),
  collectOutstandingFees: (
    body: { userId: string; feeIds?: string[]; salonId?: string },
    salonId?: string
  ) =>
    apiRequest("/api/v1/payments/outstanding/collect", {
      method: "POST",
      body: JSON.stringify(body),
      salonId: salonId || body.salonId,
    }),
  waiveOutstandingFees: (
    body: { userId: string; feeIds?: string[]; reason: string; salonId?: string },
    salonId?: string
  ) =>
    apiRequest("/api/v1/payments/outstanding/waive", {
      method: "POST",
      body: JSON.stringify(body),
      salonId: salonId || body.salonId,
    }),
  createOutstandingFeesIntent: (body: {
    userId?: string;
    feeIds?: string[];
    currency?: string;
  }) =>
    apiRequest("/api/v1/payments/outstanding/intent", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  confirmOutstandingFees: (body: {
    paymentIntentId: string;
    userId?: string;
    feeIds?: string[];
  }) =>
    apiRequest("/api/v1/payments/outstanding/confirm", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  admins: () => apiRequest("/api/v1/admins"),
  createAdmin: (body: Record<string, unknown>) => apiRequest("/api/v1/admins", { method: "POST", body: JSON.stringify(body) }),
  updateAdmin: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/v1/admins/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  reportsSummary: (from: string, to: string, salonId?: string) =>
    apiRequest(`/api/v1/reports/summary?from=${from}&to=${to}`, { salonId }),
  reportsProfessionals: (from: string, to: string, salonId?: string) =>
    apiRequest(`/api/v1/reports/professionals?from=${from}&to=${to}`, { salonId }),
  insightCampaigns: (salonId?: string) =>
    apiRequest<Array<Record<string, unknown>>>("/api/v1/insights/campaigns", { salonId }),
  getInsightCampaign: (id: string, salonId?: string) =>
    apiRequest<Record<string, unknown>>(`/api/v1/insights/campaigns/${id}`, { salonId }),
  createInsightCampaign: (
    body: {
      action: "draft" | "schedule" | "blast";
      channel: string;
      message: string;
      title?: string;
      audienceKey?: string;
      customerIds: string[];
      discountPercent?: number;
      expectedResponseRate?: number;
      predictedRevenue?: number;
      scheduledAt?: string | null;
      emailCustomization?: {
        subject: string;
        preheader?: string;
        headline?: string;
        htmlBody: string;
        ctaLabel?: string;
        ctaUrl?: string;
        greeting?: string;
      } | null;
    },
    salonId?: string,
  ) =>
    apiRequest<Record<string, unknown>>("/api/v1/insights/campaigns", {
      method: "POST",
      body: JSON.stringify(body),
      salonId,
    }),
  updateInsightCampaign: (
    id: string,
    body: {
      action: "draft" | "schedule" | "blast";
      channel: string;
      message: string;
      title?: string;
      audienceKey?: string;
      customerIds: string[];
      discountPercent?: number;
      expectedResponseRate?: number;
      predictedRevenue?: number;
      scheduledAt?: string | null;
      emailCustomization?: {
        subject: string;
        preheader?: string;
        headline?: string;
        htmlBody: string;
        ctaLabel?: string;
        ctaUrl?: string;
        greeting?: string;
      } | null;
    },
    salonId?: string,
  ) =>
    apiRequest<Record<string, unknown>>(`/api/v1/insights/campaigns/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      salonId,
    }),
  cancelInsightCampaign: (id: string, salonId?: string) =>
    apiRequest<Record<string, unknown>>(`/api/v1/insights/campaigns/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({}),
      salonId,
    }),
  upload: async (file: File, bucket: string, salonId?: string) => {
    const form = new FormData();
    form.append("file", file);
    form.append("bucket", bucket);
    return apiRequest("/api/v1/uploads", { method: "POST", body: form, salonId });
  },
};

/** Load payments only for the given appointment IDs (batched; avoids full ledger download). */
export async function fetchPaymentsForAppointmentIds(
  appointmentIds: string[],
  salonId?: string,
  chunkSize = 200
): Promise<any[]> {
  const ids = Array.from(new Set(appointmentIds.filter(Boolean)));
  if (!ids.length) return [];
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const rows = asList<any>(
      await api.payments({ appointmentIds: chunk.join(",") }, salonId)
    );
    out.push(...rows);
  }
  return out;
}
