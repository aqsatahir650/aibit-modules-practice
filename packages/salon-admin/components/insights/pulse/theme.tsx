'use client';

import { Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { orderCustomDateBounds } from '@/lib/insights/date-bounds';
import type { InsightsFilters, InsightsPeriod, RiskLevel } from '@/lib/insights/types';

export const PULSE = {
  page: 'bg-[var(--admin-canvas)] text-slate-900',
  card: 'rounded-xl border border-[var(--admin-border)] bg-white shadow-sm',
  ink: 'text-slate-900',
  muted: 'text-[var(--admin-muted)]',
  gold: 'var(--admin-blue)',
  goldSoft: 'var(--admin-blue-soft)',
};

export const PERIOD_OPTIONS: Array<{ id: InsightsPeriod; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
  { id: 'custom', label: 'Date Range' },
  { id: 'all', label: 'All History' },
];

export const PERIOD_LABELS: Record<InsightsPeriod, string> = {
  today: 'Today',
  week: 'This Week',
  month: 'This Month',
  quarter: 'This Quarter',
  year: 'This Year',
  custom: 'Date Range',
  all: 'All History',
};

const RISK_CLASS: Record<RiskLevel, string> = {
  healthy: 'bg-[#EAF6EE] text-[#2F7A4A] border-[#CDE6D5]',
  watch: 'bg-[#F8F1DE] text-[#9A7420] border-[#EAD9A8]',
  at_risk: 'bg-[#F8E8E2] text-[#B5523A] border-[#EBC9BC]',
  critical: 'bg-[#F6D9D4] text-[#A33B2C] border-[#E8B3AA]',
  opportunity: 'bg-[#E8F1F6] text-[#2F6480] border-[#C5DCE8]',
};

export function PulseRiskBadge({ risk }: { risk: RiskLevel }) {
  const labels: Record<RiskLevel, string> = {
    healthy: 'Healthy',
    watch: 'Watch',
    at_risk: 'At-Risk',
    critical: 'Critical',
    opportunity: 'Opportunity',
  };
  return (
    <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold', RISK_CLASS[risk])}>
      {labels[risk]}
    </span>
  );
}

export function InfoTip({ text }: { text: string }) {
  return (
    <span className="ml-1 inline-flex align-middle text-[#94a3b8]" title={text}>
      <Info className="h-3 w-3" />
    </span>
  );
}

export function PulsePill({
  active,
  onClick,
  title,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cn(
        'rounded-full px-3 py-1 text-[12px] font-medium transition-colors',
        active ? 'bg-[var(--admin-blue)] text-[#ffffff]' : 'text-[#475569] hover:bg-[var(--admin-blue-soft)]'
      )}
    >
      {children}
    </button>
  );
}

export function PulseKpi({
  label,
  tip,
  value,
  hint,
  tone = 'default',
  onClick,
}: {
  label: string;
  tip?: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'danger' | 'success';
  onClick?: () => void;
}) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={cn(PULSE.card, 'p-4 text-left', onClick && 'transition hover:-translate-y-0.5 hover:shadow-md')}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">
        {label}
        {tip ? <InfoTip text={tip} /> : null}
      </p>
      <p
        className={cn(
          'mt-2 text-[28px] font-semibold leading-none tracking-tight',
          tone === 'danger' ? 'text-[#B5523A]' : tone === 'success' ? 'text-[#2F7A4A]' : 'text-[#0f172a]'
        )}
      >
        {value}
      </p>
      {hint ? (
        <p className={cn('mt-2 text-[11px]', tone === 'danger' ? 'text-[#B5523A]' : tone === 'success' ? 'text-[#2F7A4A]' : 'text-[var(--admin-muted)]')}>
          {hint}
        </p>
      ) : null}
    </Comp>
  );
}

