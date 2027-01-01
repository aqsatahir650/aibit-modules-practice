'use client';

import { useEffect, useMemo, useState } from 'react';
import { InfoTip, PULSE, PulsePill, PulseRiskBadge, pulseRow, pulseTableHead } from '@/components/insights/pulse/theme';
import { CustomerInsightsDrawer } from '@/components/insights/pulse/CustomerInsightsDrawer';
import { ProfessionalDrawer } from '@/components/insights/pulse/ProfessionalDrawer';
import { ServiceDrawer } from '@/components/insights/pulse/ServiceDrawer';
import { useCurrency } from '@/lib/currency-context';
import type { CustomerInsightRow, InsightsComputed, ProfessionalInsightRow, ServiceInsightRow } from '@/lib/insights/types';
import { cn } from '@/lib/utils';
import { InsightsTablePagination, matchesQuery, useInsightsPagination } from '@/components/insights/shared';

function CountChip({ label, count, tone }: { label: string; count: number; tone?: string }) {
  return (
    <span className={cn('text-[12px] font-medium', tone || 'text-[var(--admin-muted)]')}>
      {count} {label}
    </span>
  );
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      className="h-9 w-full max-w-xs rounded-full border border-[var(--admin-border)] bg-white px-4 text-sm outline-none focus:border-[var(--admin-blue)]"
    />
  );
}

const CUSTOMER_SEGMENT_BASIS: Record<string, string> = {
  all: 'Every customer in the current salon / year filters. Category chips below are mutually exclusive. Table rows sort by lifetime value.',
  new: 'New = 1 or fewer completed visits, and not VIP / At-risk.',
  loyal: 'Loyal = 2+ completed visits, not in top-10% VIP spend band, and not At-risk / Critical.',
  vip: 'VIP = top ~10% of paying customers by lifetime value, with at least 3 completed visits (and not At-risk / Critical).',
  at_risk: 'At-risk = churn score puts the client in At-Risk or Critical (overrides VIP / Loyal / New).',
};

