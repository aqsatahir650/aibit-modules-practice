'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { InsightsFilters, InsightsPeriod, InsightsRiskFilter, RiskLevel } from '@/lib/insights/types';

/** Shared page size for Insights tabular views. */
export const INSIGHTS_PAGE_SIZE = 10;

/** Client-side paging for filtered Insights tables (resets when `resetKey` changes). */
export function useInsightsPagination<T>(rows: T[], resetKey?: string | number) {
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  const pageCount = Math.max(1, Math.ceil(rows.length / INSIGHTS_PAGE_SIZE));
  const pageSafe = Math.min(page, pageCount);
  const pageItems = useMemo(() => {
    const start = (pageSafe - 1) * INSIGHTS_PAGE_SIZE;
    return rows.slice(start, start + INSIGHTS_PAGE_SIZE);
  }, [rows, pageSafe]);

  return {
    page: pageSafe,
    setPage,
    pageCount,
    pageItems,
    total: rows.length,
    pageSize: INSIGHTS_PAGE_SIZE,
  };
}

export function InsightsTablePagination({
  page,
  pageCount,
  total,
  pageSize = INSIGHTS_PAGE_SIZE,
  onPageChange,
  label = 'rows',
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  label?: string;
}) {
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--admin-border)] px-1 pt-3"
      role="navigation"
      aria-label="Table pagination"
    >
      <p className="text-[12px] text-[var(--admin-muted)]">
        Showing <span className="font-semibold text-[#0f172a]">{from}–{to}</span> of{' '}
        <span className="font-semibold text-[#0f172a]">{total}</span> {label}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="h-9 rounded-full border border-[var(--admin-border)] bg-white px-3 text-[12px] font-semibold text-[#1e293b] disabled:cursor-not-allowed disabled:opacity-40"
        >
          ← Previous
        </button>
        <span className="min-w-[5.5rem] text-center text-[12px] font-medium text-[var(--admin-muted)]">
          Page {page} of {pageCount}
        </span>
        <button
          type="button"
          disabled={page >= pageCount}
          onClick={() => onPageChange(Math.min(pageCount, page + 1))}
          className="h-9 rounded-full border border-[var(--admin-border)] bg-white px-3 text-[12px] font-semibold text-[#1e293b] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next →
        </button>
      </div>
    </div>
  );
}

export const RISK_STYLES: Record<RiskLevel, string> = {
  healthy: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  watch: 'bg-amber-50 text-amber-700 border-amber-200',
  at_risk: 'bg-orange-50 text-orange-700 border-orange-200',
  critical: 'bg-rose-50 text-rose-700 border-rose-200',
  opportunity: 'bg-sky-50 text-sky-700 border-sky-200',
};

export const RISK_LABELS: Record<RiskLevel, string> = {
  healthy: 'Healthy',
  watch: 'Watch',
  at_risk: 'At Risk',
  critical: 'Critical',
  opportunity: 'Opportunity',
};

export function RiskBadge({ risk }: { risk: RiskLevel }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize',
        RISK_STYLES[risk]
      )}
    >
      {RISK_LABELS[risk]}
    </span>
  );
}

function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ id: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <div className="inline-flex max-w-full flex-wrap rounded-full bg-slate-100 p-1">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            className={cn(
              'rounded-full px-3 py-1 text-xs font-medium transition-colors',
              value === option.id ? 'bg-white text-[var(--admin-blue-strong)] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PeriodTabs({
  value,
  onChange,
}: {
  value: InsightsPeriod;
  onChange: (value: InsightsPeriod) => void;
}) {
  return (
    <SegmentedControl
      label="Period"
      value={value}
      onChange={onChange}
      options={[
        { id: 'month', label: 'This Month' },
        { id: 'quarter', label: 'Quarter' },
        { id: 'year', label: 'Year' },
        { id: 'all', label: 'All' },
      ]}
    />
  );
}

export function InsightsFilterBar({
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
  showSalonFilter = true,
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
  showSalonFilter?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="flex flex-wrap gap-4">
          <PeriodTabs value={period} onChange={onPeriodChange} />
          <SegmentedControl
            label="Risk"
            value={filters.risk}
            onChange={(risk: InsightsRiskFilter) => onFiltersChange({ ...filters, risk })}
            options={[
              { id: 'all', label: 'All' },
              { id: 'healthy', label: 'Healthy' },
              { id: 'watch', label: 'Watch' },
              { id: 'at_risk', label: 'At Risk' },
              { id: 'critical', label: 'Critical' },
            ]}
          />
        </div>

        <div
          className={cn(
            'grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2',
            showSalonFilter ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
          )}
        >
          {showSalonFilter ? (
            <label className="block min-w-0">
              <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Salon
              </span>
              <select
                value={viewingAll ? 'all' : salonId || 'all'}
                onChange={(event) => onSalonChange(event.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none ring-[var(--admin-blue)] focus:ring-2"
              >
                <option value="all">All Salons</option>
                {salons.map((salon) => (
                  <option key={salon.id} value={salon.id}>
                    {salon.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="block min-w-0">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Professional
            </span>
            <select
              value={filters.professionalId}
              onChange={(event) => onFiltersChange({ ...filters, professionalId: event.target.value })}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none ring-[var(--admin-blue)] focus:ring-2"
            >
              <option value="all">All Professionals</option>
              {professionals.map((pro) => (
                <option key={pro.id} value={pro.id}>
                  {pro.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Service
            </span>
            <select
              value={filters.serviceId}
              onChange={(event) => onFiltersChange({ ...filters, serviceId: event.target.value })}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none ring-[var(--admin-blue)] focus:ring-2"
            >
              <option value="all">All Services</option>
              {services.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Search
            </span>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={filters.search}
                onChange={(event) => onFiltersChange({ ...filters, search: event.target.value })}
                placeholder="Search customer"
                className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm outline-none ring-[var(--admin-blue)] focus:ring-2"
              />
            </div>
          </label>
        </div>
      </div>
    </div>
  );
}

export function PillFilters({
  options,
  value,
  onChange,
}: {
  options: Array<{ id: string; label: string }>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => onChange(option.id)}
          className={cn(
            'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
            value === option.id
              ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function TableSearch({
  value,
  onChange,
  placeholder = 'Search every field in this table...',
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-10 w-full rounded-full border border-slate-200 bg-white pl-10 pr-4 text-sm outline-none ring-[var(--admin-blue)] focus:ring-2"
      />
    </div>
  );
}

export function matchesQuery(values: Array<string | number | null | undefined>, query: string): boolean {
  if (!query.trim()) return true;
  const needle = query.toLowerCase();
  return values.some((value) => String(value ?? '').toLowerCase().includes(needle));
}
