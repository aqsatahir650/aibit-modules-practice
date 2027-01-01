/**
 * Centralized cross-preset domain isolation & legacy record classification helper.
 *
 * Ensures bookings, holds, payments, packages, reviews, waitlists, and dashboards
 * never leak records across unrelated industry presets while preserving every
 * historical/legacy record without destructive deletion.
 */

const LEGACY_PRESET_KEY = 'legacy_unassigned';

/**
 * Resolve the canonical preset key that a booking belongs to.
 * Precedence:
 *  1. Explicit `booking.preset_key` column/property (when present)
 *  2. `booking.pricing_snapshot_json.presetKey` (SQL-safe snapshot stamped on creation)
 *  3. Service `preset_key` of any booking item (via `servicePresetMap`)
 *  4. Otherwise `null` (legacy/unclassified record — NEVER leaked into strict presets)
 */
export function resolveBookingPresetKey(booking, servicePresetMap = null) {
  if (!booking) return null;
  if (booking.preset_key && String(booking.preset_key).trim()) {
    return String(booking.preset_key).trim();
  }
  const pricingSnap = booking.pricing_snapshot_json;
  if (pricingSnap && typeof pricingSnap === 'object') {
    const snapKey = pricingSnap.presetKey || pricingSnap.preset_key;
    if (snapKey && String(snapKey).trim()) {
      return String(snapKey).trim();
    }
  } else if (typeof pricingSnap === 'string' && pricingSnap.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(pricingSnap);
      const snapKey = parsed?.presetKey || parsed?.preset_key;
      if (snapKey && String(snapKey).trim()) {
        return String(snapKey).trim();
      }
    } catch {
      // ignore malformed JSON
    }
  }

  const items = Array.isArray(booking.items)
    ? booking.items
    : Array.isArray(booking._items)
    ? booking._items
    : [];
  if (servicePresetMap && items.length > 0) {
    for (const it of items) {
      const sid = Number(it.service_id ?? it.serviceId);
      if (!sid) continue;
      const mapped = servicePresetMap instanceof Map ? servicePresetMap.get(sid) : servicePresetMap[sid];
      if (mapped && String(mapped).trim()) {
        return String(mapped).trim();
      }
    }
  }

  return null;
}

/**
 * Return true if a booking is compatible with the requested preset scope.
 *
 * Rules:
 *  - `presetKey` omitted or `'all'` => matches all records (explicit cross-domain HQ audit view)
 *  - `presetKey === 'legacy'` or `'legacy_unassigned'` => matches only unclassified legacy records
 *  - `presetKey === 'multi-domain'` => matches records belonging to `'multi-domain'` or legacy unclassified records
 *  - Any specific preset (e.g. `'hotel-accommodation'`, `'car-wash-detailing'`, `'car-vehicle-rental'`, `'restaurant-reservations'`):
 *    - Matches records whose resolved preset equals `presetKey`.
 *    - Unclassified legacy records are excluded by default so unrelated items (e.g., consultation demo)
 *      never appear in Hotel Front Desk or other vertical views.
 */
export function matchesBookingPresetScope(
  booking,
  presetKey,
  { servicePresetMap = null, includeLegacy = false } = {}
) {
  if (!presetKey || presetKey === 'all') return true;
  const target = String(presetKey).trim();
  const resolved = resolveBookingPresetKey(booking, servicePresetMap);

  if (target === LEGACY_PRESET_KEY || target === 'legacy') {
    return resolved === null;
  }

  if (target === 'multi-domain') {
    return resolved === null || resolved === 'multi-domain';
  }

  if (resolved === null) {
    return Boolean(includeLegacy);
  }
  return resolved === target;
}

/**
 * Generic matcher for related records (holds, waitlist entries, packages, reviews)
 * that may store `preset_key` or reference a `service_id`.
 */
export function matchesRelatedRecordPresetScope(
  record,
  presetKey,
  { servicePresetMap = null, includeLegacy = false } = {}
) {
  if (!presetKey || presetKey === 'all') return true;
  const target = String(presetKey).trim();

  let resolved = record?.preset_key ? String(record.preset_key).trim() : null;
  if (!resolved && servicePresetMap) {
    const sid = Number(record?.service_id ?? record?.serviceId ?? 0);
    if (sid) {
      const mapped = servicePresetMap instanceof Map ? servicePresetMap.get(sid) : servicePresetMap[sid];
      if (mapped) resolved = String(mapped).trim();
    }
    if (!resolved && Array.isArray(record?.services)) {
      for (const s of record.services) {
        const psid = Number(s?.service_id ?? s?.id ?? s ?? 0);
        if (!psid) continue;
        const mapped = servicePresetMap instanceof Map ? servicePresetMap.get(psid) : servicePresetMap[psid];
        if (mapped) {
          resolved = String(mapped).trim();
          break;
        }
      }
    }
    if (!resolved && Array.isArray(record?.items)) {
      for (const it of record.items) {
        const psid = Number(it?.service_id ?? it?.serviceId ?? 0);
        if (!psid) continue;
        const mapped = servicePresetMap instanceof Map ? servicePresetMap.get(psid) : servicePresetMap[psid];
        if (mapped) {
          resolved = String(mapped).trim();
          break;
        }
      }
    }
  }

  if (target === LEGACY_PRESET_KEY || target === 'legacy') return resolved === null;
  if (target === 'multi-domain') return resolved === null || resolved === 'multi-domain';
  if (resolved === null) return Boolean(includeLegacy);
  return resolved === target;
}

export function buildServicePresetMap(services = []) {
  const map = new Map();
  for (const s of services || []) {
    if (s?.id != null && s?.preset_key) {
      map.set(Number(s.id), String(s.preset_key).trim());
    }
  }
  return map;
}

export function getPresetClassification(booking, servicePresetMap = null) {
  const resolved = resolveBookingPresetKey(booking, servicePresetMap);
  return resolved || LEGACY_PRESET_KEY;
}

export { LEGACY_PRESET_KEY };
