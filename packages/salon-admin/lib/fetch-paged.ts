/** PostgREST returns at most ~1000 rows unless you page with .range(). */

const DEFAULT_PAGE_SIZE = 1000;
const DEFAULT_MAX_ROWS = 20000;

type RangeQuery<T> = {
  range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>;
};

export type FetchPagedMeta = {
  from: number;
  pageSize: number;
  /** True when this page is the last (short page or maxRows hit). */
  done: boolean;
};

export type FetchPagedOptions<T> = {
  pageSize?: number;
  maxRows?: number;
  /**
   * Called after each page is fetched (sequential — one request at a time).
   * Return `false` to stop paging early.
   */
  onPage?: (
    page: T[],
    accumulated: T[],
    meta: FetchPagedMeta
  ) => void | boolean | Promise<void | boolean>;
};

/**
 * Sequentially page a PostgREST query. Prefer this over parallel ranges —
 * same total work, lower peak DB/connection load, and supports progressive UI.
 */
export async function fetchPaged<T>(
  makeQuery: () => RangeQuery<T>,
  opts?: FetchPagedOptions<T>
): Promise<T[]> {
  const pageSize = opts?.pageSize ?? DEFAULT_PAGE_SIZE;
  const maxRows = opts?.maxRows ?? DEFAULT_MAX_ROWS;
  const rows: T[] = [];

  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await makeQuery().range(from, from + pageSize - 1);
    if (error) throw error;
    const chunk = (data || []) as T[];
    rows.push(...chunk);
    const done = chunk.length < pageSize || rows.length >= maxRows;
    if (opts?.onPage) {
      const cont = await opts.onPage(chunk, rows, { from, pageSize, done });
      if (cont === false) break;
    }
    if (done) break;
  }

  return rows;
}

/** Merge rows by `id`, keeping the latest copy of each id. */
export function mergeById<T extends { id: string }>(prev: T[], incoming: T[]): T[] {
  if (incoming.length === 0) return prev;
  const map = new Map<string, T>();
  for (const row of prev) map.set(row.id, row);
  for (const row of incoming) map.set(row.id, row);
  return Array.from(map.values());
}
