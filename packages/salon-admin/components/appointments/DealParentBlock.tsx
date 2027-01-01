'use client';

import type { ReactNode } from 'react';
import { format } from 'date-fns';
import { Ban, CheckCircle2, XCircle } from 'lucide-react';
import type { DealPackagePricing, DealSibling, DealVisitInfo } from '@/lib/offer-display';
import {
  formatTaxPercentLabel,
  resolvePackagePriceBreakdown,
  type PackagePriceBreakdown,
  type TaxCalculation,
} from '@/lib/tax-calculator';
import {
  getRescheduleHints,
  isRescheduleSourceAppointment,
  isRescheduleTargetAppointment,
} from '@/lib/payment-status';
import { cn } from '@/lib/utils';
import { APPOINTMENT_META_TAG_SCALE } from '@/components/appointments/appointmentMetaTag';

type FormatMoney = (usd: number) => string;

const FINAL_PACKAGE_STATUSES = new Set([
  'completed',
  'cancelled',
  'no_show',
  'partially_completed',
]);

/**
 * One status badge for a deal package row.
 * Partially Completed = ≥1 completed + ≥1 cancelled/missed, no open visits left.
 */
export function getUnifiedPackageStatus(
  appointments: Array<{ status?: string | null }>
): string {
  if (!appointments.length) return 'confirmed';
  const statuses = appointments.map((a) => String(a.status || 'confirmed').toLowerCase());
  if (statuses.every((s) => s === statuses[0])) return statuses[0];
  const hasOpen = statuses.some((s) => s === 'confirmed' || s === 'pending');
  if (hasOpen) {
    return statuses.find((s) => s === 'confirmed' || s === 'pending') || 'confirmed';
  }
  const hasCompleted = statuses.some((s) => s === 'completed');
  const hasCancelledOrMissed = statuses.some((s) => s === 'cancelled' || s === 'no_show');
  if (hasCompleted && hasCancelledOrMissed) return 'partially_completed';
  if (hasCompleted) return 'completed';
  if (statuses.every((s) => s === 'no_show')) return 'no_show';
  return 'cancelled';
}

type SingStatusApt = {
  status?: string | null;
  notes?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
  appointment_date?: string | null;
  appointment_time?: string | null;
  start_time?: string | null;
};

/** Expand SING children: newest / current first (not day-1 → day-N). */
export function sortSingExpandVisitsNewestFirst<T extends SingStatusApt>(
  appointments: T[]
): T[] {
  return [...(appointments || [])].sort((a, b) => {
    const ta = `${a.appointment_date || ''}T${a.appointment_time || a.start_time || ''}`;
    const tb = `${b.appointment_date || ''}T${b.appointment_time || b.start_time || ''}`;
    const byTime = tb.localeCompare(ta);
    if (byTime !== 0) return byTime;
    return String((b as any).reference_id || (b as any).id || '').localeCompare(
      String((a as any).reference_id || (a as any).id || '')
    );
  });
}

/**
 * SING parent Status = the live / last visit in the reschedule chain
 * (never a "1 confirmed · 2 cancelled" summary).
 */
export function pickSingChainStatusAppointment<T extends SingStatusApt>(
  appointments: T[],
  fallback?: T | null
): T | null {
  if (!appointments?.length) return fallback ?? null;
  const live = appointments.filter(
    (a) =>
      !isRescheduleSourceAppointment(
        (a.notes as string | null) ?? null,
        a.status,
        getRescheduleHints(a)
      )
  );
  const pool = live.length ? live : appointments;
  const sorted = [...pool].sort((a, b) => {
    const ta = `${a.appointment_date || ''}T${a.appointment_time || a.start_time || ''}`;
    const tb = `${b.appointment_date || ''}T${b.appointment_time || b.start_time || ''}`;
    return ta.localeCompare(tb);
  });
  const target = [...sorted]
    .reverse()
    .find((a) =>
      isRescheduleTargetAppointment(
        (a.notes as string | null) ?? null,
        getRescheduleHints(a)
      )
    );
  return target || sorted[sorted.length - 1] || fallback || null;
}

/** True when every visit is finalized — package status can no longer change. */
export function isPackageStatusFinal(
  appointments: Array<{ status?: string | null }>
): boolean {
  return (
    appointments.length > 0 &&
    appointments.every((a) => FINAL_PACKAGE_STATUSES.has(String(a.status || '').toLowerCase()))
  );
}

