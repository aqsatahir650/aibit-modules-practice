/**
 * Segment-aware appointment time helpers for Together vs By-service bookings.
 * Prefer appointment_segments; fall back to services JSON scheduled_* then continuous chain.
 */

import { format } from 'date-fns';

export type AppointmentSegmentLike = {
  id?: string;
  appointment_id?: string;
  professional_id?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  duration_minutes?: number | null;
  appointment_date?: string | null;
};

export type ServiceTimeWindow = {
  serviceIndex: number;
  serviceName: string;
  startRaw: string;
  endRaw: string;
  startLabel: string;
  endLabel: string;
  durationMinutes: number;
  professionalId: string | null;
};

export type AppointmentDisplayRange = {
  startRaw: string;
  endRaw: string;
  start: string;
  end: string;
  /** True when segments (or scheduled times) are not a single continuous block. */
  isGapped: boolean;
  hasMultipleTimes: boolean;
  /** e.g. "11:00 AM – 1:00 PM", or "Multiple time slots" when By-service / gapped */
  label: string;
  shortLabel: string;
};

function asArray(value: unknown): any[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return asArray(parsed);
    } catch {
      return [];
    }
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items;
    if (Array.isArray(obj.data)) return obj.data;
    if (Array.isArray(obj.services)) return obj.services;
  }
  return [];
}

export function normalizeTimeString(value?: string | null): string {
  if (!value) return '';
  const trimmed = String(value).trim();
  if (!trimmed) return '';
  const parts = trimmed.split(':');
  const h = parts[0]?.padStart(2, '0') || '00';
  const m = (parts[1] || '00').padStart(2, '0');
  const s = (parts[2] || '00').padStart(2, '0').slice(0, 2);
  return `${h}:${m}:${s}`;
}

export function timeToMinutes(value?: string | null): number {
  const normalized = normalizeTimeString(value);
  if (!normalized) return NaN;
  const [h, m] = normalized.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return NaN;
  return h * 60 + m;
}

export function minutesToTime(total: number): string {
  const safe = Math.max(0, Math.min(24 * 60, Math.round(total)));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
}

export function formatClockLabel(value?: string | null): string {
  const normalized = normalizeTimeString(value);
  if (!normalized) return '';
  try {
    return format(new Date(`2000-01-01T${normalized}`), 'h:mm a');
  } catch {
    return normalized.slice(0, 5);
  }
}

export function getSortedAppointmentSegments(appointment: any): AppointmentSegmentLike[] {
  const segments = Array.isArray(appointment?.appointment_segments)
    ? appointment.appointment_segments
    : [];
  return [...segments].sort((a, b) => {
    const byStart = timeToMinutes(a?.start_time) - timeToMinutes(b?.start_time);
    if (byStart !== 0) return byStart;
    return String(a?.id || '').localeCompare(String(b?.id || ''));
  });
}

export function segmentsHaveGaps(segments: AppointmentSegmentLike[], gapToleranceMinutes = 1): boolean {
  if (segments.length < 2) return false;
  const sorted = [...segments].sort(
    (a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time)
  );
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = timeToMinutes(sorted[i - 1].end_time);
    const nextStart = timeToMinutes(sorted[i].start_time);
    if (Number.isNaN(prevEnd) || Number.isNaN(nextStart)) continue;
    if (nextStart > prevEnd + gapToleranceMinutes) return true;
  }
  return false;
}

export function appointmentHasGappedSegments(appointment: any): boolean {
  return segmentsHaveGaps(getSortedAppointmentSegments(appointment));
}

function getServicesFromAppointment(appointment: any): any[] {
  return asArray(appointment?.services);
}

function continuousWindowsFromServices(
  appointment: any,
  services: any[]
): ServiceTimeWindow[] {
  const parentStart =
    normalizeTimeString(appointment?.start_time || appointment?.appointment_time) || '00:00:00';
  let cursor = timeToMinutes(parentStart);
  if (Number.isNaN(cursor)) cursor = 0;

  return services.map((service, serviceIndex) => {
    const duration = Number(
      service?.duration_minutes || service?.duration || appointment?.duration_minutes || 0
    );
    const startRaw = minutesToTime(cursor);
    const endRaw = minutesToTime(cursor + Math.max(duration, 0));
    cursor += Math.max(duration, 0);
    return {
      serviceIndex,
      serviceName: service?.service_name || service?.name || service?.title || `Service ${serviceIndex + 1}`,
      startRaw,
      endRaw,
      startLabel: formatClockLabel(startRaw),
      endLabel: formatClockLabel(endRaw),
      durationMinutes: Math.max(duration, 0),
      professionalId:
        service?.professional_id ||
        service?.selectedProfessional?.id ||
        service?.finalizedProfessional?.id ||
        null,
    };
  });
}

