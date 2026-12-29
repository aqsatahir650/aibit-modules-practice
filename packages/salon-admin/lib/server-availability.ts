import { api } from './api-client';

export type ServerAvailabilityRow = {
  professionalId: string;
  open?: boolean;
  slots?: string[];
  start?: string | null;
  end?: string | null;
  slotStepMinutes?: number;
  sameDayLeadMinutes?: number;
};

export type CustomerBusyInterval = {
  appointment_id?: string;
  salon_id?: string | null;
  salon_name?: string | null;
  reference_id?: string | null;
  referenceId?: string | null;
  salonName?: string | null;
  start_time: string;
  end_time: string;
};

export type ServerAvailabilityResult = {
  professionals: ServerAvailabilityRow[];
  userBusy: CustomerBusyInterval[];
};

function asRows(data: unknown): ServerAvailabilityRow[] {
  if (Array.isArray(data)) return data as ServerAvailabilityRow[];
  if (data && typeof data === 'object') {
    if (Array.isArray((data as any).professionals)) {
      return (data as any).professionals as ServerAvailabilityRow[];
    }
    if (Array.isArray((data as any).items)) {
      return (data as any).items as ServerAvailabilityRow[];
    }
  }
  return [];
}

function asUserBusy(data: unknown): CustomerBusyInterval[] {
  if (!data || typeof data !== 'object') return [];
  const list = (data as any).userBusy;
  if (!Array.isArray(list)) return [];
  return list
    .map((row: any) => {
      const appointmentId = row?.appointment_id || row?.appointmentId || undefined;
      const referenceId = row?.reference_id || row?.referenceId || undefined;
      const salonName = row?.salon_name || row?.salonName || undefined;
      return {
        appointment_id: appointmentId ? String(appointmentId) : undefined,
        salon_id: row?.salon_id != null ? String(row.salon_id) : null,
        salon_name: salonName != null ? String(salonName) : null,
        salonName: salonName != null ? String(salonName) : null,
        reference_id: referenceId != null ? String(referenceId) : null,
        referenceId: referenceId != null ? String(referenceId) : null,
        start_time: String(row?.start_time || row?.start || ''),
        end_time: String(row?.end_time || row?.end || row?.start_time || row?.start || ''),
      };
    })
    .filter((row) => row.start_time && row.end_time);
}

/** Authoritative slots from GET /api/v1/appointments/availability */
export async function fetchServerAvailability(args: {
  date: string;
  professionalIds: string[];
  durationMinutes?: number;
  salonId?: string | null;
  excludeAppointmentId?: string | null;
  excludeAppointmentIds?: string[] | null;
  /** When set with includeUserBusy, returns cross-branch customer busy windows. */
  customerUserId?: string | null;
  includeUserBusy?: boolean;
}): Promise<ServerAvailabilityRow[]> {
  const result = await fetchServerAvailabilityWithBusy(args);
  return result.professionals;
}

/** Same as fetchServerAvailability, plus optional customer busy intervals (all branches). */
export async function fetchServerAvailabilityWithBusy(args: {
  date: string;
  professionalIds: string[];
  durationMinutes?: number;
  salonId?: string | null;
  excludeAppointmentId?: string | null;
  excludeAppointmentIds?: string[] | null;
  customerUserId?: string | null;
  includeUserBusy?: boolean;
}): Promise<ServerAvailabilityResult> {
  const ids = [...new Set((args.professionalIds || []).filter(Boolean))];
  if (!args.date || ids.length === 0) return { professionals: [], userBusy: [] };
  const includeUserBusy = Boolean(args.includeUserBusy && args.customerUserId);
  const data = await api.availability(args.date, ids, {
    durationMinutes: args.durationMinutes,
    salonId: args.salonId || undefined,
    excludeAppointmentId: args.excludeAppointmentId || undefined,
    excludeAppointmentIds: args.excludeAppointmentIds || undefined,
    includeUserBusy,
    customerUserId: includeUserBusy ? args.customerUserId || undefined : undefined,
  });
  return {
    professionals: asRows(data),
    userBusy: includeUserBusy ? asUserBusy(data) : [],
  };
}

/** Drop start times whose [start, start+span) overlaps any customer busy window. */
export function filterStartsAgainstCustomerBusy(
  starts: string[],
  userBusy: CustomerBusyInterval[],
  spanMinutes: number,
  timeToMinutesFn: (value: string) => number,
  rangesOverlapFn: (aStart: number, aEnd: number, bStart: number, bEnd: number) => boolean
): string[] {
  if (!starts.length || !userBusy.length || spanMinutes <= 0) return starts;
  return starts.filter((start) => {
    const startMin = timeToMinutesFn(start);
    if (Number.isNaN(startMin)) return true;
    const endMin = startMin + spanMinutes;
    return !userBusy.some((busy) => {
      const busyStart = timeToMinutesFn(String(busy.start_time).slice(0, 8));
      const busyEnd = timeToMinutesFn(String(busy.end_time).slice(0, 8));
      if (Number.isNaN(busyStart) || Number.isNaN(busyEnd)) return false;
      return rangesOverlapFn(startMin, endMin, busyStart, busyEnd);
    });
  });
}

export function slotsByProfessionalId(rows: ServerAvailabilityRow[]): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const row of rows) {
    const id = String(row.professionalId || '');
    if (!id) continue;
    map[id] = Array.isArray(row.slots) ? row.slots.map(String) : [];
  }
  return map;
}

/** Pure UI intersect of already-authoritative server slot lists */
export function intersectSlotLists(lists: string[][]): string[] {
  if (!lists.length) return [];
  return lists.reduce((acc, list) => {
    const set = new Set(list);
    return acc.filter((t) => set.has(t));
  });
}

export function groupSlotsByPeriod(slots: string[]): {
  morning: string[];
  afternoon: string[];
  evening: string[];
} {
  const morning: string[] = [];
  const afternoon: string[] = [];
  const evening: string[] = [];
  for (const raw of slots) {
    const hh = Number(String(raw).slice(0, 2));
    if (hh < 12) morning.push(raw);
    else if (hh < 17) afternoon.push(raw);
    else evening.push(raw);
  }
  return { morning, afternoon, evening };
}
