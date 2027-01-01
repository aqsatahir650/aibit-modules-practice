'use client';

import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { InfoTip, PULSE, PulseKpi, PulseRiskBadge, pulseRow, pulseTableHead } from '@/components/insights/pulse/theme';
import { useCurrency } from '@/lib/currency-context';
import type { InsightsComputed, InsightsViewKey } from '@/lib/insights/types';
import { cn } from '@/lib/utils';

export function PulseRevenueView({
  data,
  onOpen,
}: {
  data: InsightsComputed;
  onOpen: (key: InsightsViewKey, segment?: string) => void;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const { pulse } = data;
  const totalPaymentValue = pulse.paymentStatus.reduce((sum, row) => sum + row.value, 0) || 1;
  const totalMethodValue = pulse.paymentMethods.reduce((sum, row) => sum + row.value, 0) || 1;
  const customerRisk = {
    healthy: data.customers.filter((row) => row.health === 'healthy').length,
    watch: data.customers.filter((row) => row.health === 'watch').length,
    atRisk: data.customers.filter((row) => row.health === 'at_risk').length,
    critical: data.customers.filter((row) => row.health === 'critical').length,
  };
  const staffRisk = {
    healthy: data.professionals.filter((row) => row.risk === 'healthy').length,
    watch: data.professionals.filter((row) => row.risk === 'watch').length,
    atRisk: data.professionals.filter((row) => row.risk === 'at_risk').length,
    critical: data.professionals.filter((row) => row.risk === 'critical').length,
  };
  const serviceRisk = {
    healthy: data.services.filter((row) => row.health === 'healthy').length,
    watch: data.services.filter((row) => row.health === 'watch').length,
    atRisk: data.services.filter((row) => row.health === 'at_risk').length,
    critical: data.services.filter((row) => row.health === 'critical').length,
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <PulseKpi
          label="Total revenue"
          tip="Collected bookings + collected fees (net retained) in the selected filter window — same idea as Payments Total Revenue."
          value={money(pulse.bookedRevenue)}
          hint={pulse.bookedRevenueChangeHint}
          tone={
            pulse.bookedRevenueChange == null
              ? undefined
              : pulse.bookedRevenueChange >= 0
                ? 'success'
                : 'danger'
          }
        />
        <PulseKpi
          label="Completed revenue"
          tip="Collected / retained money on completed visits only — excludes cancelled-but-paid and unfinished prepaid bookings."
          value={money(pulse.completedRevenue)}
          hint={pulse.completedRevenueChangeHint}
          tone={
            pulse.completedRevenueChange == null
              ? undefined
              : pulse.completedRevenueChange >= 0
                ? 'success'
                : 'danger'
          }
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
          tip="Booked minutes ÷ available schedule minutes in the same capacity window."
          value={`${pulse.avgUtilization.toFixed(1)}%`}
          hint="Room to fill schedules"
        />
        <PulseKpi
          label="Idle-time opportunity"
          tip="Estimated booking opportunity if idle hours were filled at each stylist's $/hr (same capacity window) — not cash already lost."
          value={money(pulse.idleTimeLoss)}
          hint={`Across ${pulse.capacityProsCount ?? data.professionals.length} active professionals`}
          tone="danger"
        />
        <PulseKpi
          label="At-risk customer LTV"
          tip="Sum of lifetime value for customers currently At-Risk or Critical (win-back pool, not a recovery estimate)."
          value={money(pulse.recoverableAtRisk)}
          hint={`${pulse.customersAtRisk} at-risk customers`}
        />
        <PulseKpi
          label="Cancellation rate"
          tip="Cancelled visits ÷ live bookings in this window. Reschedule-source ledger rows are excluded."
          value={`${pulse.cancellationRate.toFixed(1)}%`}
          hint="Reschedule sources excluded"
          tone={pulse.cancellationRate >= 12 ? 'danger' : undefined}
        />
        <PulseKpi
          label="Refunds (not completed)"
          tip="Actual refund amounts on visits that are not completed (same window)."
          value={money(pulse.refundsNotCompleted)}
          hint="Ledger refunds, not booked value"
        />
        <PulseKpi
          label="Unpaid outstanding"
          tip="FX-aware amount still owed on NOT_COLLECTED visits — matches Unpaid status + aging totals."
          value={money(pulse.unpaidOutstanding)}
          hint="Still unpaid after visit"
          tone="danger"
        />
      </div>

      <div className={cn(PULSE.card, 'p-4')}>
        <h3 className="mb-3 text-[15px] font-semibold">Revenue trend</h3>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={pulse.revenueTrend} barSize={36}>
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--admin-muted)' }} axisLine={false} tickLine={false} />
              <Tooltip
                formatter={(value: number | string) => [
                  money(typeof value === 'number' ? value : Number(value) || 0),
                  'Revenue',
                ]}
                contentStyle={{ borderRadius: 12, borderColor: 'var(--admin-border)', fontSize: 12 }}
              />
              <Bar dataKey="value" fill="var(--admin-blue)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div className={cn(PULSE.card, 'p-4')}>
          <h3 className="mb-3 text-[15px] font-semibold">
            Payment status{' '}
            <InfoTip text="Paid = collected/retained net (includes partial refunds). Unpaid = amount still owed. Refunded = full refund ledger. Paid value matches Total revenue and payment methods." />
          </h3>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--admin-border)]">
                {['Status', 'Visits', 'Value', '% of value'].map((label) => (
                  <th key={label} className={cn('py-2', pulseTableHead)}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pulse.paymentStatus.map((row) => (
                <tr key={row.status} className={pulseRow}>
                  <td className="py-2.5">{row.status}</td>
                  <td className="py-2.5">{row.visits}</td>
                  <td className="py-2.5">{money(row.value)}</td>
                  <td className="py-2.5">{((row.value / totalPaymentValue) * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={cn(PULSE.card, 'p-4')}>
          <h3 className="mb-3 text-[15px] font-semibold">Payment method breakdown</h3>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--admin-border)]">
                {['Method', 'Value', '% of paid revenue'].map((label) => (
                  <th key={label} className={cn('py-2', pulseTableHead)}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pulse.paymentMethods.map((row) => (
                <tr key={row.method} className={pulseRow}>
                  <td className="py-2.5">{row.method}</td>
                  <td className="py-2.5">{money(row.value)}</td>
                  <td className="py-2.5">{((row.value / totalMethodValue) * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <div className={cn(PULSE.card, 'p-4')}>
          <h3 className="mb-3 text-[15px] font-semibold">
            Unpaid aging{' '}
            <InfoTip text="Buckets of still-owed visit amounts by days since appointment. Sum of values equals Unpaid outstanding." />
          </h3>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-[var(--admin-border)]">
                {['Bucket', 'Count', 'Value'].map((label) => (
                  <th key={label} className={cn('py-2', pulseTableHead)}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pulse.unpaidAging.map((row) => (
                <tr key={row.bucket} className={pulseRow}>
                  <td className="py-2.5">{row.bucket}</td>
                  <td className="py-2.5">{row.count}</td>
                  <td className="py-2.5">{money(row.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className={cn(PULSE.card, 'p-4')}>
          <h3 className="mb-3 text-[15px] font-semibold">Cases per station</h3>
          <div className="space-y-3 text-[13px]">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">Customers</p>
              <div className="mt-1 flex flex-wrap gap-2">
                <PulseRiskBadge risk="healthy" /> <span>{customerRisk.healthy}</span>
                <PulseRiskBadge risk="watch" /> <span>{customerRisk.watch}</span>
                <PulseRiskBadge risk="at_risk" /> <span>{customerRisk.atRisk}</span>
                <PulseRiskBadge risk="critical" /> <span>{customerRisk.critical}</span>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">Professionals</p>
              <div className="mt-1 flex flex-wrap gap-2">
                <PulseRiskBadge risk="healthy" /> <span>{staffRisk.healthy}</span>
                <PulseRiskBadge risk="watch" /> <span>{staffRisk.watch}</span>
                <PulseRiskBadge risk="at_risk" /> <span>{staffRisk.atRisk}</span>
                <PulseRiskBadge risk="critical" /> <span>{staffRisk.critical}</span>
              </div>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">Services</p>
              <div className="mt-1 flex flex-wrap gap-2">
                <PulseRiskBadge risk="healthy" /> <span>{serviceRisk.healthy}</span>
                <PulseRiskBadge risk="watch" /> <span>{serviceRisk.watch}</span>
                <PulseRiskBadge risk="at_risk" /> <span>{serviceRisk.atRisk}</span>
                <PulseRiskBadge risk="critical" /> <span>{serviceRisk.critical}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
