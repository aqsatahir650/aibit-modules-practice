import { api } from '@/lib/api-client';
import { isOfferPackageManageAll } from '@/lib/offer-display';

export type AdminCancelAppointment = {
  id: string;
  reference_id?: string | null;
  group_booking_id?: string | null;
  offer_id?: string | null;
  package_manage_mode?: string | null;
};

export type AdminCancelOptions = {
  /**
   * When true, server cancel policy/fees apply.
   * Default false (full refund / waive fees) — used by pro day-off flows.
   * Pass a function for per-appointment override (customer deactivation).
   */
  applyPolicy?: boolean | ((appt: AdminCancelAppointment) => boolean);
  /** Called after each cancel unit (single visit or whole package) finishes. */
  onProgress?: (done: number, total: number) => void;
};

function resolveApplyPolicy(
  appt: AdminCancelAppointment,
  applyPolicy: AdminCancelOptions['applyPolicy']
): boolean {
  if (typeof applyPolicy === 'function') return Boolean(applyPolicy(appt));
  return Boolean(applyPolicy);
}

/**
 * Admin operational cancels (pro day-off / customer deactivation):
 * Offer packages use cancelGroup once per group; other visits use cancelAppointment.
 * Default `applyPolicy: false` so paid card bookings get a full refund unless overridden.
 */
export async function adminCancelAppointments(
  appointments: AdminCancelAppointment[],
  reason: string,
  options?: AdminCancelOptions
): Promise<{ cancelled: number; errors: string[] }> {
  const trimmed = String(reason || '').trim();
  if (!trimmed) {
    throw new Error('Cancellation reason is required');
  }

  const cancelledGroups = new Set<string>();
  const cancelledIds = new Set<string>();
  const errors: string[] = [];
  let cancelled = 0;
  const total = appointments.length;
  const applyPolicyOpt = options?.applyPolicy ?? false;

  const markProgress = () => {
    options?.onProgress?.(cancelledIds.size, total);
  };

  for (const appt of appointments) {
    if (!appt?.id || cancelledIds.has(appt.id)) continue;

    const groupId = String(appt.group_booking_id || '');
    const isPackage = Boolean(isOfferPackageManageAll(appt as any) && groupId);

    if (isPackage && cancelledGroups.has(groupId)) continue;

    try {
      if (isPackage) {
        const siblings = appointments.filter(
          (a) => String(a.group_booking_id || '') === groupId
        );
        const applyPolicy = resolveApplyPolicy(appt, applyPolicyOpt);

        await api.cancelGroup(groupId, {
          reason: trimmed,
          applyPolicy,
        });

        cancelledGroups.add(groupId);
        const closed = siblings.length ? siblings : [appt];
        for (const s of closed) cancelledIds.add(s.id);
        cancelled += closed.length;
        markProgress();
        continue;
      }

      const applyPolicy = resolveApplyPolicy(appt, applyPolicyOpt);
      await api.cancelAppointment(appt.id, {
        reason: trimmed,
        applyPolicy,
      });
      cancelledIds.add(appt.id);
      cancelled += 1;
      markProgress();
    } catch (err: any) {
      const message = err?.message || 'Cancel failed';
      if (isPackage) {
        cancelledGroups.add(groupId);
        const siblings = appointments.filter(
          (a) => String(a.group_booking_id || '') === groupId
        );
        const failed = siblings.length ? siblings : [appt];
        for (const s of failed) {
          cancelledIds.add(s.id);
          errors.push(`${s.reference_id || s.id}: ${message}`);
        }
        markProgress();
      } else {
        cancelledIds.add(appt.id);
        errors.push(`${appt.reference_id || appt.id}: ${message}`);
        markProgress();
      }
    }
  }

  return { cancelled, errors };
}