function windowsFromScheduledJson(services: any[]): ServiceTimeWindow[] | null {
  const withScheduled = services.filter((s) => s?.scheduled_start_time);
  if (withScheduled.length === 0 || withScheduled.length !== services.length) return null;

  return services.map((service, serviceIndex) => {
    const startRaw = normalizeTimeString(service.scheduled_start_time);
    const duration = Number(service?.duration_minutes || service?.duration || 0);
    const endRaw =
      normalizeTimeString(service.scheduled_end_time) ||
      minutesToTime(timeToMinutes(startRaw) + Math.max(duration, 0));
    return {
      serviceIndex,
      serviceName: service?.service_name || service?.name || service?.title || `Service ${serviceIndex + 1}`,
      startRaw,
      endRaw,
      startLabel: formatClockLabel(startRaw),
      endLabel: formatClockLabel(endRaw),
      durationMinutes:
        Number(service?.duration_minutes || service?.duration) ||
        Math.max(0, timeToMinutes(endRaw) - timeToMinutes(startRaw)),
      professionalId:
        service?.professional_id ||
        service?.selectedProfessional?.id ||
        service?.finalizedProfessional?.id ||
        null,
    };
  });
}

/**
 * Per-service time windows. Segments first (matched by index after start sort),
 * then services JSON scheduled_* fields, then continuous chain from parent start.
 */
export function getServiceTimeWindows(appointment: any): ServiceTimeWindow[] {
  const services = getServicesFromAppointment(appointment);
  const segments = getSortedAppointmentSegments(appointment);

  if (segments.length > 0) {
    const count = Math.max(segments.length, services.length || 0);
    const windows: ServiceTimeWindow[] = [];
    for (let i = 0; i < count; i++) {
      const segment = segments[i];
      const service = services[i];
      if (!segment && !service) continue;
      if (segment) {
        const startRaw = normalizeTimeString(segment.start_time);
        const endRaw =
          normalizeTimeString(segment.end_time) ||
          minutesToTime(
            timeToMinutes(startRaw) + Number(segment.duration_minutes || 0)
          );
        windows.push({
          serviceIndex: i,
          serviceName:
            service?.service_name || service?.name || service?.title || `Service ${i + 1}`,
          startRaw,
          endRaw,
          startLabel: formatClockLabel(startRaw),
          endLabel: formatClockLabel(endRaw),
          durationMinutes:
            Number(segment.duration_minutes) ||
            Math.max(0, timeToMinutes(endRaw) - timeToMinutes(startRaw)),
          professionalId: segment.professional_id ? String(segment.professional_id) : null,
        });
      } else if (service) {
        // Extra service without segment — leave continuous relative placement unused
        windows.push({
          serviceIndex: i,
          serviceName: service?.service_name || service?.name || `Service ${i + 1}`,
          startRaw: '',
          endRaw: '',
          startLabel: '',
          endLabel: '',
          durationMinutes: Number(service?.duration_minutes || service?.duration || 0),
          professionalId: service?.professional_id || null,
        });
      }
    }
    return windows.filter((w) => w.startRaw);
  }

  const fromJson = windowsFromScheduledJson(services);
  if (fromJson) return fromJson;

  if (services.length > 0) return continuousWindowsFromServices(appointment, services);

  const startRaw =
    normalizeTimeString(appointment?.start_time || appointment?.appointment_time) || '';
  if (!startRaw) return [];
  const duration = Number(appointment?.duration_minutes || 0);
  const endRaw =
    normalizeTimeString(appointment?.end_time) || minutesToTime(timeToMinutes(startRaw) + duration);
  return [
    {
      serviceIndex: 0,
      serviceName: 'Appointment',
      startRaw,
      endRaw,
      startLabel: formatClockLabel(startRaw),
      endLabel: formatClockLabel(endRaw),
      durationMinutes: duration || Math.max(0, timeToMinutes(endRaw) - timeToMinutes(startRaw)),
      professionalId: appointment?.professional_id || null,
    },
  ];
}

/** Wall-clock earliest start / latest end (parent display range). */
export function getAppointmentWallClockRange(appointment: any): {
  startRaw: string;
  endRaw: string;
} {
  const windows = getServiceTimeWindows(appointment);
  if (windows.length > 0) {
    let earliest = timeToMinutes(windows[0].startRaw);
    let latest = timeToMinutes(windows[0].endRaw);
    windows.forEach((w) => {
      const s = timeToMinutes(w.startRaw);
      const e = timeToMinutes(w.endRaw);
      if (!Number.isNaN(s) && (Number.isNaN(earliest) || s < earliest)) earliest = s;
      if (!Number.isNaN(e) && (Number.isNaN(latest) || e > latest)) latest = e;
    });
    if (!Number.isNaN(earliest) && !Number.isNaN(latest)) {
      return { startRaw: minutesToTime(earliest), endRaw: minutesToTime(latest) };
    }
  }

  const startRaw =
    normalizeTimeString(appointment?.start_time || appointment?.appointment_time) || '';
  const endFromParent = normalizeTimeString(appointment?.end_time);
  if (startRaw && endFromParent) return { startRaw, endRaw: endFromParent };
  if (startRaw) {
    return {
      startRaw,
      endRaw: minutesToTime(timeToMinutes(startRaw) + Number(appointment?.duration_minutes || 0)),
    };
  }
  return { startRaw: '', endRaw: '' };
}

