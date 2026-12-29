/**
 * Demo-mode API shim.
 * While Try Demo is active, mutating requests never hit MySQL — they are recorded
 * in sessionStorage JSON (`tts_demo_store`) and merged back into GET responses.
 * Exit demo clears the store.
 */

import { isDemoMode } from './demoMode';
import {
  applyDemoOverlay,
  demoDeleteRows,
  demoInsertRow,
  demoUpdateRows,
  demoUpsertRow,
  getDemoOnlyRows,
} from './demoStore';

const AUTH_WRITE_ALLOWLIST = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/refresh',
  '/api/v1/auth/logout',
  '/api/v1/auth/forgot-password',
  '/api/v1/auth/reset-password',
  '/api/v1/events/ticket',
]);

/** Resources that can receive ephemeral demo CRUD overlays. */
const PATH_TABLES: Array<{ match: RegExp; table: string }> = [
  { match: /^\/api\/v1\/appointments(?:\/|$)/, table: 'appointments' },
  { match: /^\/api\/v1\/offers(?:\/|$)/, table: 'offers' },
  { match: /^\/api\/v1\/services(?:\/|$)/, table: 'services' },
  { match: /^\/api\/v1\/categories(?:\/|$)/, table: 'categories' },
  { match: /^\/api\/v1\/professionals(?:\/|$)/, table: 'professionals' },
  { match: /^\/api\/v1\/salons(?:\/|$)/, table: 'salons' },
  { match: /^\/api\/v1\/admins(?:\/|$)/, table: 'admins' },
  { match: /^\/api\/v1\/insights\/campaigns(?:\/|$)/, table: 'insight_campaigns' },
  { match: /^\/api\/v1\/theme(?:\/|$)/, table: 'theme' },
  { match: /^\/api\/v1\/support(?:\/|$)/, table: 'support_requests' },
  { match: /^\/api\/v1\/notifications(?:\/|$)/, table: 'notifications' },
  { match: /^\/api\/v1\/policies(?:\/|$)/, table: 'policies' },
  { match: /^\/api\/v1\/customers(?:\/|$)/, table: 'customers' },
  { match: /^\/api\/v1\/profiles(?:\/|$)/, table: 'profiles' },
  { match: /^\/api\/v1\/uploads?(?:\/|$)/, table: 'uploads' },
];

function stripQuery(path: string): string {
  return String(path || '').split('?')[0] || '';
}

export function isDemoAuthWriteAllowed(path: string, method: string): boolean {
  const p = stripQuery(path);
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true;
  return AUTH_WRITE_ALLOWLIST.has(p);
}

export function shouldInterceptDemoWrite(path: string, method: string): boolean {
  if (!isDemoMode()) return false;
  const m = method.toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  return !isDemoAuthWriteAllowed(path, m);
}

export function resolveDemoTable(path: string): string | null {
  const p = stripQuery(path);
  for (const entry of PATH_TABLES) {
    if (entry.match.test(p)) return entry.table;
  }
  return null;
}

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : { value: parsed };
    } catch {
      return { raw: body };
    }
  }
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    const out: Record<string, unknown> = { _formData: true };
    body.forEach((value, key) => {
      if (typeof value === 'string') out[key] = value;
      else out[key] = (value as File).name || 'upload';
    });
    return out;
  }
  return {};
}

function extractIdFromPath(path: string): string | null {
  const parts = stripQuery(path).split('/').filter(Boolean);
  // /api/v1/<resource>/<id>/...
  if (parts.length >= 4) {
    const maybeId = parts[3];
    if (
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(maybeId) ||
      maybeId.startsWith('demo-')
    ) {
      return maybeId;
    }
  }
  return null;
}

function pathAction(path: string): string | null {
  const parts = stripQuery(path).split('/').filter(Boolean);
  // /api/v1/resource/:id/action
  if (parts.length >= 5) return parts[4];
  if (parts.length === 4 && !extractIdFromPath(path)) return parts[3];
  return null;
}

/**
 * Simulate a mutating API call against the ephemeral JSON demo store.
 * Never performs network I/O.
 */
