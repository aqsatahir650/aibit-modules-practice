import { isRescheduleSourceAppointment, getRescheduleHints } from '@/lib/payment-status';

type NeedsStatusAppt = {
  id?: string;
  status?: string | null;
  notes?: string | null;
  appointment_date?: string | null;
  start_time?: string | null;
  appointment_time?: string | null;
  end_time?: string | null;
  duration_minutes?: number | null;
  is_payment_hold?: boolean | number | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
};

const TERMINAL = new Set(['cancelled', 'completed', 'no_show', 'missed']);

function parseClockMinutes(raw: string | null | undefined): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const m = s.match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function resolveEndClock(
  appt: NeedsStatusAppt
): { date: string; endMinutes: number } | null {
  const date = String(appt.appointment_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;

  let endMinutes = parseClockMinutes(appt.end_time || undefined);
  if (endMinutes == null) {
    const start =
      parseClockMinutes(appt.start_time || appt.appointment_time || undefined) ?? 0;
    const dur = Number(appt.duration_minutes);
    endMinutes = start + (Number.isFinite(dur) && dur > 0 ? dur : 60);
  }
  if (endMinutes == null || !Number.isFinite(endMinutes)) return null;
  return { date, endMinutes: Math.min(24 * 60 - 1, Math.max(0, endMinutes)) };
}

/** Salon-local calendar date + clock minutes (fallback: browser local). */
export function zonedNowPartsClient(
  timeZone?: string | null,
  now = new Date()
): { dateIso: string; minutes: number } {
  const tz = String(timeZone || '').trim();
  if (tz) {
    try {
      const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
      const parts = Object.fromEntries(
        fmt
          .formatToParts(now)
          .filter((p) => p.type !== 'literal')
          .map((p) => [p.type, p.value])
      );
      const dateIso = `${parts.year}-${parts.month}-${parts.day}`;
      const minutes = Number(parts.hour) * 60 + Number(parts.minute);
      if (/^\d{4}-\d{2}-\d{2}$/.test(dateIso) && Number.isFinite(minutes)) {
        return { dateIso, minutes };
      }
    } catch {
      /* invalid tz — fall through */
    }
  }
  return {
    dateIso: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`,
    minutes: now.getHours() * 60 + now.getMinutes(),
  };
}

/**
 * True when an appointment's end time has passed and admin still needs to set
 * Completed or Missed (confirmed/pending only). Matches backend reminder rules.
 * Prefer passing the salon timezone so the Needs status tab matches emails.
 */
export function appointmentNeedsStatusChange(
  appt: NeedsStatusAppt | null | undefined,
  now = new Date(),
  timeZone?: string | null
): boolean {
  if (!appt) return false;
  if (appt.is_payment_hold === true || appt.is_payment_hold === 1) return false;

  const status = String(appt.status || '').toLowerCase();
  if (!status || TERMINAL.has(status)) return false;
  if (status !== 'confirmed' && status !== 'pending') return false;

  if (
    isRescheduleSourceAppointment(
      appt.notes ?? null,
      appt.status,
      getRescheduleHints(appt)
    )
  ) {
    return false;
  }

  const end = resolveEndClock(appt);
  if (!end) return false;

  const parts = zonedNowPartsClient(timeZone, now);
  if (end.date < parts.dateIso) return true;
  if (end.date > parts.dateIso) return false;
  return end.endMinutes <= parts.minutes;
}
