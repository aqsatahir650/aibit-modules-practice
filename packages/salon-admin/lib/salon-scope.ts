export const ADMIN_SALON_STORAGE_KEY = 'admin_selected_salon_id';
export const ALL_LOCATIONS_VALUE = '__all__';
const UNMATCHABLE_SALON_ID = '00000000-0000-0000-0000-000000000000';

export const ADMIN_SALON_SELECT_FIELDS =
  'id, name, city, slug, location, currency, is_active, timezone, deleted_at';

let currentSalonId: string | null = null;
let viewingAllLocations = false;
let adminIsHQ = false;

export function getAdminSalonId(): string | null {
  return currentSalonId;
}

export function setAdminSalonId(id: string | null): void {
  currentSalonId = id || null;
}

export function setAdminViewingAll(viewingAll: boolean): void {
  viewingAllLocations = viewingAll;
}

export function setAdminIsHQ(isHQ: boolean): void {
  adminIsHQ = isHQ;
}

export function persistAdminSalonId(id: string | null, viewingAll = false): void {
  setAdminSalonId(id);
  setAdminViewingAll(viewingAll);
  try {
    if (viewingAll) {
      localStorage.setItem(ADMIN_SALON_STORAGE_KEY, ALL_LOCATIONS_VALUE);
    } else if (id) {
      localStorage.setItem(ADMIN_SALON_STORAGE_KEY, id);
    } else {
      localStorage.removeItem(ADMIN_SALON_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function readStoredAdminSalonId(): string | null {
  try {
    return localStorage.getItem(ADMIN_SALON_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Scope a Supabase query to the selected admin location.
 * HQ "All locations" leaves salon_id unset so the query is unfiltered.
 * Branch managers never see other locations — unmatched salon_id until theirs is loaded.
 */
export function withSalon<T>(
  query: T,
  opts?: {
    includeBrandWide?: boolean;
    salonId?: string | null;
    viewingAll?: boolean;
    isHQ?: boolean;
  }
): T {
  const q = query as { eq: (column: string, value: string) => T; or: (filter: string) => T };
  const hq = opts?.isHQ ?? adminIsHQ;
  const all = opts?.viewingAll ?? viewingAllLocations;
  if (hq && all) return query;
  const salonId = opts?.salonId !== undefined ? opts.salonId : getAdminSalonId();
  if (!salonId) {
    return q.eq('salon_id', UNMATCHABLE_SALON_ID);
  }
  if (opts?.includeBrandWide) {
    return q.or(`salon_id.eq.${salonId},salon_id.is.null`);
  }
  return q.eq('salon_id', salonId);
}

export function slugifySalonName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}