export function PulseSelect({
  label,
  tip,
  value,
  onChange,
  children,
}: {
  label: string;
  tip?: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">
        {label}
        {tip ? <InfoTip text={tip} /> : null}
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 w-full rounded-lg border border-[var(--admin-border)] bg-white px-3 text-sm text-[#0f172a] outline-none focus:border-[var(--admin-blue)]"
      >
        {children}
      </select>
    </label>
  );
}

export function PulseFilterBar({
  period,
  onPeriodChange,
  filters,
  onFiltersChange,
  salons,
  salonId,
  viewingAll,
  onSalonChange,
  professionals,
  services,
  years,
  showSalonFilter = true,
  showEntityFilters = true,
  onRiskJump,
}: {
  period: InsightsPeriod;
  onPeriodChange: (value: InsightsPeriod) => void;
  filters: InsightsFilters;
  onFiltersChange: (next: InsightsFilters) => void;
  salons: Array<{ id: string; name: string }>;
  salonId: string | null;
  viewingAll: boolean;
  onSalonChange: (id: string) => void;
  professionals: Array<{ id: string; name: string }>;
  services: Array<{ id: string; name: string }>;
  years: string[];
  showSalonFilter?: boolean;
  /** Hide Professional/Service dropdowns (e.g. Customers view). */
  showEntityFilters?: boolean;
  onRiskJump?: (kind: 'customer' | 'professional' | 'service' | 'promotion') => void;
}) {
  return (
    <div className={cn(PULSE.card, 'p-4')}>
      {showSalonFilter ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">
            Salon
            <InfoTip text="Limit every Insights number to one branch or view the whole brand." />
          </span>
          <PulsePill active={viewingAll} onClick={() => onSalonChange('all')}>
            All Salons
          </PulsePill>
          {salons.map((salon) => (
            <PulsePill
              key={salon.id}
              active={!viewingAll && salonId === salon.id}
              onClick={() => onSalonChange(salon.id)}
            >
              {salon.name}
            </PulsePill>
          ))}
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">
          Period
          <InfoTip text="Single source of truth for KPIs, tables, day-of-week and trends (utilization/idle capped at today). All History loads the full appointment ledger. Today / Week / Month cards are live-calendar ops snapshots (same salon/pro/service/year filters)." />
        </span>
        {PERIOD_OPTIONS.map((option) => (
          <PulsePill key={option.id} active={period === option.id} onClick={() => onPeriodChange(option.id)}>
            {option.label}
          </PulsePill>
        ))}
        <span className="rounded-full bg-[var(--admin-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--admin-muted)]">
          Showing:{' '}
          {period === 'custom'
            ? (() => {
                const bounds = orderCustomDateBounds(filters.customStart, filters.customEnd);
                return bounds ? `${bounds.start} → ${bounds.end}` : PERIOD_LABELS[period];
              })()
            : PERIOD_LABELS[period]}
        </span>
      </div>

      {period === 'custom' ? (
        <div className="mb-3 flex flex-wrap gap-3">
          <label className="text-[12px] text-[var(--admin-muted)]">
            From
            <input
              type="date"
              value={filters.customStart}
              max={filters.customEnd || undefined}
              onChange={(event) => {
                const customStart = event.target.value;
                const customEnd =
                  filters.customEnd && customStart && customStart > filters.customEnd
                    ? customStart
                    : filters.customEnd;
                onFiltersChange({ ...filters, customStart, customEnd });
              }}
              className="ml-2 h-9 rounded-lg border border-[var(--admin-border)] bg-white px-2 text-sm"
            />
          </label>
          <label className="text-[12px] text-[var(--admin-muted)]">
            To
            <input
              type="date"
              value={filters.customEnd}
              min={filters.customStart || undefined}
              onChange={(event) => {
                const customEnd = event.target.value;
                const customStart =
                  filters.customStart && customEnd && customEnd < filters.customStart
                    ? customEnd
                    : filters.customStart;
                onFiltersChange({ ...filters, customStart, customEnd });
              }}
              className="ml-2 h-9 rounded-lg border border-[var(--admin-border)] bg-white px-2 text-sm"
            />
          </label>
        </div>
      ) : null}

      <div
        className={cn(
          'grid grid-cols-1 gap-3',
          showEntityFilters ? 'sm:grid-cols-3' : 'sm:grid-cols-1 sm:max-w-xs'
        )}
      >
        <PulseSelect
          label="Year"
          tip="Intersect with Period. Pairing Year with Today/Week/Month outside that year returns empty results."
          value={filters.year}
          onChange={(year) => onFiltersChange({ ...filters, year })}
        >
          <option value="all">All Years</option>
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </PulseSelect>
        {showEntityFilters ? (
          <>
            <PulseSelect
              label="Professional"
              tip="Limit Insights to one stylist or barber."
              value={filters.professionalId}
              onChange={(professionalId) => onFiltersChange({ ...filters, professionalId })}
            >
              <option value="all">All Professionals</option>
              {professionals.map((pro) => (
                <option key={pro.id} value={pro.id}>
                  {pro.name}
                </option>
              ))}
            </PulseSelect>
            <PulseSelect
              label="Service"
              tip="Limit Insights to one catalogue item."
              value={filters.serviceId}
              onChange={(serviceId) => onFiltersChange({ ...filters, serviceId })}
            >
              <option value="all">All Services</option>
              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </PulseSelect>
          </>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-4 text-[12px] font-medium text-[var(--admin-muted)]">
        <button type="button" className="hover:text-[#0f172a]" onClick={() => onRiskJump?.('customer')}>
          Customer at Risk
        </button>
        <button type="button" className="hover:text-[#0f172a]" onClick={() => onRiskJump?.('professional')}>
          Professional at Risk
        </button>
        <button type="button" className="hover:text-[#0f172a]" onClick={() => onRiskJump?.('service')}>
          Service at Risk
        </button>
        <button type="button" className="hover:text-[#0f172a]" onClick={() => onRiskJump?.('promotion')}>
          Promotion at Risk
        </button>
      </div>
    </div>
  );
}

export function PulseTableWrap({ children }: { children: React.ReactNode }) {
  return <div className="overflow-x-auto">{children}</div>;
}

export const pulseTableHead = 'text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]';
export const pulseRow = 'border-b border-[var(--admin-border)] text-[13px] text-[#0f172a] last:border-0';
