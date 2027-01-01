/**
 * Ephemeral Try Demo mutation log.
 * Persisted as JSON in sessionStorage while demo is active; wiped on exit.
 * Never written to MySQL.
 */
const DEMO_STORE_KEY = 'tts_demo_store';

export type DemoMutation =
  | { type: 'insert'; table: string; row: Record<string, unknown> }
  | { type: 'update'; table: string; filters: Record<string, unknown>; patch: Record<string, unknown> }
  | { type: 'delete'; table: string; filters: Record<string, unknown> }
  | { type: 'upsert'; table: string; row: Record<string, unknown>; onConflict?: string };

interface DemoStoreState {
  version: 1;
  mutations: DemoMutation[];
  updatedAt: string | null;
}

function emptyStore(): DemoStoreState {
  return { version: 1, mutations: [], updatedAt: null };
}

function readStore(): DemoStoreState {
  if (typeof window === 'undefined') return emptyStore();
  try {
    const raw = sessionStorage.getItem(DEMO_STORE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Partial<DemoStoreState>;
    return {
      version: 1,
      mutations: Array.isArray(parsed?.mutations) ? parsed.mutations : [],
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return emptyStore();
  }
}

function writeStore(state: DemoStoreState): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(
      DEMO_STORE_KEY,
      JSON.stringify({ ...state, version: 1, updatedAt: new Date().toISOString() })
    );
  } catch {
    // sessionStorage full or unavailable
  }
}

/** Debug / export helper — returns the raw JSON overlay used during demo. */
export function getDemoStoreSnapshot(): DemoStoreState {
  return readStore();
}

export function clearDemoStore(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(DEMO_STORE_KEY);
  } catch {
    // ignore
  }
}

function pushMutation(mutation: DemoMutation): void {
  const state = readStore();
  state.mutations.push(mutation);
  state.updatedAt = new Date().toISOString();
  writeStore(state);
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `demo-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function rowMatchesFilters(row: Record<string, unknown>, filters: Record<string, unknown>): boolean {
  return Object.entries(filters).every(([key, value]) => {
    if (value === undefined) return true;
    if (Array.isArray(value)) {
      return value.includes(row[key]);
    }
    return row[key] === value;
  });
}

export function demoInsertRow(table: string, row: Record<string, unknown>): Record<string, unknown> {
  const now = new Date().toISOString();
  const record: Record<string, unknown> = {
    ...row,
    id: row.id ?? generateId(),
    created_at: row.created_at ?? now,
    updated_at: row.updated_at ?? now,
  };
  pushMutation({ type: 'insert', table, row: record });
  return record;
}

export function demoUpdateRows(
  table: string,
  patch: Record<string, unknown>,
  filters: Record<string, unknown>
): void {
  pushMutation({
    type: 'update',
    table,
    filters,
    patch: { ...patch, updated_at: patch.updated_at ?? new Date().toISOString() },
  });
}

export function demoDeleteRows(table: string, filters: Record<string, unknown>): void {
  pushMutation({ type: 'delete', table, filters });
}

export function demoUpsertRow(
  table: string,
  row: Record<string, unknown>,
  onConflict?: string
): Record<string, unknown> {
  const now = new Date().toISOString();
  const record: Record<string, unknown> = {
    ...row,
    id: row.id ?? generateId(),
    created_at: row.created_at ?? now,
    updated_at: row.updated_at ?? now,
  };
  pushMutation({ type: 'upsert', table, row: record, onConflict });
  return record;
}

function applyMutationsToRows(
  table: string,
  rows: Record<string, unknown>[]
): Record<string, unknown>[] {
  const state = readStore();
  let result = [...rows];

  for (const mutation of state.mutations) {
    if (mutation.type === 'insert' && mutation.table === table) {
      const exists = result.some((r) => r.id === mutation.row.id);
      if (!exists) result.push({ ...mutation.row });
    }

    if (mutation.type === 'upsert' && mutation.table === table) {
      const conflictKey = mutation.onConflict ?? 'id';
      const conflictValue = mutation.row[conflictKey];
      const idx = result.findIndex((r) => r[conflictKey] === conflictValue);
      if (idx >= 0) {
        result[idx] = { ...result[idx], ...mutation.row };
      } else {
        result.push({ ...mutation.row });
      }
    }

    if (mutation.type === 'update' && mutation.table === table) {
      result = result.map((row) =>
        rowMatchesFilters(row, mutation.filters) ? { ...row, ...mutation.patch } : row
      );
    }

    if (mutation.type === 'delete' && mutation.table === table) {
      result = result.filter((row) => !rowMatchesFilters(row, mutation.filters));
    }
  }

  return result;
}

function applyMutationsToSingleRow(
  table: string,
  row: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!row) {
    const inserts = readStore().mutations.filter(
      (m): m is Extract<DemoMutation, { type: 'insert' }> =>
        m.type === 'insert' && m.table === table
    );
    return inserts.length ? { ...inserts[inserts.length - 1].row } : null;
  }
  const [merged] = applyMutationsToRows(table, [row]);
  return merged ?? null;
}

/** Merge demo mutations into a Supabase read result. */
export function applyDemoOverlay(table: string, data: unknown): unknown {
  if (data === null || data === undefined) {
    const inserts = readStore().mutations.filter(
      (m): m is Extract<DemoMutation, { type: 'insert' | 'upsert' }> =>
        (m.type === 'insert' || m.type === 'upsert') && m.table === table
    );
    if (inserts.length === 0) return data;
    const last = inserts[inserts.length - 1];
    return { ...last.row };
  }

  if (Array.isArray(data)) {
    return applyMutationsToRows(
      table,
      data as Record<string, unknown>[]
    );
  }

  if (typeof data === 'object') {
    return applyMutationsToSingleRow(table, data as Record<string, unknown>);
  }

  return data;
}

/** Return demo-only rows for a table (inserts not yet in real results). */
export function getDemoOnlyRows(table: string): Record<string, unknown>[] {
  const state = readStore();
  const rows: Record<string, unknown>[] = [];

  for (const mutation of state.mutations) {
    if (mutation.type === 'insert' && mutation.table === table) {
      rows.push({ ...mutation.row });
    }
    if (mutation.type === 'upsert' && mutation.table === table) {
      const conflictKey = mutation.onConflict ?? 'id';
      const idx = rows.findIndex((r) => r[conflictKey] === mutation.row[conflictKey]);
      if (idx >= 0) rows[idx] = { ...rows[idx], ...mutation.row };
      else rows.push({ ...mutation.row });
    }
  }

  return rows;
}
