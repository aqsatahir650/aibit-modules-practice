/**
 * Parent booking display helpers (Admin).
 * SING-… = Single (1 visit). BUN-… = Multi-visit or Package.
 * Relies on backend: main_id, main_reference_id, main_booking, main_booking_type.
 */

export type MainBookingType = 'single' | 'multi_visit' | 'package';

export type MainBookingMeta = {
  id: string;
  reference_id: string;
  booking_type: MainBookingType;
  manage_mode?: 'per_day' | 'all' | null;
  label?: string;
};

type AptLike = {
  id: string;
  status?: string | null;
  total_amount?: number | null;
  offer_id?: string | null;
  group_booking_id?: string | null;
  main_id?: string | null;
  main_reference_id?: string | null;
  main_booking_type?: string | null;
  main_booking?: MainBookingMeta | null;
  notes?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
};

export function getMainBookingType(apt: AptLike): MainBookingType | null {
  const raw = String(
    apt.main_booking?.booking_type || apt.main_booking_type || ''
  )
    .toLowerCase()
    .trim();
  if (raw === 'package' || raw === 'multi_visit' || raw === 'single') return raw;
  if (apt.offer_id && apt.group_booking_id) return 'package';
  if (apt.group_booking_id) return 'multi_visit';
  if (apt.main_id || apt.main_reference_id) return 'single';
  return null;
}

export function getMainBookingLabel(apt: AptLike): string | null {
  const type = getMainBookingType(apt);
  if (type === 'package') return 'Package';
  if (type === 'multi_visit') return 'Multi-visit';
  if (type === 'single') return 'Single';
  return null;
}

export function getMainReferenceId(apt: AptLike): string | null {
  const fromNested = String(apt.main_booking?.reference_id || '').trim();
  if (fromNested) return fromNested;
  const fromField = String(apt.main_reference_id || '').trim();
  return fromField || null;
}

/** Prefer SING-/BUN- parent ref; fall back to APT-… / short id. */
export function getMainOrAppointmentDisplayId(
  apt: AptLike & { reference_id?: string | null }
): string {
  const main = getMainReferenceId(apt);
  if (main) return main;
  const ref = String(apt.reference_id || '').trim();
  if (ref) return ref;
  return String(apt.id).slice(0, 8);
}

export function isMainMultiVisit(apt: AptLike): boolean {
  return getMainBookingType(apt) === 'multi_visit';
}

export function isMainPackage(apt: AptLike): boolean {
  return getMainBookingType(apt) === 'package';
}

export function isMainSingle(apt: AptLike): boolean {
  return getMainBookingType(apt) === 'single';
}

/** Group key for collapse: prefer main_id, else group_booking_id. */
export function getMainGroupKey(apt: AptLike): string | null {
  const mainId = String(apt.main_id || apt.main_booking?.id || '').trim();
  if (mainId) return `main:${mainId}`;
  const groupId = String(apt.group_booking_id || '').trim();
  if (groupId) return `group:${groupId}`;
  return null;
}

/** Sum of visit totals (paid or to-be-paid) for parent Amount. */
export function sumMainVisitAmountsUsd(visits: AptLike[]): number {
  const amounts = (visits || []).map((v) => Number(v.total_amount || 0));
  const sum = amounts.reduce((a, b) => a + b, 0);
  const max = amounts.length ? Math.max(...amounts) : 0;
  const hasZeroAndPaid =
    amounts.some((a) => a <= 0.009) && amounts.some((a) => a > 0.009);
  if (hasZeroAndPaid) return Math.round(max * 100) / 100;
  return Math.round(sum * 100) / 100;
}

export function summarizeMainVisitStatuses(
  visits: AptLike[]
): Array<{ status: string; count: number }> {
  const counts = new Map<string, number>();
  for (const v of visits || []) {
    let status = String(v.status || 'confirmed').toLowerCase();
    const notes = String(v.notes || '').toLowerCase();
    const reason = String(v.cancellation_reason || '').toLowerCase();
    if (
      status === 'cancelled' &&
      (v.rescheduled_to_id ||
        reason.includes('reschedule') ||
        notes.includes('[closed_for_reschedule]') ||
        notes.includes('rescheduled'))
    ) {
      status = 'rescheduled';
    }
    counts.set(status, (counts.get(status) || 0) + 1);
  }
  const order = [
    'confirmed',
    'pending',
    'completed',
    'cancelled',
    'rescheduled',
    'no_show',
  ];
  const out: Array<{ status: string; count: number }> = [];
  for (const key of order) {
    const n = counts.get(key);
    if (n) out.push({ status: key, count: n });
  }
  for (const [key, n] of counts) {
    if (!order.includes(key)) out.push({ status: key, count: n });
  }
  return out;
}

export function formatMainStatusSummary(visits: AptLike[]): string | null {
  const parts = summarizeMainVisitStatuses(visits);
  if (!parts.length) return null;
  if (parts.length === 1) {
    const label = parts[0].status.replace(/_/g, ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return parts
    .map((p) => {
      const label = p.status.replace(/_/g, ' ');
      const nice = label.charAt(0).toUpperCase() + label.slice(1);
      return `${p.count} ${nice}`;
    })
    .join(' · ');
}
