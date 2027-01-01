'use client';

import { format } from 'date-fns';
import { getAppointmentDisplayId } from '@/lib/reschedule-link';
import {
  getAppointmentDisplayRange,
  normalizeTimeString,
} from '@/lib/appointment-segments-time';

export type PackageCancelVisit = {
  id: string;
  reference_id?: string | null;
  appointment_date?: string | null;
  start_time?: string | null;
  appointment_time?: string | null;
  end_time?: string | null;
  status?: string | null;
  services?: unknown;
  duration_minutes?: number | null;
};

function formatVisitWhen(visit: PackageCancelVisit): string {
  const dateRaw = visit.appointment_date;
  if (!dateRaw) return 'Date TBD';
  const dateLabel = format(new Date(dateRaw), 'EEE, MMM d, yyyy');
  try {
    const range = getAppointmentDisplayRange(visit as any);
    if (range?.label) return `${dateLabel} · ${range.label}`;
    if (range?.start && range?.end) return `${dateLabel} · ${range.start} – ${range.end}`;
    if (range?.start) return `${dateLabel} · ${range.start}`;
  } catch {
    // fall through
  }
  const start = normalizeTimeString(
    String(visit.start_time || visit.appointment_time || '')
  );
  const end = normalizeTimeString(String(visit.end_time || ''));
  if (start && end) return `${dateLabel} · ${start} – ${end}`;
  if (start) return `${dateLabel} · ${start}`;
  return dateLabel;
}

/** Warning + related package visits for offer-package cancel / miss. */
export function OfferPackageCancelNotice({
  visits,
  actionLabel = 'Cancelled',
}: {
  visits: PackageCancelVisit[];
  actionLabel?: string;
}) {
  const sorted = [...visits].sort((a, b) => {
    const da = String(a.appointment_date || '');
    const db = String(b.appointment_date || '');
    if (da !== db) return da.localeCompare(db);
    return String(a.start_time || a.appointment_time || '').localeCompare(
      String(b.start_time || b.appointment_time || '')
    );
  });

  return (
    <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-3">
      <div className="space-y-1">
        <p className="text-sm font-semibold text-amber-950">
          This appointment is part of a package offer
        </p>
        <p className="text-xs leading-relaxed text-amber-900/90">
          {actionLabel === 'Missed' ? 'Marking' : 'Cancelling'} this visit will{' '}
          <span className="font-semibold">
            {actionLabel === 'Missed' ? 'mark as missed' : 'cancel'} all{' '}
            {sorted.length} related package appointment{sorted.length === 1 ? '' : 's'}
          </span>{' '}
          listed below. The customer will be notified.
        </p>
      </div>

      <ul className="max-h-48 space-y-2 overflow-y-auto rounded-md border border-amber-100 bg-white/80 p-2">
        {sorted.map((visit, index) => {
          const idLabel = getAppointmentDisplayId(visit as any);
          const when = formatVisitWhen(visit);
          return (
            <li
              key={visit.id}
              className="flex items-start gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-amber-50/60"
            >
              <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-amber-100 text-[10px] font-semibold text-amber-800">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[11px] font-medium text-slate-800">{idLabel}</p>
                <p className="text-[11px] text-slate-600">{when}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
