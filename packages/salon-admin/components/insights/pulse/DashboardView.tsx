'use client';

import { useMemo, useState } from 'react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { InfoTip, PULSE, PulseKpi, pulseRow, pulseTableHead } from '@/components/insights/pulse/theme';
import { ProfessionalDrawer } from '@/components/insights/pulse/ProfessionalDrawer';
import { InsightsTablePagination, useInsightsPagination } from '@/components/insights/shared';
import { useCurrency } from '@/lib/currency-context';
import type { InsightsComputed, InsightsViewKey, ProfessionalInsightRow } from '@/lib/insights/types';
import { cn } from '@/lib/utils';

function StatusGrid({
  items,
}: {
  items: Array<{ label: string; value: number }>;
}) {
  return (
    <div className="mt-3 grid grid-cols-4 gap-2">
      {items.map((item) => (
        <div key={item.label} className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-2 py-2 text-center">
          <p className="text-lg font-semibold text-[#0f172a]">{item.value}</p>
          <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">{item.label}</p>
        </div>
      ))}
    </div>
  );
}

function GoldBars({ data, money }: { data: Array<{ label: string; value: number }>; money?: boolean }) {
  return (
    <div className="h-40 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} barSize={28}>
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--admin-muted)' }} axisLine={false} tickLine={false} />
          <Tooltip
            formatter={(value: number | string) => {
              const n = typeof value === 'number' ? value : Number(value) || 0;
              return [
                money ? n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(n),
                money ? 'Revenue' : 'Bookings',
              ];
            }}
            contentStyle={{ borderRadius: 12, borderColor: 'var(--admin-border)', fontSize: 12 }}
          />
          <Bar dataKey="value" fill="var(--admin-blue)" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PulseDashboardView({
  data,
  onOpen,
}: {
  data: InsightsComputed;
  onOpen: (key: InsightsViewKey, segment?: string) => void;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const { pulse } = data;
  const [selectedPro, setSelectedPro] = useState<ProfessionalInsightRow | null>(null);
  const [open, setOpen] = useState(false);
  const [trendMode, setTrendMode] = useState<'week' | 'month'>('week');
  const topPros = useMemo(
    () => data.professionals.slice().sort((a, b) => b.revenue - a.revenue),
    [data.professionals]
  );
  const prosPaging = useInsightsPagination(topPros, topPros.length);

  const atRisk = pulse.customersAtRisk;
  const capacityPros = pulse.capacityProsCount ?? data.professionals.length;
  const revenueTone =
    pulse.bookedRevenueChange == null
      ? undefined
      : pulse.bookedRevenueChange >= 0
        ? 'success'
        : 'danger';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <PulseKpi
          label="Total revenue"
          tip="Collected bookings + collected fees (net retained) in the selected filter window — same idea as Payments Total Revenue."
          value={money(pulse.bookedRevenue)}
          hint={pulse.bookedRevenueChangeHint}
          tone={revenueTone}
          onClick={() => onOpen('revenue')}
        />
        <PulseKpi
          label="Completed revenue"
          tip="Collected / retained money on completed visits only — excludes cancelled-but-paid and unfinished prepaid bookings."
          value={money(pulse.completedRevenue)}
          hint={pulse.completedRevenueChangeHint}
          onClick={() => onOpen('revenue')}
        />
        <PulseKpi
          label="Customers at risk"
          tip="Customers scored At-Risk or Critical (excludes Watch)."
          value={String(pulse.customersAtRisk)}
          hint="Click to view & win back →"
          onClick={() => onOpen('customers', 'at_risk')}
        />
        <PulseKpi
          label="Avg. stylist utilization"
          tip="Booked minutes ÷ available schedule minutes in the same capacity window (period capped at today)."
          value={`${pulse.avgUtilization.toFixed(1)}%`}
          hint="Room to fill schedules"
          onClick={() => onOpen('professionals')}
        />
        <PulseKpi
          label="Idle-time opportunity"
          tip="Estimated booking opportunity if idle chair hours were filled at each stylist's $/hr in the same capacity window — not cash already lost."
          value={money(pulse.idleTimeLoss)}
          hint={`Across ${capacityPros} active professionals`}
          tone="danger"
          onClick={() => onOpen('professionals', 'underutilized')}
        />
      </div>

      {pulse.dataTruncated && pulse.dataCompletenessHint ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] text-amber-900">
          Incomplete ledger: {pulse.dataCompletenessHint}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <div className={cn(PULSE.card, 'p-4')}>
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-[15px] font-semibold">
                Today{' '}
                <InfoTip text="Live calendar today. Honors Salon / Professional / Service / Year filters; independent of Period." />
              </h3>
              <p className="text-[11px] text-[var(--admin-muted)]">{pulse.today.dateLabel}</p>
            </div>
          </div>
          <p className="mt-3 text-3xl font-semibold">{pulse.today.active}</p>
          <p className="text-[11px] text-[var(--admin-muted)]">active today</p>
          <StatusGrid
            items={[
              { label: 'Confirmed', value: pulse.today.confirmed },
              { label: 'Completed', value: pulse.today.completed },
              { label: 'Cancelled', value: pulse.today.cancelled },
              { label: 'Missed', value: pulse.today.missed },
            ]}
          />
          <p className="mt-4 text-2xl font-semibold">{pulse.today.upcoming}</p>
          <p className="text-[11px] text-[var(--admin-muted)]">upcoming (confirmed / pending)</p>
          <StatusGrid
            items={[
              { label: 'Paid', value: pulse.today.paid },
              { label: 'Unpaid', value: pulse.today.unpaid },
              { label: 'Risk', value: pulse.today.risk },
              { label: 'Completed', value: pulse.today.completed },
            ]}
          />
        </div>

        <div className={cn(PULSE.card, 'p-4')}>
          <div className="flex items-start justify-between">
            <h3 className="text-[15px] font-semibold">
              This Week <InfoTip text="Live calendar week. Honors Salon / Professional / Service / Year; independent of Period." />
            </h3>
            <p className="text-[11px] text-[var(--admin-muted)]">{pulse.week.dateLabel}</p>
          </div>
          <p className="mt-3 text-3xl font-semibold">{pulse.week.active}</p>
          <p className="text-[11px] text-[var(--admin-muted)]">appointments this week</p>
          <StatusGrid
            items={[
              { label: 'Confirmed', value: pulse.week.confirmed },
              { label: 'Completed', value: pulse.week.completed },
              { label: 'Cancelled', value: pulse.week.cancelled },
              { label: 'Missed', value: pulse.week.missed },
            ]}
          />
          <p className="mt-4 text-2xl font-semibold">{money(pulse.week.revenue)}</p>
          <p className="text-[11px] text-[var(--admin-muted)]">paid, completed revenue this week</p>
          <button type="button" className="mt-4 text-[12px] font-medium text-[var(--admin-muted)] hover:text-[#0f172a]" onClick={() => onOpen('appointments')}>
            View 7-day trend →
          </button>
        </div>

        <div className={cn(PULSE.card, 'p-4')}>
          <div className="flex items-start justify-between">
            <h3 className="text-[15px] font-semibold">
              This Month <InfoTip text="Live calendar month. Honors Salon / Professional / Service / Year; independent of Period." />
            </h3>
            <p className="text-[11px] text-[var(--admin-muted)]">{pulse.month.dateLabel}</p>
          </div>
          <p className="mt-3 text-3xl font-semibold">{pulse.month.active}</p>
          <p className="text-[11px] text-[var(--admin-muted)]">appointments this month</p>
          <StatusGrid
            items={[
              { label: 'Confirmed', value: pulse.month.confirmed },
              { label: 'Completed', value: pulse.month.completed },
              { label: 'Cancelled', value: pulse.month.cancelled },
              { label: 'Missed', value: pulse.month.missed },
            ]}
          />
          <p className="mt-4 text-2xl font-semibold">{money(pulse.month.revenue)}</p>
          <p className="text-[11px] text-[var(--admin-muted)]">{pulse.month.completed} paid, completed</p>
          <div className="mt-3 space-y-1 text-[12px] text-[var(--admin-muted)]">
            <div className="flex justify-between">
              <span>Refunds (Card)</span>
              <span>{money(pulse.month.cardRefunds)}</span>
            </div>
            <div className="flex justify-between">
              <span>Lost discount</span>
              <span>{money(pulse.month.lostDiscount)}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div className={cn(PULSE.card, 'p-4')}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[15px] font-semibold">Appointment Trend</h3>
            <div className="flex gap-1">
              {(['week', 'month'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTrendMode(mode)}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] capitalize',
                    trendMode === mode ? 'bg-[var(--admin-blue)] text-[#ffffff]' : 'text-[var(--admin-muted)]'
                  )}
                >
                  {mode === 'week' ? 'Week' : 'Month'}
                </button>
              ))}
            </div>
          </div>
          <GoldBars
            data={
              trendMode === 'week'
                ? pulse.appointmentTrendWeeks || pulse.appointmentTrend
                : pulse.appointmentTrend
            }
          />
        </div>
        <div className={cn(PULSE.card, 'p-4')}>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-[15px] font-semibold">Revenue Trend</h3>
            <div className="flex gap-1">
              {(['week', 'month'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTrendMode(mode)}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 text-[11px] capitalize',
                    trendMode === mode ? 'bg-[var(--admin-blue)] text-[#ffffff]' : 'text-[var(--admin-muted)]'
                  )}
                >
                  {mode === 'week' ? 'Week' : 'Month'}
                </button>
              ))}
            </div>
          </div>
          <GoldBars
            data={
              trendMode === 'week'
                ? pulse.revenueTrendWeeks || pulse.revenueTrend
                : pulse.revenueTrend
            }
            money
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <div className={cn(PULSE.card, 'p-4 xl:col-span-2')}>
          <h3 className="mb-3 text-[15px] font-semibold">Bookings by day of week</h3>
          <GoldBars data={pulse.bookingsByDow} />
        </div>
        <div className={cn(PULSE.card, 'p-4')}>
          <h3 className="text-[15px] font-semibold">Salon Pulse — today&apos;s brief</h3>
          <p className="mt-3 text-[13px] leading-6 text-[#475569]">
            You have <strong>{atRisk} customers</strong> At-Risk / Critical in the current filter — the biggest ones are worth treating first.
            Idle chairs this period represent roughly <strong>{money(pulse.idleTimeLoss)}</strong> in estimated booking opportunity.
          </p>
          <button
            type="button"
            onClick={() => onOpen('customers', 'at_risk')}
            className="mt-4 rounded-full bg-[var(--admin-blue)] px-3 py-1.5 text-[12px] font-medium text-[#ffffff]"
          >
            Review at-risk customers →
          </button>
        </div>
      </div>

      <div className={cn(PULSE.card, 'p-4')}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-[15px] font-semibold">Top professionals by revenue</h3>
          <button type="button" className="text-[12px] text-[var(--admin-muted)]" onClick={() => onOpen('professionals')}>
            click a row to open profile
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left">
            <thead>
              <tr className="border-b border-[var(--admin-border)]">
                {['Professional', 'Branch', 'Utilization', 'Revenue', 'Rating'].map((label) => (
                  <th key={label} className={cn('py-2', pulseTableHead)}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {prosPaging.pageItems.map((row) => (
                <tr
                  key={row.id}
                  className={cn(pulseRow, 'cursor-pointer hover:bg-[var(--admin-canvas)]')}
                  onClick={() => {
                    setSelectedPro(row);
                    setOpen(true);
                  }}
                >
                  <td className="py-3">
                    <div className="font-medium">{row.name}</div>
                    <div className="text-[11px] text-[var(--admin-muted)]">{row.role}</div>
                  </td>
                  <td className="py-3 text-[var(--admin-muted)]">{row.salonName}</td>
                  <td className="py-3">{row.utilization.toFixed(1)}%</td>
                  <td className="py-3">{money(row.revenue)}</td>
                  <td className="py-3">★ {row.rating.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <InsightsTablePagination
          page={prosPaging.page}
          pageCount={prosPaging.pageCount}
          total={prosPaging.total}
          onPageChange={prosPaging.setPage}
          label="professionals"
        />
      </div>

      <ProfessionalDrawer
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setSelectedPro(null);
        }}
        professional={selectedPro}
        data={data}
      />
    </div>
  );
}