export function handleDemoWrite<T = unknown>(
  path: string,
  method: string,
  body: BodyInit | null | undefined,
  salonId?: string
): T {
  const m = method.toUpperCase();
  const table = resolveDemoTable(path) || 'misc';
  const payload = parseBody(body);
  const id = extractIdFromPath(path);
  const action = pathAction(path);
  const now = new Date().toISOString();

  // Uploads / media — fake URL, no disk write
  if (table === 'uploads' || path.includes('/upload')) {
    const name = String(payload.file || payload.name || 'demo-upload');
    return {
      url: `https://demo.local/uploads/${encodeURIComponent(name)}`,
      path: `demo/${name}`,
      demo: true,
      note: 'Demo upload — not stored on the server.',
    } as T;
  }

  // Collection create
  if (m === 'POST' && !id && !action) {
    const row = demoInsertRow(table, {
      ...payload,
      salon_id: payload.salon_id ?? payload.salonId ?? salonId ?? null,
      status: payload.status ?? (table === 'insight_campaigns' ? 'draft' : payload.status),
      demo: true,
      _demoNote: 'Ephemeral demo row — discarded when you exit demo.',
    });
    // Campaign blast/create with action in body
    if (table === 'insight_campaigns' && String(payload.action || '').toLowerCase() === 'blast') {
      demoUpdateRows(table, { status: 'sent', sent_at: now, sent_count: Array.isArray(payload.customerIds) ? payload.customerIds.length : 0 }, { id: row.id });
      return {
        ...row,
        status: 'sent',
        sent_at: now,
        note: 'Demo blast simulated — no email or database write.',
        delivery: { sent: Array.isArray(payload.customerIds) ? payload.customerIds.length : 0, failed: 0, skipped: 0 },
      } as T;
    }
    if (table === 'insight_campaigns' && String(payload.action || '').toLowerCase() === 'schedule') {
      demoUpdateRows(table, { status: 'scheduled', scheduled_at: payload.scheduledAt || null }, { id: row.id });
      return { ...row, status: 'scheduled', note: 'Demo schedule saved locally only.' } as T;
    }
    return row as T;
  }

  // Nested action on an existing id: cancel / status / collect / etc.
  if (id && (m === 'POST' || m === 'PATCH' || m === 'PUT')) {
    const patch: Record<string, unknown> = { ...payload, demo: true };
    if (action === 'cancel' || action === 'cancel-group') {
      patch.status = 'cancelled';
      patch.cancelled_at = now;
    } else if (action === 'collect-cash' || action === 'collect') {
      patch.payment_status = 'paid';
      patch.paid_at = now;
    } else if (action === 'reschedule') {
      if (payload.start_at || payload.startAt) patch.start_at = payload.start_at ?? payload.startAt;
      if (payload.end_at || payload.endAt) patch.end_at = payload.end_at ?? payload.endAt;
      patch.status = payload.status ?? 'confirmed';
    } else if (action === 'status' || payload.status) {
      if (payload.status) patch.status = payload.status;
    }

    // Campaign update + optional blast/schedule/cancel
    if (table === 'insight_campaigns') {
      const campaignAction = String(payload.action || action || '').toLowerCase();
      if (campaignAction === 'blast') {
        patch.status = 'sent';
        patch.sent_at = now;
      } else if (campaignAction === 'schedule') {
        patch.status = 'scheduled';
        patch.scheduled_at = payload.scheduledAt || patch.scheduled_at;
      } else if (campaignAction === 'draft') {
        patch.status = 'draft';
      } else if (campaignAction === 'cancel') {
        patch.status = 'cancelled';
        patch.scheduled_at = null;
      }
    }

    demoUpdateRows(table, patch, { id });
    const fromInsert = getDemoOnlyRows(table).find((r) => r.id === id);
    return {
      id,
      ...(fromInsert || {}),
      ...patch,
      note: 'Demo update — stored in local JSON only until you exit demo.',
    } as T;
  }

  // Plain PATCH/PUT by id
  if (id && (m === 'PATCH' || m === 'PUT')) {
    const patch = { ...payload, demo: true };
    demoUpdateRows(table, patch, { id });
    return { id, ...patch, note: 'Demo update — local JSON only.' } as T;
  }

  // DELETE
  if (m === 'DELETE') {
    if (id) demoDeleteRows(table, { id });
    else demoDeleteRows(table, payload);
    return { ok: true, demo: true, note: 'Demo delete — local JSON only.' } as T;
  }

  // Fallback POST with id in body
  if (m === 'POST') {
    const row = demoUpsertRow(table, {
      ...payload,
      id: payload.id || id || undefined,
      salon_id: payload.salon_id ?? payload.salonId ?? salonId ?? null,
      demo: true,
    });
    return { ...row, note: 'Demo write — local JSON only.' } as T;
  }

  return {
    ok: true,
    demo: true,
    path,
    method: m,
    note: 'Demo action acknowledged — nothing written to the database.',
  } as T;
}

/**
 * Merge ephemeral demo mutations into a successful GET payload.
 */
export function applyDemoOverlayToPath(path: string, data: unknown): unknown {
  if (!isDemoMode()) return data;
  const table = resolveDemoTable(path);
  if (!table) return data;

  // Paginated list envelopes
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      const sourceItems = obj.items;
      const merged = applyDemoOverlay(table, sourceItems);
      const items = Array.isArray(merged) ? merged : sourceItems;
      const baseTotal = typeof obj.total === 'number' ? obj.total : sourceItems.length;
      const demoOnly = getDemoOnlyRows(table);
      const extra = demoOnly.filter((row) => !sourceItems.some((it) => (it as { id?: unknown }).id === row.id)).length;
      return { ...obj, items, total: Math.max(baseTotal, items.length) + Math.max(0, extra - (items.length - sourceItems.length)) };
    }
    if (Array.isArray(obj.data)) {
      return { ...obj, data: applyDemoOverlay(table, obj.data) };
    }
  }

  return applyDemoOverlay(table, data);
}
