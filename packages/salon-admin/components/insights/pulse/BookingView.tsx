'use client';

import { useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  endOfWeek,
} from 'date-fns';
import { InfoTip, PULSE, PulsePill } from '@/components/insights/pulse/theme';
import {
  RecordIntelligenceDialog,
  targetFromAppointment,
  type RecordIntelligenceTarget,
} from '@/components/insights/RecordIntelligenceDialog';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCurrency } from '@/lib/currency-context';
import type { AppointmentInsightRow, InsightsComputed } from '@/lib/insights/types';
import { cn } from '@/lib/utils';
import { matchesQuery } from '@/components/insights/shared';

const STATUS_FILTERS = ['all', 'confirmed', 'completed', 'cancelled', 'missed', 'upcoming'] as const;
const HEAT_HOURS = Array.from({ length: 12 }, (_, index) => index + 8);

function appointmentDayKey(raw: string): string {
  return String(raw || '').slice(0, 10);
}

function parseLocalDay(isoDate: string): Date | null {
  const key = appointmentDayKey(isoDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const d = new Date(`${key}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function todayKey(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

/** Align Booking status pills with pulse statusBucket + Upcoming definition. */
function matchesStatusFilter(row: AppointmentInsightRow, status: string): boolean {
  const st = String(row.status || '').toLowerCase();
  if (status === 'all') return true;
  if (status === 'completed') return st === 'completed' || st === 'partially completed';
  if (status === 'cancelled') return st === 'cancelled';
  if (status === 'missed') return st === 'missed';
  if (status === 'confirmed') {
    // Live non-terminal: Confirmed / Pending / Rescheduled (active target).
    return st === 'confirmed' || st === 'pending' || st === 'rescheduled';
  }
  if (status === 'upcoming') {
    const day = appointmentDayKey(row.date);
    if (!day || day < todayKey()) return false;
    return st === 'confirmed' || st === 'pending' || st === 'rescheduled';
  }
  return true;
}

export function PulseBookingView({ data }: { data: InsightsComputed }) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [status, setStatus] = useState<string>('all');
  const [category, setCategory] = useState('all');
  const [risk, setRisk] = useState('all');
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(new Date());
  const [heatMode, setHeatMode] = useState<'week' | 'month'>('month');
  const [target, setTarget] = useState<RecordIntelligenceTarget | null>(null);
  const [open, setOpen] = useState(false);
  const [dayPickerKey, setDayPickerKey] = useState<string | null>(null);

  const categoryFilters = useMemo(() => {
    const names = Array.from(
      new Set(
        data.appointments
          .map((row) => String(row.category || '').trim())
          .filter((name) => name && name.toLowerCase() !== 'service')
      )
    ).sort((a, b) => a.localeCompare(b));
    return ['all', ...names];
  }, [data.appointments]);

  const filtered = useMemo(
    () =>
      data.appointments.filter((row) => {
        if (!matchesStatusFilter(row, status)) return false;
        if (category !== 'all' && row.category.toLowerCase() !== category.toLowerCase()) return false;
        if (risk !== 'all' && row.customerRisk !== risk) return false;
        return matchesQuery(
          [
            row.customerName,
            row.professionalName,
            row.serviceName,
            row.status,
            row.referenceId,
            row.parentReferenceId,
          ],
          query
        );
      }),
    [data.appointments, status, category, risk, query]
  );

  const monthStart = startOfMonth(cursor);
  const monthEnd = endOfMonth(cursor);
  const gridStart = startOfWeek(monthStart, { weekStartsOn: 0 });
  const gridEnd = endOfWeek(monthEnd, { weekStartsOn: 0 });
  const days = eachDayOfInterval({ start: gridStart, end: gridEnd });
  const countsByDay = useMemo(() => {
    const map = new Map<string, number>();
    filtered.forEach((row) => {
      const key = appointmentDayKey(row.date);
      map.set(key, (map.get(key) || 0) + 1);
    });
    return map;
  }, [filtered]);
  const maxCount = Math.max(1, ...Array.from(countsByDay.values()));

  const dayPickerRows = useMemo(() => {
    if (!dayPickerKey) return [] as AppointmentInsightRow[];
    return filtered
      .filter((row) => appointmentDayKey(row.date) === dayPickerKey)
      .slice()
      .sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')));
  }, [dayPickerKey, filtered]);

  /**
   * Week/Month heatmap ranges follow the calendar month cursor:
   * - Month → that full month
   * - Week  → current week when viewing this month, otherwise the week of the 1st
   */
  const heatRange = useMemo(() => {
    if (heatMode === 'week') {
      const today = new Date();
      const anchor = isSameMonth(cursor, today) ? today : monthStart;
      return {
        start: startOfWeek(anchor, { weekStartsOn: 0 }),
        end: endOfWeek(anchor, { weekStartsOn: 0 }),
      };
    }
    return { start: monthStart, end: monthEnd };
  }, [heatMode, cursor, monthStart, monthEnd]);

  const heatRangeStartKey = format(heatRange.start, 'yyyy-MM-dd');
  const heatRangeEndKey = format(heatRange.end, 'yyyy-MM-dd');
  const heatRangeLabel =
    heatMode === 'week'
      ? `${format(heatRange.start, 'd MMM')} – ${format(heatRange.end, 'd MMM yyyy')}`
      : format(heatRange.start, 'MMMM yyyy');
  const heatRowDays = useMemo(
    () => eachDayOfInterval({ start: heatRange.start, end: heatRange.end }),
    [heatRange.start, heatRange.end]
  );
  const heatRowLabels = useMemo(() => {
    if (heatMode === 'week') {
      return heatRowDays.map((day) => ({
        key: format(day, 'yyyy-MM-dd'),
        label: format(day, 'EEE d'),
        dayIndex: day.getDay(),
      }));
    }
    return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, dayIndex) => ({
      key: label,
      label,
      dayIndex,
    }));
  }, [heatMode, heatRowDays]);

  const heat = useMemo(() => {
    const matrix: number[][] = Array.from({ length: 7 }, () => Array.from({ length: HEAT_HOURS.length }, () => 0));
    let booked = 0;
    filtered.forEach((row) => {
      const key = appointmentDayKey(row.date);
      if (key < heatRangeStartKey || key > heatRangeEndKey) return;
      const d = parseLocalDay(key);
      if (!d) return;
      const hour = row.startTime ? Number(String(row.startTime).slice(0, 2)) : 10;
      if (!Number.isFinite(hour)) return;
      const col = Math.min(HEAT_HOURS.length - 1, Math.max(0, hour - HEAT_HOURS[0]));
      matrix[d.getDay()][col] += 1;
      booked += 1;
    });
    return { matrix, booked };
  }, [filtered, heatRangeStartKey, heatRangeEndKey]);

  const heatMax = Math.max(1, ...heat.matrix.flat());

  function openAppointment(row: AppointmentInsightRow) {
    setTarget(targetFromAppointment(row));
    setOpen(true);
    setDayPickerKey(null);
  }

  function openDay(key: string) {
    const hits = filtered
      .filter((row) => appointmentDayKey(row.date) === key)
      .slice()
      .sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')));
    if (!hits.length) return;
    if (hits.length === 1) {
      openAppointment(hits[0]);
      return;
    }
    setDayPickerKey(key);
  }

  return (
    <div className="space-y-3">
      {data.pulse.dataTruncated || data.pulse.dataCompletenessHint ? (
        <div className={cn(PULSE.card, 'border-[#EAD9A8] bg-[#F8F1DE]/60 px-4 py-3 text-[12px] text-[#8A6A2A]')}>
          {data.pulse.dataCompletenessHint ||
            'Appointment ledger may be truncated — refresh or narrow salon scope for a complete calendar.'}
        </div>
      ) : null}

      <div className={cn(PULSE.card, 'space-y-3 p-3')}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">Status</span>
          {STATUS_FILTERS.map((item) => (
            <PulsePill key={item} active={status === item} onClick={() => setStatus(item)}>
              {item === 'all' ? 'All' : item[0].toUpperCase() + item.slice(1)}
            </PulsePill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">Services category</span>
          {categoryFilters.map((item) => (
            <PulsePill key={item} active={category === item} onClick={() => setCategory(item)}>
              {item === 'all' ? 'All' : item}
            </PulsePill>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">Customer status</span>
          {['all', 'healthy', 'watch', 'at_risk', 'critical'].map((item) => (
            <PulsePill key={item} active={risk === item} onClick={() => setRisk(item)}>
              {item === 'all' ? 'All' : item === 'at_risk' ? 'At-Risk' : item[0].toUpperCase() + item.slice(1)}
            </PulsePill>
          ))}
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search name, SING/BUN/APT…"
            className="ml-auto h-8 rounded-full border border-[var(--admin-border)] px-3 text-sm"
          />
        </div>
        <p className="text-[11px] text-[var(--admin-muted)]">
          Upcoming = today/future Confirmed, Pending, or Rescheduled visits. Reschedule-source rows are hidden
          (same as Dashboard status cards).
        </p>
      </div>

      <div className={cn(PULSE.card, 'p-4')}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-semibold">Calendar</h3>
          <div className="flex items-center gap-2 text-[13px]">
            <button type="button" onClick={() => setCursor(addMonths(cursor, -1))}>
              ← Prev
            </button>
            <span className="font-medium">{format(cursor, 'MMMM yyyy')}</span>
            <button type="button" onClick={() => setCursor(addMonths(cursor, 1))}>
              Next →
            </button>
          </div>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
            <div key={day} className="py-2">
              {day}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 border-t border-[var(--admin-border)]">
          {days.map((day) => {
            const key = format(day, 'yyyy-MM-dd');
            const count = countsByDay.get(key) || 0;
            const intensity = count / maxCount;
            const inMonth = isSameMonth(day, cursor);
            const today = isSameDay(day, new Date());
            return (
              <button
                key={key}
                type="button"
                className={cn(
                  'min-h-[88px] border-b border-r border-[var(--admin-border)] p-2 text-left',
                  today && 'ring-1 ring-[var(--admin-blue)]',
                  !inMonth && 'opacity-40'
                )}
                onClick={() => openDay(key)}
              >
                <div className="flex items-start justify-between">
                  <span className="text-[13px]">{format(day, 'd')}</span>
                  {count > 0 ? <span className="text-[11px] text-[var(--admin-muted)]">{count}</span> : null}
                </div>
                {count > 0 ? (
                  <div className="mt-2 flex gap-0.5">
                    {Array.from({ length: Math.min(count, 4) }).map((_, index) => (
                      <span
                        key={index}
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: `rgba(62, 156, 140, ${0.35 + intensity * 0.65})` }}
                      />
                    ))}
                  </div>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className={cn(PULSE.card, 'p-4')}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-semibold">
              Day & time-slot analysis{' '}
              <InfoTip text="Week = that calendar week (rows show dates). Month = all bookings in the calendar month, rolled up by weekday × hour. Darker blue means more bookings." />
            </h3>
            <p className="mt-0.5 text-[12px] text-[var(--admin-muted)]">
              {heatMode === 'month' ? 'By day of week · ' : ''}
              {heatRangeLabel}
              {' · '}
              {heat.booked} booking{heat.booked === 1 ? '' : 's'}
            </p>
          </div>
          <div className="flex gap-1">
            {(['week', 'month'] as const).map((mode) => (
              <PulsePill key={mode} active={heatMode === mode} onClick={() => setHeatMode(mode)}>
                {mode[0].toUpperCase() + mode.slice(1)}
              </PulsePill>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-[56px_1fr] gap-2">
          <div />
          <div className="grid grid-cols-12 text-center text-[10px] text-[var(--admin-muted)]">
            {HEAT_HOURS.map((hour) => (
              <div key={hour}>{hour}</div>
            ))}
          </div>
          {heatRowLabels.map((row) => (
            <div key={row.key} className="contents">
              <div className="text-[12px] text-[var(--admin-muted)]">{row.label}</div>
              <div className="grid grid-cols-12 gap-1">
                {heat.matrix[row.dayIndex].map((value, col) => (
                  <div
                    key={`${row.key}-${col}`}
                    className="flex h-16 items-end justify-center rounded-lg text-[11px] text-[var(--admin-muted)]"
                    style={{ background: `rgba(62, 156, 140, ${0.08 + (value / heatMax) * 0.55})` }}
                  >
                    {value || ''}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <Dialog open={Boolean(dayPickerKey)} onOpenChange={(next) => !next && setDayPickerKey(null)}>
        <DialogContent
          allowOutsideClose
          className="max-h-[85vh] w-full max-w-lg overflow-hidden border-[var(--admin-border)] bg-white p-0 sm:rounded-2xl"
        >
          <DialogHeader className="border-b border-[var(--admin-border)] px-5 py-4 text-left">
            <DialogTitle className="text-base font-semibold text-[#0f172a]">
              {dayPickerKey
                ? `${format(new Date(`${dayPickerKey}T00:00:00`), 'EEE d MMM yyyy')} · ${dayPickerRows.length} booking${
                    dayPickerRows.length === 1 ? '' : 's'
                  }`
                : 'Bookings'}
            </DialogTitle>
            <p className="text-[12px] text-[var(--admin-muted)]">Pick a visit to open Record Intelligence.</p>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-2 overflow-auto px-5 py-3">
            {dayPickerRows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => openAppointment(row)}
                className="w-full rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2.5 text-left hover:border-[var(--admin-blue)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-[#0f172a]">{row.customerName}</p>
                    <p className="mt-0.5 truncate text-[12px] text-[var(--admin-muted)]">
                      {(row.startTime || '').slice(0, 5) || '—'} · {row.serviceName}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--admin-muted)]">
                      {row.professionalName} · {row.status}
                      {row.parentReferenceId && row.parentReferenceId !== row.referenceId
                        ? ` · ${row.parentReferenceId}`
                        : ''}
                    </p>
                  </div>
                  <span className="shrink-0 text-[12px] font-medium text-[#0f172a]">
                    {formatCurrency(convertFromUSD(row.amount))}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <RecordIntelligenceDialog open={open} onOpenChange={setOpen} target={target} data={data} />
    </div>
  );
}