export function PulseCustomersView({ data, segment }: { data: InsightsComputed; segment?: string }) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(segment || 'all');
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerInsightRow | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!segment) return;
    setFilter(segment);
  }, [segment]);

  const counts = useMemo(() => {
    const rows = data.customers;
    return {
      all: rows.length,
      // Exclusive category counts — must sum to All.
      new: rows.filter((row) => row.category === 'New').length,
      loyal: rows.filter((row) => row.category === 'Loyal').length,
      vip: rows.filter((row) => row.category === 'VIP').length,
      risk: rows.filter((row) => row.category === 'At-risk').length,
    };
  }, [data.customers]);

  const rows = useMemo(
    () =>
      data.customers.filter((row) => {
        if (filter === 'new' && row.category !== 'New') return false;
        if (filter === 'loyal' && row.category !== 'Loyal') return false;
        if (filter === 'vip' && row.category !== 'VIP') return false;
        if (filter === 'at_risk' && row.category !== 'At-risk') return false;
        return matchesQuery(
          [row.name, row.referenceId, row.phone, row.email, row.gender, row.category, row.segment],
          query
        );
      }),
    [data.customers, filter, query]
  );
  const healthCounts = useMemo(
    () => ({
      healthy: rows.filter((row) => row.health === 'healthy').length,
      watch: rows.filter((row) => row.health === 'watch').length,
      atRisk: rows.filter((row) => row.health === 'at_risk').length,
      critical: rows.filter((row) => row.health === 'critical').length,
    }),
    [rows]
  );
  const paging = useInsightsPagination(rows, `${filter}|${query}|${rows.length}`);

  return (
    <div className="space-y-3">
      <div className={cn(PULSE.card, 'flex flex-wrap items-center gap-2 p-3')}>
        {[
          { id: 'all', label: `All ${counts.all}` },
          { id: 'new', label: `New ${counts.new}` },
          { id: 'loyal', label: `Loyal ${counts.loyal}` },
          { id: 'vip', label: `VIP ${counts.vip}` },
          { id: 'at_risk', label: `At-risk ${counts.risk}` },
        ].map((option) => (
          <PulsePill
            key={option.id}
            active={filter === option.id}
            onClick={() => setFilter(option.id)}
            title={CUSTOMER_SEGMENT_BASIS[option.id]}
          >
            {option.label}
          </PulsePill>
        ))}
        <div className="ml-auto">
          <SearchBox value={query} onChange={setQuery} placeholder="Search name, phone, email…" />
        </div>
      </div>

      <div className="rounded-xl border border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)] px-3.5 py-2.5 leading-relaxed">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--admin-blue)]">
          Who appears in this tab
        </p>
        <p className="mt-1 text-[13px] font-medium text-[#0f172a]">
          {CUSTOMER_SEGMENT_BASIS[filter] || CUSTOMER_SEGMENT_BASIS.all}
        </p>
        <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
          Rows sort by collected LTV. Service LTV counts completed visits only. Risk is a separate churn score and can differ from Category.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-1 text-[12px]">
        <span className="text-[var(--admin-muted)]">{rows.length} customers shown</span>
        <CountChip label="Healthy" count={healthCounts.healthy} tone="text-[#2F7A4A]" />
        <CountChip label="Watch" count={healthCounts.watch} tone="text-[#9A7420]" />
        <CountChip label="At-Risk" count={healthCounts.atRisk} tone="text-[#B5523A]" />
        <CountChip label="Critical" count={healthCounts.critical} tone="text-[#A33B2C]" />
      </div>

      <div className={cn(PULSE.card, 'overflow-x-auto')}>
        <table className="w-full min-w-[1080px] text-left">
          <thead>
            <tr className="border-b border-[var(--admin-border)]">
              {[
                'Customer',
                'Gender',
                'Category',
                'Risk',
                'Visits',
                'Avg Ticket',
                'Service LTV',
                'Lifetime Value',
                'Last Visit',
              ].map((label) => (
                <th key={label} className={cn('px-4 py-3', pulseTableHead)}>
                  {label}
                  {label === 'Category' ? (
                    <InfoTip text="Mutually exclusive: At-risk > VIP > Loyal > New. See ranking note above each tab." />
                  ) : null}
                  {label === 'Risk' ? (
                    <InfoTip text="Churn score from recency, visit/spend decline, cancellations, switching and ratings." />
                  ) : null}
                  {label === 'Service LTV' ? (
                    <InfoTip text="Collected / retained money on completed visits only." />
                  ) : null}
                  {label === 'Lifetime Value' ? (
                    <InfoTip text="All collected / retained cash (includes cancelled-but-paid and unfinished prepaid). Matches Payments Total Revenue idea." />
                  ) : null}
                  {label === 'Avg Ticket' ? (
                    <InfoTip text="Service LTV ÷ completed visits." />
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paging.pageItems.map((row) => (
              <tr
                key={row.id}
                className={cn(
                  pulseRow,
                  'cursor-pointer hover:bg-[var(--admin-canvas)]',
                  selectedCustomer?.id === row.id && open ? 'bg-[#F7F1E8]' : null
                )}
                onClick={() => {
                  setSelectedCustomer(row);
                  setOpen(true);
                }}
              >
                <td className="px-4 py-3">
                  <div className="font-medium">{row.name}</div>
                  <div className="text-[11px] text-[var(--admin-muted)]">
                    {row.phone || row.referenceId}
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-[var(--admin-blue-soft)] px-2 py-0.5 text-[11px] text-[var(--admin-muted)]">{row.gender || '—'}</span>
                </td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-[#F8F1DE] px-2 py-0.5 text-[11px] font-medium text-[#8A6A2A]">{row.category}</span>
                </td>
                <td className="px-4 py-3">
                  <PulseRiskBadge risk={row.health} />
                </td>
                <td className="px-4 py-3">{row.visits}</td>
                <td className="px-4 py-3">{money(row.avgTicket)}</td>
                <td className="px-4 py-3">{money(row.serviceLifetimeValue)}</td>
                <td className="px-4 py-3">{money(row.lifetimeValue)}</td>
                <td className="px-4 py-3 text-[var(--admin-muted)]">
                  {row.daysSinceVisit != null ? `${row.daysSinceVisit}d ago` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <InsightsTablePagination
        page={paging.page}
        pageCount={paging.pageCount}
        total={paging.total}
        onPageChange={paging.setPage}
        label="customers"
      />
      <CustomerInsightsDrawer
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSelectedCustomer(null);
        }}
        customer={selectedCustomer}
        data={data}
      />
    </div>
  );
}

const PROFESSIONAL_BAND_BASIS: Record<string, string> = {
  all: 'Every professional in the current salon / year filters. A Service filter keeps only staff who offer that service (specialization); metrics use that service’s bookings. Band chips are mutually exclusive. Rows sort by utilization (lowest first).',
  underutilized: 'Underutilized = utilization under 45%, and not flagged At-risk / Critical.',
  balanced: 'Balanced = utilization 45–75%, and not At-risk / Critical.',
  high: 'High = utilization 75–90%, and not At-risk / Critical.',
  overloaded: 'Overloaded = utilization 90%+, and not At-risk / Critical.',
  at_risk: 'At-risk = churn/ops risk is At-Risk or Critical (overrides occupancy band).',
};

function professionalBandKey(row: ProfessionalInsightRow): string {
  const band = row.band || row.occupancy || 'Balanced';
  if (band === 'At-risk') return 'at_risk';
  if (band === 'Underutilized') return 'underutilized';
  if (band === 'Overloaded') return 'overloaded';
  if (band === 'High') return 'high';
  return 'balanced';
}

export function PulseProfessionalsView({ data, segment }: { data: InsightsComputed; segment?: string }) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const [query, setQuery] = useState('');
  const initialFilter =
    segment === 'at_risk' || segment === 'underutilized' || segment === 'healthy' || segment === 'watch'
      ? segment === 'healthy' || segment === 'watch'
        ? 'all'
        : segment
      : 'all';
  const [filter, setFilter] = useState(initialFilter);
  const [selected, setSelected] = useState<ProfessionalInsightRow | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!segment) return;
    if (segment === 'at_risk' || segment === 'underutilized') setFilter(segment);
  }, [segment]);

  const counts = useMemo(() => {
    const rows = data.professionals;
    return {
      all: rows.length,
      underutilized: rows.filter((row) => professionalBandKey(row) === 'underutilized').length,
      balanced: rows.filter((row) => professionalBandKey(row) === 'balanced').length,
      high: rows.filter((row) => professionalBandKey(row) === 'high').length,
      overloaded: rows.filter((row) => professionalBandKey(row) === 'overloaded').length,
      atRisk: rows.filter((row) => professionalBandKey(row) === 'at_risk').length,
    };
  }, [data.professionals]);

  const rows = useMemo(
    () =>
      data.professionals.filter((row) => {
        if (filter !== 'all' && professionalBandKey(row) !== filter) return false;
        return matchesQuery(
          [row.name, row.role, row.salonName, row.email, row.phone, row.band, row.occupancy],
          query
        );
      }),
    [data.professionals, filter, query]
  );
  const healthCounts = useMemo(
    () => ({
      healthy: rows.filter((row) => row.risk === 'healthy').length,
      watch: rows.filter((row) => row.risk === 'watch').length,
      atRisk: rows.filter((row) => row.risk === 'at_risk').length,
      critical: rows.filter((row) => row.risk === 'critical').length,
    }),
    [rows]
  );
  const paging = useInsightsPagination(rows, `${filter}|${query}|${rows.length}`);

  return (
    <div className="space-y-3">
      <div className={cn(PULSE.card, 'flex flex-wrap items-center gap-2 p-3')}>
        {[
          { id: 'all', label: `All ${counts.all}` },
          { id: 'underutilized', label: `Underutilized ${counts.underutilized}` },
          { id: 'balanced', label: `Balanced ${counts.balanced}` },
          { id: 'high', label: `High ${counts.high}` },
          { id: 'overloaded', label: `Overloaded ${counts.overloaded}` },
          { id: 'at_risk', label: `At-risk ${counts.atRisk}` },
        ].map((option) => (
          <PulsePill
            key={option.id}
            active={filter === option.id}
            onClick={() => setFilter(option.id)}
            title={PROFESSIONAL_BAND_BASIS[option.id]}
          >
            {option.label}
          </PulsePill>
        ))}
        <div className="ml-auto">
          <SearchBox value={query} onChange={setQuery} placeholder="Search name, role, branch…" />
        </div>
      </div>

      <div className="rounded-xl border border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)] px-3.5 py-2.5 leading-relaxed">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--admin-blue)]">
          Who appears in this tab
        </p>
        <p className="mt-1 text-[13px] font-medium text-[#0f172a]">
          {PROFESSIONAL_BAND_BASIS[filter] || PROFESSIONAL_BAND_BASIS.all}
        </p>
        <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
          Professional picks one stylist. Service shows who can perform it, with KPIs from that service’s appointments.
          Risk (Healthy / Watch / At-Risk / Critical) is a separate score and can differ from Band.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-1 text-[12px]">
        <span className="text-[var(--admin-muted)]">{rows.length} professionals shown</span>
        <CountChip label="Healthy" count={healthCounts.healthy} tone="text-[#2F7A4A]" />
        <CountChip label="Watch" count={healthCounts.watch} tone="text-[#9A7420]" />
        <CountChip label="At-Risk" count={healthCounts.atRisk} tone="text-[#B5523A]" />
        <CountChip label="Critical" count={healthCounts.critical} tone="text-[#A33B2C]" />
      </div>

      <div className={cn(PULSE.card, 'overflow-x-auto')}>
        <table className="w-full min-w-[980px] text-left">
          <thead>
            <tr className="border-b border-[var(--admin-border)]">
              {['Professional', 'Branch', 'Band', 'Status', 'Utilization', 'Revenue', 'Revenue/hr', 'Idle opportunity'].map(
                (label) => (
                  <th key={label} className={cn('px-4 py-3', pulseTableHead)}>
                    {label}
                    {label === 'Band' ? (
                      <InfoTip text="Mutually exclusive: At-risk > Overloaded > Underutilized > High > Balanced." />
                    ) : null}
                    {label === 'Status' ? (
                      <InfoTip text="Ops risk from utilization, ratings, repeat rate, cancellations and revenue trend." />
                    ) : null}
                    {label === 'Idle opportunity' ? (
                      <InfoTip text="Unbooked hours × revenue/hr in the same capacity window." />
                    ) : null}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {paging.pageItems.map((row) => (
              <tr
                key={row.id}
                className={cn(
                  pulseRow,
                  'cursor-pointer hover:bg-[var(--admin-canvas)]',
                  selected?.id === row.id && open ? 'bg-[#F7F1E8]' : null
                )}
                onClick={() => {
                  setSelected(row);
                  setOpen(true);
                }}
              >
                <td className="px-4 py-3">
                  <div className="font-medium">{row.name}</div>
                  <div className="text-[11px] text-[var(--admin-muted)]">{row.role}</div>
                </td>
                <td className="px-4 py-3 text-[var(--admin-muted)]">{row.salonName}</td>
                <td className="px-4 py-3">
                  <span className="rounded-full bg-[#F8F1DE] px-2 py-0.5 text-[11px] font-medium text-[#8A6A2A]">
                    {row.band || row.occupancy}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <PulseRiskBadge risk={row.risk} />
                </td>
                <td className="px-4 py-3">{row.utilization.toFixed(1)}%</td>
                <td className="px-4 py-3">{money(row.revenue)}</td>
                <td className="px-4 py-3">{money(row.revenuePerHour)}</td>
                <td className="px-4 py-3">{money(row.idleTimeLoss)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <InsightsTablePagination
        page={paging.page}
        pageCount={paging.pageCount}
        total={paging.total}
        onPageChange={paging.setPage}
        label="professionals"
      />
      <ProfessionalDrawer
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSelected(null);
        }}
        professional={selected}
        data={data}
      />
    </div>
  );
}

export function PulseServicesView({
  data,
  onOpenCustomers,
}: {
  data: InsightsComputed;
  onOpenCustomers?: (segment?: string) => void;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'catalogue' | 'trend'>('catalogue');
  const [category, setCategory] = useState('all');
  const [selected, setSelected] = useState<ServiceInsightRow | null>(null);
  const [open, setOpen] = useState(false);

  const categories = useMemo(() => {
    const map = new Map<string, number>();
    data.services.forEach((row) => map.set(row.category, (map.get(row.category) || 0) + 1));
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [data.services]);

  const rows = useMemo(
    () =>
      data.services.filter((row) => {
        if (category !== 'all' && row.category !== category) return false;
        return matchesQuery([row.name, row.category, row.subCategory, row.status], query);
      }),
    [data.services, category, query]
  );
  const healthCounts = useMemo(
    () => ({
      healthy: rows.filter((row) => row.health === 'healthy').length,
      watch: rows.filter((row) => row.health === 'watch').length,
      atRisk: rows.filter((row) => row.health === 'at_risk').length,
      critical: rows.filter((row) => row.health === 'critical').length,
    }),
    [rows]
  );
  const paging = useInsightsPagination(rows, `${tab}|${category}|${query}|${rows.length}`);

  return (
    <div className="space-y-3">
      <div className="flex gap-4 border-b border-[var(--admin-border)] px-1 text-[13px]">
        <button
          type="button"
          className={cn(
            'border-b-2 pb-2',
            tab === 'catalogue'
              ? 'border-[var(--admin-blue)] font-semibold'
              : 'border-transparent text-[var(--admin-muted)]'
          )}
          onClick={() => setTab('catalogue')}
        >
          Catalogue
        </button>
        <button
          type="button"
          className={cn(
            'border-b-2 pb-2',
            tab === 'trend'
              ? 'border-[var(--admin-blue)] font-semibold'
              : 'border-transparent text-[var(--admin-muted)]'
          )}
          onClick={() => setTab('trend')}
        >
          Trend & Deep Analysis
        </button>
      </div>

      <div className={cn(PULSE.card, 'flex flex-wrap items-center gap-2 p-3')}>
        <PulsePill active={category === 'all'} onClick={() => setCategory('all')}>
          All {data.services.length}
        </PulsePill>
        {categories.map(([name, count]) => (
          <PulsePill key={name} active={category === name} onClick={() => setCategory(name)}>
            {name} {count}
          </PulsePill>
        ))}
        <div className="ml-auto">
          <SearchBox value={query} onChange={setQuery} placeholder="Search service…" />
        </div>
      </div>

      <div className="rounded-xl border border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)] px-3.5 py-2.5 leading-relaxed">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--admin-blue)]">
          Who appears in this tab
        </p>
        <p className="mt-1 text-[13px] font-medium text-[#0f172a]">
          {tab === 'catalogue'
            ? 'Live catalogue for the current salon / year / Professional / Service filters. Category chips partition the menu. Rows sort by bookings.'
            : 'Same catalogue with demand metrics — booking share, revenue/hr, and cancelled demand for the current filters.'}
        </p>
        <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
          Professional keeps services that stylist can perform. Open a row for Overview / Trend / Ratings, and Message
          favorites (Email + In-App push; WhatsApp / SMS Upcoming).
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 px-1 text-[12px]">
        <span className="text-[var(--admin-muted)]">{rows.length} services shown</span>
        <CountChip label="Healthy" count={healthCounts.healthy} tone="text-[#2F7A4A]" />
        <CountChip label="Watch" count={healthCounts.watch} tone="text-[#9A7420]" />
        <CountChip label="At-Risk" count={healthCounts.atRisk} tone="text-[#B5523A]" />
        <CountChip label="Critical" count={healthCounts.critical} tone="text-[#A33B2C]" />
      </div>

      <div className={cn(PULSE.card, 'overflow-x-auto')}>
        <table className="w-full min-w-[980px] text-left">
          <thead>
            <tr className="border-b border-[var(--admin-border)]">
              {(tab === 'trend'
                ? ['Service', 'Category', 'Bookings', 'Share', 'Revenue/hr', 'Cancelled', 'Favorites', 'Status']
                : ['Service', 'Category', 'Price', 'Status', 'Revenue/hr', 'Bookings', 'Cancelled', 'Favorites']
              ).map((label) => (
                <th key={label} className={cn('px-4 py-3', pulseTableHead)}>
                  {label}
                  {label === 'Favorites' ? (
                    <InfoTip text="Customers who saved this service. Message favorites reaches this audience." />
                  ) : null}
                  {label === 'Cancelled' ? (
                    <InfoTip text="Cancelled demand for this service in the current filter window." />
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paging.pageItems.map((row) => (
              <tr
                key={row.id}
                className={cn(
                  pulseRow,
                  'cursor-pointer hover:bg-[var(--admin-canvas)]',
                  selected?.id === row.id && open ? 'bg-[#F7F1E8]' : null
                )}
                onClick={() => {
                  setSelected(row);
                  setOpen(true);
                }}
              >
                <td className="px-4 py-3 font-medium">{row.name}</td>
                <td className="px-4 py-3 text-[var(--admin-muted)]">{row.category}</td>
                {tab === 'catalogue' ? (
                  <>
                    <td className="px-4 py-3">{money(row.priceFrom)}</td>
                    <td className="px-4 py-3">
                      <PulseRiskBadge risk={row.health} />
                    </td>
                    <td className="px-4 py-3">{money(row.revenuePerHour)}</td>
                    <td className="px-4 py-3">{row.bookings}</td>
                    <td className="px-4 py-3">{row.savedNotBooked}</td>
                    <td className="px-4 py-3">{row.favorites}</td>
                  </>
                ) : (
                  <>
                    <td className="px-4 py-3">{row.bookings}</td>
                    <td className="px-4 py-3">{row.bookingShare.toFixed(1)}%</td>
                    <td className="px-4 py-3">{money(row.revenuePerHour)}</td>
                    <td className="px-4 py-3">{row.savedNotBooked}</td>
                    <td className="px-4 py-3">{row.favorites}</td>
                    <td className="px-4 py-3">
                      <PulseRiskBadge risk={row.health} />
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <InsightsTablePagination
        page={paging.page}
        pageCount={paging.pageCount}
        total={paging.total}
        onPageChange={paging.setPage}
        label="services"
      />
      <ServiceDrawer
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSelected(null);
        }}
        service={selected}
        data={data}
        onFindFavorites={() => onOpenCustomers?.()}
      />
    </div>
  );
}
