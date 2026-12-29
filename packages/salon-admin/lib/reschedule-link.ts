import {
  getRescheduleHints,
  getRescheduledFromId,
  isRescheduleTargetAppointment,
} from '@/lib/payment-status';

export type RescheduleLinkMaps = {
  sourceToTargetId: Record<string, string>;
  targetToSourceId: Record<string, string>;
  displayIdById: Record<string, string>;
};

export type ReschedulePairRole = 'start' | 'middle' | 'end';

type LinkableAppointment = {
  id: string;
  notes?: string | null;
  reference_id?: string | null;
  payment_reference_id?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
};

export function getAppointmentDisplayId(apt: {
  id: string;
  reference_id?: string | null;
}): string {
  const ref = apt.reference_id;
  if (ref && String(ref).trim()) return String(ref).trim();
  // Last resort only — prefer never showing bare UUID chips in Admin UI.
  return String(apt.id).slice(0, 8);
}

export function getPaymentDisplayId(apt: {
  id: string;
  payment_reference_id?: string | null;
  reference_id?: string | null;
}): string {
  const pay = apt.payment_reference_id;
  if (pay && String(pay).trim()) return String(pay).trim();
  // No PAY-… yet (common on multi-day sibling / pre-charge visit): use APT-… id.
  const aptRef = apt.reference_id;
  if (aptRef && String(aptRef).trim()) return String(aptRef).trim();
  return String(apt.id).slice(0, 8);
}

export function buildRescheduleLinkMaps(
  appointments: LinkableAppointment[],
  getDisplayId: (apt: LinkableAppointment) => string = getAppointmentDisplayId
): RescheduleLinkMaps {
  const sourceToTargetId: Record<string, string> = {};
  const targetToSourceId: Record<string, string> = {};
  const displayIdById: Record<string, string> = {};

  for (const apt of appointments) {
    displayIdById[apt.id] = getDisplayId(apt);
  }

  for (const apt of appointments) {
    const hints = getRescheduleHints(apt);
    // Prefer explicit target→source column; also accept notes tags (web).
    if (isRescheduleTargetAppointment(apt.notes, hints)) {
      const sourceId = getRescheduledFromId(apt.notes, hints);
      if (sourceId) {
        sourceToTargetId[sourceId] = apt.id;
        targetToSourceId[apt.id] = sourceId;
      }
    }
    // Mobile/backend also sets rescheduled_to_id on the source row.
    if (apt.rescheduled_to_id) {
      const targetId = String(apt.rescheduled_to_id).trim();
      if (targetId) {
        sourceToTargetId[apt.id] = targetId;
        targetToSourceId[targetId] = apt.id;
      }
    }
  }

  return { sourceToTargetId, targetToSourceId, displayIdById };
}

/**
 * Keep sort order, but pull a reschedule source and its replacement
 * into consecutive rows (original first) so a connector can span them.
 */
export function groupReschedulePairs<T extends { id: string }>(
  sorted: T[],
  maps: RescheduleLinkMaps
): T[] {
  const byId = new Map(sorted.map((apt) => [apt.id, apt]));
  const inList = new Set(sorted.map((apt) => apt.id));
  const emitted = new Set<string>();
  const result: T[] = [];

  const walkBackToRoot = (id: string): string => {
    let current = id;
    const seen = new Set<string>();
    while (
      maps.targetToSourceId[current] &&
      inList.has(maps.targetToSourceId[current]) &&
      !seen.has(current)
    ) {
      seen.add(current);
      current = maps.targetToSourceId[current];
    }
    return current;
  };

  const walkForward = (rootId: string): string[] => {
    const chain = [rootId];
    let current = rootId;
    const seen = new Set([rootId]);
    while (
      maps.sourceToTargetId[current] &&
      inList.has(maps.sourceToTargetId[current]) &&
      !seen.has(maps.sourceToTargetId[current])
    ) {
      current = maps.sourceToTargetId[current];
      seen.add(current);
      chain.push(current);
    }
    return chain;
  };

  for (const apt of sorted) {
    if (emitted.has(apt.id)) continue;

    const hasPartnerInList =
      (maps.sourceToTargetId[apt.id] && inList.has(maps.sourceToTargetId[apt.id])) ||
      (maps.targetToSourceId[apt.id] && inList.has(maps.targetToSourceId[apt.id]));

    if (hasPartnerInList) {
      const chain = walkForward(walkBackToRoot(apt.id)).filter(
        (id) => inList.has(id) && !emitted.has(id)
      );
      if (chain.length > 1) {
        for (const id of chain) {
          const item = byId.get(id);
          if (!item) continue;
          result.push(item);
          emitted.add(id);
        }
        continue;
      }
    }

    result.push(apt);
    emitted.add(apt.id);
  }

  return result;
}

export function getReschedulePairRole(
  appointments: Array<{ id: string }>,
  index: number,
  maps: RescheduleLinkMaps
): ReschedulePairRole | null {
  const current = appointments[index];
  if (!current) return null;
  const prev = appointments[index - 1];
  const next = appointments[index + 1];
  const linksToNext = Boolean(next && maps.sourceToTargetId[current.id] === next.id);
  const linkedFromPrev = Boolean(prev && maps.sourceToTargetId[prev.id] === current.id);

  if (linksToNext && linkedFromPrev) return 'middle';
  if (linksToNext) return 'start';
  if (linkedFromPrev) return 'end';
  return null;
}

export function getRescheduleRelationIds(
  appointmentId: string,
  maps: RescheduleLinkMaps
): {
  rescheduledToId: string | null;
  createdFromId: string | null;
  rescheduledToAppointmentId: string | null;
  createdFromAppointmentId: string | null;
} {
  const targetId = maps.sourceToTargetId[appointmentId] || null;
  const sourceId = maps.targetToSourceId[appointmentId] || null;
  return {
    rescheduledToAppointmentId: targetId,
    createdFromAppointmentId: sourceId,
    rescheduledToId: targetId
      ? maps.displayIdById[targetId] || targetId.slice(0, 8)
      : null,
    createdFromId: sourceId
      ? maps.displayIdById[sourceId] || sourceId.slice(0, 8)
      : null,
  };
}

/** Aggregate reschedule links across all visits in a deal package row. */
export function getPackageRescheduleRelationIds(
  appointments: Array<{ id: string }>,
  maps: RescheduleLinkMaps
): ReturnType<typeof getRescheduleRelationIds> {
  let rescheduledToId: string | null = null;
  let createdFromId: string | null = null;
  let rescheduledToAppointmentId: string | null = null;
  let createdFromAppointmentId: string | null = null;

  for (const apt of appointments) {
    const rel = getRescheduleRelationIds(apt.id, maps);
    if (!rescheduledToId && rel.rescheduledToId) {
      rescheduledToId = rel.rescheduledToId;
      rescheduledToAppointmentId = rel.rescheduledToAppointmentId;
    }
    if (!createdFromId && rel.createdFromId) {
      createdFromId = rel.createdFromId;
      createdFromAppointmentId = rel.createdFromAppointmentId;
    }
    if (rescheduledToId && createdFromId) break;
  }

  return {
    rescheduledToId,
    createdFromId,
    rescheduledToAppointmentId,
    createdFromAppointmentId,
  };
}