export function packageHasRescheduleSource(
  appointments: Array<{
    status?: string | null;
    notes?: string | null;
    rescheduled_to_id?: string | null;
    cancellation_reason?: string | null;
  }>
): boolean {
  return appointments.some((a) =>
    isRescheduleSourceAppointment(
      (a.notes as string | null) ?? null,
      a.status,
      getRescheduleHints(a)
    )
  );
}

export function packageHasRescheduleTarget(
  appointments: Array<{
    notes?: string | null;
    rescheduled_from_id?: string | null;
  }>
): boolean {
  return appointments.some((a) =>
    isRescheduleTargetAppointment(
      (a.notes as string | null) ?? null,
      getRescheduleHints(a)
    )
  );
}

export function PackagePriceBreakdownLines({
  breakdown,
  formatMoney,
  className,
  showFooterNote = true,
}: {
  breakdown: PackagePriceBreakdown;
  formatMoney: FormatMoney;
  className?: string;
  showFooterNote?: boolean;
}) {
  const catalog = Number(breakdown.catalogUSD ?? 0);
  const showCatalog = catalog > 0.009;
  const showDiscount = breakdown.discountUSD > 0.009;
  const showTax = breakdown.taxEnabled && breakdown.taxAmountUSD > 0.009;

  return (
    <div className={cn('space-y-1', className)}>
      {showCatalog ? (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500">Services</span>
          <span className="text-slate-700 tabular-nums">{formatMoney(catalog)}</span>
        </div>
      ) : null}
      {showDiscount ? (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500">Discount ({breakdown.discountPercent}%)</span>
          <span className="text-slate-700 tabular-nums">−{formatMoney(breakdown.discountUSD)}</span>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="text-slate-500">Subtotal</span>
        <span className="text-slate-700 tabular-nums">{formatMoney(breakdown.subtotalUSD)}</span>
      </div>
      {showTax ? (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500">Tax ({formatTaxPercentLabel(breakdown.taxPercentage)})</span>
          <span className="text-slate-700 tabular-nums">{formatMoney(breakdown.taxAmountUSD)}</span>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--admin-border)]">
        <span className="text-sm font-semibold text-slate-900">Package total</span>
        <span className="text-sm font-semibold text-slate-900 tabular-nums">
          {formatMoney(breakdown.totalUSD)}
        </span>
      </div>
      {showFooterNote ? (
        <p className="text-[11px] text-slate-500">
          Charged once for all visits
          {breakdown.taxEnabled && breakdown.taxAmountUSD > 0.009
            ? ' · package total includes tax'
            : ''}
          {breakdown.discountPercent > 0 ? ` · ${breakdown.discountPercent}% offer applied` : ''}
        </p>
      ) : null}
    </div>
  );
}

/** This visit share: Day services → after offer → + tax = visit amount */
export function VisitShareBreakdownLines({
  dayServicesUSD,
  discountPercent,
  taxPercentage,
  taxAmountUSD,
  totalUSD,
  formatMoney,
  className,
}: {
  dayServicesUSD: number;
  discountPercent: number;
  taxPercentage: number;
  taxAmountUSD: number;
  totalUSD: number;
  formatMoney: FormatMoney;
  className?: string;
}) {
  const day = Number(dayServicesUSD || 0);
  const discountPct = Math.min(100, Math.max(0, Number(discountPercent || 0)));
  const afterOffer = Number((day * (1 - discountPct / 100)).toFixed(2));
  const discountUSD = Number((day - afterOffer).toFixed(2));
  const taxAmt = Number(taxAmountUSD || 0);
  const taxPct = Number(taxPercentage || 0);
  const total = Number(totalUSD || 0);

  return (
    <div className={cn('space-y-1', className)}>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="text-slate-500">Day services</span>
        <span className="text-slate-700 tabular-nums">{formatMoney(day)}</span>
      </div>
      {discountPct > 0.009 && discountUSD > 0.009 ? (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500">Discount ({discountPct}%)</span>
          <span className="text-slate-700 tabular-nums">−{formatMoney(discountUSD)}</span>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="text-slate-500">Subtotal</span>
        <span className="text-slate-700 tabular-nums">{formatMoney(afterOffer)}</span>
      </div>
      {taxAmt > 0.009 ? (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500">Tax ({formatTaxPercentLabel(taxPct)})</span>
          <span className="text-slate-700 tabular-nums">{formatMoney(taxAmt)}</span>
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-3 pt-1 border-t border-[var(--admin-border)]">
        <span className="text-sm font-semibold text-slate-900">This visit share</span>
        <span className="text-sm font-semibold text-slate-900 tabular-nums">
          {formatMoney(total)}
        </span>
      </div>
      <p className="text-[11px] text-slate-500 leading-snug">
        Display allocation for this day (not a separate charge). Day services
        {discountPct > 0.009 ? ` − ${discountPct}% offer` : ''}
        {taxAmt > 0.009 ? ` + tax (${formatTaxPercentLabel(taxPct)})` : ''}
        {': '}
        <span className="tabular-nums text-slate-600">
          {formatMoney(day)}
          {discountPct > 0.009 ? ` → ${formatMoney(afterOffer)}` : ''}
          {taxAmt > 0.009 ? ` + ${formatMoney(taxAmt)}` : ''}
          {` = ${formatMoney(total)}`}
        </span>
      </p>
    </div>
  );
}

export function buildDealPackagePriceBreakdown(
  deal: Pick<DealVisitInfo, 'packagePaidUSD' | 'packageCatalogUSD' | 'discountPercent'>,
  storedTax?: TaxCalculation | null
): PackagePriceBreakdown {
  return resolvePackagePriceBreakdown({
    packagePaidUSD: deal.packagePaidUSD,
    packageCatalogUSD: deal.packageCatalogUSD,
    discountPercent: deal.discountPercent,
    storedTax,
  });
}

/** First service / package title only (no staff). */
export function getAppointmentServiceDisplayName(
  services: any[],
  getServiceLabel?: (service: any, index: number) => string
): string | null {
  if (!services.length) return null;
  const service = services[0];
  if (getServiceLabel) {
    const label = getServiceLabel(service, 0);
    const sep = label.includes(' — ') ? ' — ' : label.includes(' - ') ? ' - ' : null;
    return (sep ? label.split(sep)[0] : label).trim() || null;
  }
  const raw = service?.service_name || service?.name || service?.title;
  return raw ? String(raw).trim() : null;
}

/**
 * Service / Package column: type badge + one name line.
 * Package → package name; Service / Multi-Day → first service name on this row.
 */
export function AppointmentServicesCell({
  title,
  services = [],
  getServiceLabel,
  emptyLabel = '—',
  className,
  leading,
  /** When set, used as the name line (package title). Else first service name. */
  displayName,
}: {
  title?: string | null;
  services?: any[];
  getServiceLabel?: (service: any, index: number) => string;
  emptyLabel?: string;
  className?: string;
  /** Type badge only (Package / Service / Multi-Day Service) */
  leading?: ReactNode;
  displayName?: string | null;
}) {
  const name =
    (displayName ?? title)?.trim() ||
    getAppointmentServiceDisplayName(services, getServiceLabel) ||
    emptyLabel;

  return (
    <div
      className={cn(
        'min-w-0 w-full max-w-full space-y-2 flex flex-col items-start text-left',
        className
      )}
    >
      {leading ? <div className="flex items-center justify-center min-w-0">{leading}</div> : null}
      <p
        className="text-[13px] font-semibold text-slate-900 leading-snug tracking-tight break-words"
        title={name}
      >
        {name}
      </p>
    </div>
  );
}

export type DealVisitStatusBucket = 'completed' | 'confirmed' | 'cancelled' | 'missed' | string;

export type DealVisitStatusTally = {
  key: DealVisitStatusBucket;
  count: number;
  label: string;
};

const DEAL_VISIT_STATUS_ORDER: DealVisitStatusBucket[] = [
  'completed',
  'confirmed',
  'cancelled',
  'missed',
];

function dealVisitStatusLabel(key: string): string {
  switch (key) {
    case 'completed':
      return 'Completed';
    case 'confirmed':
      return 'Confirmed';
    case 'cancelled':
      return 'Cancelled';
    case 'missed':
      return 'Missed';
    default:
      return key.charAt(0).toUpperCase() + key.slice(1);
  }
}

function dealVisitStatusTone(key: string): string {
  switch (key) {
    case 'completed':
      return 'bg-sky-100 text-sky-800 ring-sky-300/80';
    case 'confirmed':
      return 'bg-emerald-100 text-emerald-800 ring-emerald-300/80';
    case 'cancelled':
      return 'bg-rose-100 text-rose-800 ring-rose-300/90';
    case 'missed':
      return 'bg-slate-100 text-slate-700 ring-slate-300/80';
    default:
      return 'bg-slate-100 text-slate-700 ring-slate-300/80';
  }
}

function DealVisitStatusIcon({ statusKey }: { statusKey: string }) {
  const iconClass = cn(APPOINTMENT_META_TAG_SCALE.icon, 'flex-shrink-0');
  switch (statusKey) {
    case 'completed':
    case 'confirmed':
      return <CheckCircle2 className={iconClass} aria-hidden />;
    case 'cancelled':
      return <XCircle className={iconClass} aria-hidden />;
    case 'missed':
      return <Ban className={iconClass} aria-hidden />;
    default:
      return null;
  }
}

/** Structured visit-status counts for multi-visit / package parents. */
export function tallyDealVisitStatuses(
  appointments: Array<{ status?: string | null }>
): DealVisitStatusTally[] {
  const counts: Record<string, number> = {};
  for (const apt of appointments) {
    const raw = String(apt.status || 'unknown').toLowerCase();
    const key =
      raw === 'no_show' || raw === 'missed'
        ? 'missed'
        : raw === 'pending'
          ? 'confirmed'
          : raw;
    counts[key] = (counts[key] || 0) + 1;
  }

  const ordered = DEAL_VISIT_STATUS_ORDER.filter((k) => counts[k]).map((k) => ({
    key: k,
    count: counts[k],
    label: dealVisitStatusLabel(k),
  }));
  const extras = Object.keys(counts)
    .filter((k) => !DEAL_VISIT_STATUS_ORDER.includes(k))
    .map((k) => ({
      key: k,
      count: counts[k],
      label: dealVisitStatusLabel(k),
    }));
  return [...ordered, ...extras];
}

export function summarizeDealVisitStatuses(
  appointments: Array<{ status?: string | null }>
): string {
  const parts = tallyDealVisitStatuses(appointments).map(
    (part) => `${part.count} ${part.label.toLowerCase()}`
  );
  return parts.length > 0 ? parts.join(' · ') : `${appointments.length} visits`;
}

/**
 * Compact status chips for multi-visit parents (replaces plain "2 confirmed · 1 cancelled").
 */
export function DealVisitStatusSummary({
  appointments,
  className,
  density = 'table',
}: {
  appointments: Array<{ status?: string | null }>;
  className?: string;
  density?: 'table' | 'compact';
}) {
  const parts = tallyDealVisitStatuses(appointments);
  const summaryTitle = summarizeDealVisitStatuses(appointments);

  if (parts.length === 0) {
    return (
      <span className={cn('text-[10px] text-slate-500', className)} title={summaryTitle}>
        {appointments.length} visits
      </span>
    );
  }

  return (
    <div
      className={cn(
        'inline-flex flex-col items-center gap-1',
        APPOINTMENT_META_TAG_SCALE.stackMax,
        density === 'compact' && 'gap-0.5',
        className
      )}
      title={summaryTitle}
      aria-label={summaryTitle}
    >
      {parts.map((part) => (
        <span
          key={part.key}
          className={cn(
            'inline-flex w-full items-center justify-center rounded-full ring-1 ring-inset font-medium leading-none whitespace-nowrap',
            APPOINTMENT_META_TAG_SCALE.h,
            APPOINTMENT_META_TAG_SCALE.px,
            APPOINTMENT_META_TAG_SCALE.gap,
            APPOINTMENT_META_TAG_SCALE.text,
            density === 'compact' && 'h-5 text-[9px] px-1.5',
            dealVisitStatusTone(part.key)
          )}
        >
          <DealVisitStatusIcon statusKey={part.key} />
          <span className="tabular-nums font-semibold">{part.count}</span>
          <span className="truncate">{part.label}</span>
        </span>
      ))}
    </div>
  );
}

export function getDealDateRangeLabel(
  siblings: Array<{ appointment_date?: string | null }>
): string | null {
  const dates = siblings
    .map((s) => s.appointment_date)
    .filter((d): d is string => Boolean(d))
    .sort();
  if (dates.length === 0) return null;
  const first = format(new Date(dates[0]), 'MMM d');
  const last = format(new Date(dates[dates.length - 1]), 'MMM d');
  if (first === last) return first;
  return `${first} – ${last}`;
}

/** Serial # — one per regular appointment or deal package (not per visit). */
export function buildAppointmentSerialById(
  rows: Array<{
    kind: string;
    appointment?: { id: string };
    primary?: { id: string };
  }>
): Map<string, number> {
  const map = new Map<string, number>();
  let n = 0;
  for (const row of rows) {
    if (row.kind === 'regular' && row.appointment?.id) {
      map.set(row.appointment.id, ++n);
    } else if (row.kind === 'deal-parent' && row.primary?.id) {
      map.set(row.primary.id, ++n);
    }
  }
  return map;
}

/**
 * Full-width package summary (Option A) — not a hollow table row with dashes.
 */
export function DealPackageSummaryBar({
  deal,
  pricing,
  customerName,
  contactLabel,
  paymentMethodLabel,
  paymentStatusLabel,
  visitStatusSummary,
  dateRangeLabel,
  formatMoney,
  className,
}: {
  deal: DealVisitInfo;
  pricing: DealPackagePricing;
  customerName: string;
  contactLabel?: string | null;
  paymentMethodLabel?: string | null;
  paymentStatusLabel?: string | null;
  visitStatusSummary?: string | null;
  dateRangeLabel?: string | null;
  formatMoney: FormatMoney;
  className?: string;
}) {
  const visitCount = Math.max(deal.siblingCount, 1);
  const metaBits = [
    deal.packageLabel,
    deal.discountPercent > 0 ? `${deal.discountPercent}% off` : null,
    `${visitCount} visit${visitCount === 1 ? '' : 's'}`,
    dateRangeLabel,
  ].filter(Boolean);

  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2.5 sm:px-4 sm:py-3 shadow-sm',
        className
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Deal package
            </span>
            {!deal.isActive && (
              <span className="text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-100 rounded px-1.5 py-0.5">
                Offer inactive
              </span>
            )}
          </div>
          <p className="text-sm font-semibold text-slate-900 truncate" title={deal.title}>
            {deal.title}
          </p>
          <p className="text-[11px] text-slate-500 leading-snug">{metaBits.join(' · ')}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600 pt-0.5">
            <span className="font-medium text-slate-800">{customerName}</span>
            {contactLabel ? <span className="truncate max-w-[220px]">{contactLabel}</span> : null}
            {paymentMethodLabel ? <span>{paymentMethodLabel}</span> : null}
            {paymentStatusLabel ? (
              <span className="font-medium text-emerald-700">{paymentStatusLabel}</span>
            ) : null}
            {visitStatusSummary ? (
              <span className="text-slate-500" title={visitStatusSummary}>
                {visitStatusSummary}
              </span>
            ) : null}
          </div>
        </div>
        <div className="shrink-0 sm:text-right">
          {pricing.packageCatalogUSD != null &&
            pricing.packageCatalogUSD > pricing.packagePaidUSD + 0.009 && (
              <p className="text-[11px] text-slate-400 line-through">
                {formatMoney(pricing.packageCatalogUSD)}
              </p>
            )}
          <p className="text-base font-semibold text-slate-900">
            {formatMoney(pricing.packagePaidUSD)}
          </p>
          {(() => {
            const breakdown = resolvePackagePriceBreakdown({
              packagePaidUSD: pricing.packagePaidUSD,
              packageCatalogUSD: pricing.packageCatalogUSD,
              discountPercent: pricing.discountPercent,
            });
            const bits = [
              pricing.discountPercent > 0 ? `${pricing.discountPercent}% off` : null,
              breakdown.taxEnabled
                ? `incl. ${formatTaxPercentLabel(breakdown.taxPercentage)} tax`
                : null,
            ].filter(Boolean);
            return (
              <p className="text-[10px] text-slate-500">
                Package price{bits.length ? ` · ${bits.join(' · ')}` : ''}
              </p>
            );
          })()}
          <p className="text-[10px] text-slate-400 mt-1">Visits below · included</p>
        </div>
      </div>
    </div>
  );
}

/** Visit / package services — deal name on top (not Day X of Y) */
export function DealVisitServicesCell({
  deal,
  services,
  getServiceLabel,
  className,
}: {
  deal: DealVisitInfo;
  services: any[];
  getServiceLabel: (service: any, index: number) => string;
  className?: string;
}) {
  return (
    <AppointmentServicesCell
      displayName={deal.title || deal.dayLabel || 'Offer'}
      services={services}
      getServiceLabel={getServiceLabel}
      emptyLabel="No services on this visit"
      className={className}
    />
  );
}

/** Package-level amount (~~catalog~~ paid) */
export function DealPackageAmountCell({
  pricing,
  formatMoney,
  className,
}: {
  pricing: DealPackagePricing;
  formatMoney: FormatMoney;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-start justify-start gap-1 min-w-0 text-left', className)}>
      {pricing.packageCatalogUSD != null &&
        pricing.packageCatalogUSD > pricing.packagePaidUSD + 0.009 && (
          <span className="text-[11px] text-slate-400 line-through leading-none">
            {formatMoney(pricing.packageCatalogUSD)}
          </span>
        )}
      <span className="text-[15px] font-bold text-slate-900 tabular-nums tracking-tight leading-none">
        {formatMoney(pricing.packagePaidUSD)}
      </span>
    </div>
  );
}

/** Visit amount under package — never look like a second card charge when included. */
export function DealVisitAmountCell({
  included,
  visitAmountUSD,
  formatMoney,
  className,
}: {
  included: boolean;
  visitAmountUSD: number;
  formatMoney: FormatMoney;
  className?: string;
}) {
  if (included || visitAmountUSD <= 0.009) {
    return (
      <div className={cn('flex flex-col gap-0.5 min-w-0', className)}>
        <span className="text-[10px] sm:text-xs font-semibold text-slate-600">Included</span>
        {visitAmountUSD > 0.009 ? (
          <span className="text-[9px] text-slate-400 leading-tight tabular-nums">
            Share {formatMoney(visitAmountUSD)} · not charged
          </span>
        ) : (
          <span className="text-[9px] text-slate-400 leading-tight">In package price</span>
        )}
      </div>
    );
  }

  return (
    <div className={cn('flex flex-col gap-0.5 min-w-0', className)}>
      <span className="text-xs sm:text-sm font-semibold text-slate-800 tabular-nums tracking-tight">
        {formatMoney(visitAmountUSD)}
      </span>
      <span className="text-[9px] text-slate-500 leading-tight">Package charge</span>
    </div>
  );
}

/**
 * Appointments list Amount for offer packages:
 * - Ledger charge on this visit → real money (package charge)
 * - $0 ledger (included day) → "Included" + muted share (not a second payment)
 */
export function OfferAwareAppointmentAmountCell({
  appointment,
  amountUSD,
  formatMoney,
  className,
  showVisitShare,
}: {
  appointment: {
    offer_id?: string | null;
    group_booking_id?: string | null;
    total_amount?: number | string | null;
  };
  amountUSD: number;
  formatMoney: FormatMoney;
  className?: string;
  /** Treat as offer-package row for Included vs charge labeling. */
  showVisitShare?: boolean;
}) {
  const isOfferPkg =
    showVisitShare ?? Boolean(appointment.offer_id && appointment.group_booking_id);
  const ledgerUSD = Number(appointment.total_amount || 0);

  // Included package day: share is display-only — never bold as if charged.
  if (isOfferPkg && ledgerUSD <= 0.009) {
    return (
      <div
        className={cn(
          'flex flex-col items-start justify-center gap-0.5 min-w-0 text-left',
          className
        )}
      >
        <span className="text-[13px] font-semibold leading-none text-slate-600">Included</span>
        {amountUSD > 0.009 ? (
          <span className="text-[10px] font-normal text-slate-400 leading-tight tabular-nums">
            Share {formatMoney(amountUSD)} · not charged
          </span>
        ) : (
          <span className="text-[10px] font-normal text-slate-400 leading-tight">
            In package price
          </span>
        )}
      </div>
    );
  }

  if (amountUSD <= 0.009 && ledgerUSD <= 0.009) {
    return (
      <div className={cn('flex flex-col items-start justify-center min-w-0 text-left', className)}>
        <span className="text-[15px] font-semibold leading-none text-slate-400">—</span>
      </div>
    );
  }

  const displayUSD = amountUSD > 0.009 ? amountUSD : ledgerUSD;

  return (
    <div className={cn('flex flex-col items-start justify-start gap-1 min-w-0 text-left', className)}>
      <span className="text-[15px] font-bold text-slate-900 tabular-nums tracking-tight leading-none">
        {formatMoney(displayUSD)}
      </span>
      {isOfferPkg ? (
        <span className="text-[11px] font-medium text-slate-400 leading-tight">Visit share</span>
      ) : null}
    </div>
  );
}

/** Expanded parent block for detail sheets — single clear package money card */
export function DealParentDetailSection({
  deal,
  formatMoney,
  currentAppointmentId,
  onSiblingClick,
  storedTax,
  visitShareUSD,
  visitDayServicesUSD,
  visitTaxAmountUSD,
  visitTaxPercentage,
  className,
}: {
  deal: DealVisitInfo;
  formatMoney: FormatMoney;
  currentAppointmentId?: string;
  onSiblingClick?: (appointmentId: string) => void;
  storedTax?: TaxCalculation | null;
  visitShareUSD?: number | null;
  visitDayServicesUSD?: number | null;
  visitTaxAmountUSD?: number | null;
  visitTaxPercentage?: number | null;
  className?: string;
}) {
  const priceBreakdown = buildDealPackagePriceBreakdown(deal, storedTax);
  const visitShare = Number(visitShareUSD ?? 0);
  const dayServices = Number(visitDayServicesUSD ?? 0);

  return (
    <section
      className={cn('rounded-xl border border-[var(--admin-border)] bg-white p-4 space-y-4 shadow-sm', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            Package payment
          </p>
          <h3 className="text-sm font-semibold text-slate-900 mt-0.5 truncate">{deal.title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            {[deal.dayLabel || 'This visit', deal.packageLabel].filter(Boolean).join(' · ')}
          </p>
        </div>
        {!deal.isActive && (
          <span className="shrink-0 text-[10px] font-medium text-amber-700 bg-amber-50 border border-amber-100 rounded px-1.5 py-0.5">
            Offer inactive
          </span>
        )}
      </div>

      <div className="rounded-lg border border-[var(--admin-border)] bg-white p-3 space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
          This visit
        </p>
        {dayServices > 0.009 || visitShare > 0.009 ? (
          <VisitShareBreakdownLines
            dayServicesUSD={dayServices > 0.009 ? dayServices : visitShare}
            discountPercent={deal.discountPercent}
            taxPercentage={Number(visitTaxPercentage ?? 0)}
            taxAmountUSD={Number(visitTaxAmountUSD ?? 0)}
            totalUSD={visitShare}
            formatMoney={formatMoney}
          />
        ) : (
          <p className="text-sm text-slate-500">—</p>
        )}
      </div>

      <div className="rounded-lg border border-[var(--admin-border)] bg-white p-3 space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
          Full package (customer paid)
        </p>
        <PackagePriceBreakdownLines
          breakdown={priceBreakdown}
          formatMoney={formatMoney}
          showFooterNote
        />
      </div>

      {deal.siblings.length > 0 && (
        <div className="border-t border-[var(--admin-border)] pt-3 space-y-1.5">
          <p className="text-xs font-medium text-slate-600">Package visits</p>
          <ul className="space-y-1">
            {deal.siblings.map((sibling: DealSibling, index: number) => {
              const isCurrent = sibling.id === currentAppointmentId;
              const label = sibling.reference_id || sibling.id.slice(0, 8);
              const dateLabel = sibling.appointment_date
                ? format(new Date(sibling.appointment_date), 'MMM d, yyyy')
                : '—';
              const siblingLedgerZero =
                Number(sibling.total_amount || 0) <= 0.009 && deal.packagePaidUSD > 0.009;
              return (
                <li
                  key={sibling.id}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs',
                    isCurrent ? 'bg-[var(--admin-blue-soft)] border border-[var(--admin-border)]' : 'hover:bg-[var(--admin-blue-soft)]/50'
                  )}
                >
                  <div className="min-w-0">
                    <p
                      className={cn(
                        'font-medium truncate',
                        isCurrent ? 'text-slate-900' : 'text-slate-700'
                      )}
                    >
                      Visit {index + 1}
                      {isCurrent ? ' · this visit' : ''}
                      {!isCurrent && siblingLedgerZero ? ' · not billed separately' : ''}
                    </p>
                    <p className="text-[10px] text-slate-500 truncate">
                      {dateLabel}
                      {sibling.status ? ` · ${String(sibling.status).replace('_', ' ')}` : ''}
                      {isCurrent && visitShare > 0.009 ? ` · ${formatMoney(visitShare)}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-[10px] text-slate-500">{label}</p>
                    {!isCurrent && onSiblingClick && (
                      <button
                        type="button"
                        className="text-[10px] text-slate-700 underline underline-offset-2"
                        onClick={() => onSiblingClick(sibling.id)}
                      >
                        Open
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