export function getAppointmentDisplayRange(appointment: any): AppointmentDisplayRange {
  const meta = appointment?.display_meta;
  if (meta && (meta.wallClockStart || meta.wallClockEnd)) {
    const startRaw = normalizeTimeString(meta.wallClockStart);
    const endRaw = normalizeTimeString(meta.wallClockEnd);
    const isGapped = Boolean(meta.hasGaps);
    const start = formatClockLabel(startRaw);
    const end = formatClockLabel(endRaw);
    const shortLabel = end ? `${start} – ${end}` : start;
    const label = isGapped ? 'Multiple time slots' : shortLabel;
    return {
      startRaw,
      endRaw,
      start,
      end,
      isGapped,
      hasMultipleTimes: isGapped,
      label,
      shortLabel,
    };
  }

  const { startRaw, endRaw } = getAppointmentWallClockRange(appointment);
  const windows = getServiceTimeWindows(appointment);
  const isGapped =
    appointmentHasGappedSegments(appointment) ||
    (windows.length > 1 &&
      windows.some((w, i) => {
        if (i === 0) return false;
        const prev = windows[i - 1];
        return timeToMinutes(w.startRaw) > timeToMinutes(prev.endRaw) + 1;
      }));
  const uniqueStarts = new Set(windows.map((w) => w.startRaw.slice(0, 5)).filter(Boolean));
  const hasMultipleTimes = isGapped || uniqueStarts.size > 1;

  const start = formatClockLabel(startRaw);
  const end = formatClockLabel(endRaw);
  const shortLabel = end ? `${start} – ${end}` : start;
  // By-service / gapped bookings: don't show a misleading continuous range in lists
  const label = hasMultipleTimes ? 'Multiple time slots' : shortLabel;

  return {
    startRaw,
    endRaw,
    start,
    end,
    isGapped,
    hasMultipleTimes,
    label,
    shortLabel,
  };
}

/** Staff busy intervals — one per segment (never the full parent gap span). */
export function getStaffBusyIntervalsFromAppointment(appointment: any): Array<{
  professionalId: string;
  startRaw: string;
  endRaw: string;
  startMinutes: number;
  endMinutes: number;
  appointmentId?: string;
}> {
  const segments = getSortedAppointmentSegments(appointment);
  const appointmentId = appointment?.id ? String(appointment.id) : undefined;

  if (segments.length > 0) {
    return segments
      .map((seg) => {
        const professionalId = seg.professional_id ? String(seg.professional_id) : '';
        const startRaw = normalizeTimeString(seg.start_time);
        const endRaw =
          normalizeTimeString(seg.end_time) ||
          minutesToTime(timeToMinutes(startRaw) + Number(seg.duration_minutes || 0));
        const startMinutes = timeToMinutes(startRaw);
        const endMinutes = timeToMinutes(endRaw);
        if (!professionalId || Number.isNaN(startMinutes) || Number.isNaN(endMinutes)) return null;
        return { professionalId, startRaw, endRaw, startMinutes, endMinutes, appointmentId };
      })
      .filter(Boolean) as Array<{
      professionalId: string;
      startRaw: string;
      endRaw: string;
      startMinutes: number;
      endMinutes: number;
      appointmentId?: string;
    }>;
  }

  const windows = getServiceTimeWindows(appointment);
  return windows
    .map((w) => {
      const professionalId = w.professionalId
        ? String(w.professionalId)
        : appointment?.professional_id
          ? String(appointment.professional_id)
          : '';
      const startMinutes = timeToMinutes(w.startRaw);
      const endMinutes = timeToMinutes(w.endRaw);
      if (!professionalId || Number.isNaN(startMinutes) || Number.isNaN(endMinutes)) return null;
      return {
        professionalId,
        startRaw: w.startRaw,
        endRaw: w.endRaw,
        startMinutes,
        endMinutes,
        appointmentId,
      };
    })
    .filter(Boolean) as Array<{
    professionalId: string;
    startRaw: string;
    endRaw: string;
    startMinutes: number;
    endMinutes: number;
    appointmentId?: string;
  }>;
}

/** Sum of service durations (stored on parent); not wall-clock span when gapped. */
export function getAppointmentServiceDurationSum(appointment: any): number {
  const segments = getSortedAppointmentSegments(appointment);
  if (segments.length > 0) {
    return segments.reduce((sum, seg) => sum + Number(seg.duration_minutes || 0), 0);
  }
  const services = getServicesFromAppointment(appointment);
  if (services.length > 0) {
    return services.reduce(
      (sum, s) => sum + Number(s?.duration_minutes || s?.duration || 0),
      0
    );
  }
  return Number(appointment?.duration_minutes || 0);
}
