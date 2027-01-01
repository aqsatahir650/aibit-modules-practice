'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BedDouble,
  BookOpen,
  Boxes,
  Building2,
  CalendarDays,
  Car,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  DoorOpen,
  Download,
  Dumbbell,
  Globe,
  GraduationCap,
  KeyRound,
  ListOrdered,
  MapPin,
  RefreshCw,
  Stethoscope,
  Ticket,
  TrendingUp,
  Trophy,
  Truck,
  Users,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import common from '../../booking/styles/common.module.css';
import adminStyles from '../styles/admin.module.css';
import { formatDateTime, formatMoney, statusDisplay } from '../../booking/utils/formatters.js';
import { PageHeader } from '../../booking/components/ui/PageHeader.jsx';
import { BranchBadge } from '../../booking/components/ui/BranchBadge.jsx';
import { DashboardFilterBar } from './DashboardFilterBar.jsx';
import { DashboardActionCenter } from './DashboardActionCenter.jsx';
import { DashboardDrilldownDrawer } from './DashboardDrilldownDrawer.jsx';

const KPI_ICON_MAP = {
  AlertCircle,
  Award,
  BedDouble,
  BookOpen,
  Boxes,
  CalendarDays,
  Car,
  CheckCircle2,
  CreditCard,
  DoorOpen,
  Dumbbell,
  GraduationCap,
  KeyRound,
  ListOrdered,
  MapPin,
  Stethoscope,
  Ticket,
  TrendingUp,
  Trophy,
  Truck,
  Users,
  UtensilsCrossed,
  Wrench,
};

const ICON_TONE_CLASS = {
  blue: adminStyles.kpiIconBlue,
  purple: adminStyles.kpiIconPurple,
  green: adminStyles.kpiIconGreen,
  amber: adminStyles.kpiIconAmber,
};

function statusSegmentClass(status) {
  if (['confirmed', 'checked_in', 'in_progress', 'partially_completed'].includes(status)) return adminStyles.segmentConfirmed;
  if (status === 'completed') return adminStyles.segmentCompleted;
  if (['pending', 'pending_approval', 'awaiting_payment', 'pending_payment'].includes(status)) return adminStyles.segmentPending;
  if (['cancelled', 'rejected', 'no_show'].includes(status)) return adminStyles.segmentCancelled;
  return adminStyles.segmentNeutral;
}

function statusToneClass(tone) {
  if (tone === 'confirmed') return common.statusConfirmed;
  if (tone === 'pending') return common.statusPending;
  if (tone === 'cancelled') return common.statusCancelled;
  return common.statusNeutral;
}

function formatKpiValue(value, format, currency, hasMixedCurrencies) {
  if (format === 'money') {
    return hasMixedCurrencies ? 'Multi-currency' : formatMoney(Number(value || 0), currency || 'USD');
  }
  if (format === 'percent') {
    return `${Number(value || 0)}%`;
  }
  return Number(value ?? 0).toLocaleString();
}

export function AdminDashboard({
  dashboard = null,
  overview = null,
  terminology = {},
  reports = null,
  bookings = [],
  categories = [],
  services = [],
  staff = [],
  resources = [],
  branches = [],
  activeBranchId = null,
  isHqView = true,
  groupSessions = [],
  filters = {},
  onFiltersChange = null,
  onResetFilters = null,
  onNavigateTab,
  onViewAll = null,
  onRefresh = null,
  onExportCsv = null,
  refreshing = false,
  error = null,
  // Drill-down drawer state managed by AdminPanel so it survives refreshes & quick actions
  drilldownOpen = false,
  drilldownData = null,
  drilldownLoading = false,
  drilldownError = null,
  activeDrilldownKey = null,
  onOpenDrilldown = null,
  onCloseDrilldown = null,
  onLoadMoreDrilldown = null,
  onRetryDrilldown = null,
  // Quick actions delegated to parent confirmations/modals
  onQuickApprove = null,
  onQuickReject = null,
  onQuickCollectPayment = null,
  onQuickNotifyWaitlist = null,
  showStaffFilter = true,
  showResourceFilter = true,
}) {
  const [chartMode, setChartMode] = useState('branches');
  const [scheduleTab, setScheduleTab] = useState('today');
  const [perfTab, setPerfTab] = useState(showStaffFilter ? 'staff' : 'resources');

  const source = overview || reports || {};
  const summary = source.summary || {};
  const hasMixedCurrencies = Boolean(source.hasMixedCurrencies);
  const currencies = Array.isArray(source.currencies) ? source.currencies : [];
  const currency = summary.currency || (currencies.length === 1 ? currencies[0] : 'USD');
  const byBranch = Array.isArray(source.byBranch) ? source.byBranch : [];
  const byCurrency = Array.isArray(source.byCurrency) ? source.byCurrency : [];
  const trends = Array.isArray(source.trends) ? source.trends : [];
  const statusDistribution = Array.isArray(source.statusDistribution) ? source.statusDistribution : [];
  const servicePopularity = Array.isArray(source.servicePopularity) ? source.servicePopularity : [];
  const staffPerformance = Array.isArray(source.staffPerformance) ? source.staffPerformance : [];
  const resourceUtilization = Array.isArray(source.resourceUtilization) ? source.resourceUtilization : [];
  const todaySchedule = Array.isArray(source.todaySchedule) ? source.todaySchedule : [];
  const upcomingBookings = Array.isArray(source.upcomingBookings) ? source.upcomingBookings : [];
  const recentPayments = Array.isArray(source.recentPayments) ? source.recentPayments : [];
  const recentActivity = Array.isArray(source.recentActivity) ? source.recentActivity : [];
  const actionCenter = source.actionCenter || null;
  const industryWidgets = source.industryWidgets || null;

  const activeBranch = useMemo(
    () => (activeBranchId ? branches.find((b) => Number(b.id) === Number(activeBranchId)) : null),
    [activeBranchId, branches]
  );

  const title = isHqView
    ? dashboard?.hqTitle || dashboard?.title || 'Operations Overview'
    : `${activeBranch?.name || 'Branch'} Operations`;
  const subtitle = isHqView
    ? dashboard?.subtitle || 'Interactive bookings, collections, utilization, and action queue.'
    : `Scoped live operations and drill-downs for ${activeBranch?.name || 'the selected branch'}.`;

  const primaryKpis = useMemo(() => {
    if (industryWidgets?.primaryKpis?.length) return industryWidgets.primaryKpis;
    return [
      { key: 'totalBookings', label: `Total ${terminology.bookingPlural || 'Bookings'}`, icon: 'CalendarDays', tone: 'blue', drilldown: 'bookings' },
      { key: 'netCollectionsMinor', label: 'Collected Revenue', icon: 'TrendingUp', tone: 'purple', format: 'money', drilldown: 'payments' },
      { key: 'availableStaffCount', label: `Available ${terminology.staffPlural || 'Staff'}`, icon: 'Users', tone: 'green', drilldown: 'staff' },
      { key: 'outstandingDueMinor', label: 'Outstanding Balances', icon: 'AlertCircle', tone: 'amber', format: 'money', drilldown: 'dues' },
    ];
  }, [industryWidgets, terminology]);

  const secondaryKpis = useMemo(() => {
    if (industryWidgets?.secondaryKpis?.length) return industryWidgets.secondaryKpis;
    return [
      { key: 'todayBookings', label: "Today's Bookings", drilldown: 'today_bookings' },
      { key: 'confirmedBookings', label: 'Confirmed & Active', drilldown: 'confirmed' },
      { key: 'depositsCollectedMinor', label: 'Deposits Received', format: 'money', drilldown: 'deposits' },
      { key: 'refundedMinor', label: 'Refunds Issued', format: 'money', drilldown: 'refunds' },
    ];
  }, [industryWidgets]);

  const totalStatusCount = useMemo(
    () => statusDistribution.reduce((sum, item) => sum + Number(item.count || 0), 0),
    [statusDistribution]
  );

  const maxBranchVal = useMemo(() => {
    if (hasMixedCurrencies) return Math.max(1, ...byBranch.map((b) => Number(b.totalBookings || 0)));
    return Math.max(1, ...byBranch.map((b) => Number(b.collectedPaymentMinor || 0)));
  }, [byBranch, hasMixedCurrencies]);

  const maxTrendVal = useMemo(() => {
    if (chartMode === 'revenue' && !hasMixedCurrencies) {
      return Math.max(1, ...trends.map((t) => Number(t.collectedPaymentMinor || 0)));
    }
    return Math.max(1, ...trends.map((t) => Number(t.bookings || 0)));
  }, [trends, chartMode, hasMixedCurrencies]);

  const maxServiceCount = useMemo(
    () => Math.max(1, ...servicePopularity.map((s) => Number(s.booking_count || 0))),
    [servicePopularity]
  );

  const maxPerfVal = useMemo(() => {
    if (perfTab === 'resources') {
      return Math.max(1, ...resourceUtilization.map((r) => Number(r.usage_count || 0)));
    }
    return Math.max(1, ...staffPerformance.map((s) => Number(s.appointment_count || 0)));
  }, [perfTab, staffPerformance, resourceUtilization]);

  const chartColumns = useMemo(() => {
    if (chartMode === 'branches') {
      return byBranch.slice(0, 8).map((br) => {
        const val = hasMixedCurrencies ? Number(br.totalBookings || 0) : Number(br.collectedPaymentMinor || 0);
        const pct = Math.max(0, Math.min(100, Math.round((val / maxBranchVal) * 100)));
        return {
          key: `br_${br.branchId}_${br.currency}`,
          label: br.branchName,
          pct,
          tooltip: `${br.branchName}: ${br.totalBookings} bookings · ${formatMoney(br.collectedPaymentMinor, br.currency)} collected`,
          onClick: () =>
            onOpenDrilldown?.('branch_transactions', {
              key: `br_${br.branchId}`,
              branchId: br.branchId,
            }),
          isActive: activeDrilldownKey === `br_${br.branchId}`,
        };
      });
    }
    return trends.slice(-8).map((tr) => {
      const val = chartMode === 'revenue' && !hasMixedCurrencies ? Number(tr.collectedPaymentMinor || 0) : Number(tr.bookings || 0);
      const pct = Math.max(0, Math.min(100, Math.round((val / maxTrendVal) * 100)));
      return {
        key: `tr_${tr.date}_${tr.currency}`,
        label: String(tr.date || '').slice(5) || tr.date,
        pct,
        tooltip: `${tr.date}: ${tr.bookings} booking(s) · ${formatMoney(tr.collectedPaymentMinor, tr.currency)} collected`,
        onClick: () =>
          onOpenDrilldown?.(chartMode === 'revenue' ? 'payments' : 'bookings', {
            key: `date_${tr.date}`,
            date: tr.date,
          }),
        isActive: activeDrilldownKey === `date_${tr.date}`,
      };
    });
  }, [chartMode, byBranch, trends, hasMixedCurrencies, maxBranchVal, maxTrendVal, onOpenDrilldown, activeDrilldownKey]);

  const fulfillmentRatePct = Number(summary.fulfillmentRatePct ?? (
    summary.totalBookings > 0
      ? Math.round((((summary.confirmedBookings || 0) + (summary.completedBookings || 0)) / summary.totalBookings) * 100)
      : 0
  ));

  const visibleSchedule = scheduleTab === 'today' ? todaySchedule : upcomingBookings;

  const badgeForKpi = (key) => {
    if (key === 'totalBookings') return `${summary.todayBookings ?? 0} today`;
    if (key === 'netCollectionsMinor' || key === 'recognizedRevenueMinor') {
      const gross = Number(summary.recognizedRevenueMinor || 0);
      const net = Number(summary.netCollectionsMinor || 0);
      if (hasMixedCurrencies) return 'Multi-currency';
      return gross > 0 ? `${Math.round((net / gross) * 100)}% collected` : 'No gross yet';
    }
    if (key === 'availableStaffCount') return `${summary.activeStaffCount ?? staff.length} total`;
    if (key === 'outstandingDueMinor') return `${summary.unpaidCount ?? 0} unpaid`;
    if (key === 'occupancyRatePct' || key === 'resourceUtilizationPct') return `${summary.bookedResourcesToday ?? 0}/${summary.activeResourceCount ?? 0} active`;
    if (key === 'classCapacityPct') return `${groupSessions.length} classes`;
    if (key === 'pendingApprovals') return (summary.pendingApprovals || 0) > 0 ? 'Needs review' : 'Clear';
    if (key === 'overdueReturns') return (summary.overdueReturns || 0) > 0 ? 'Attention' : 'On time';
    if (key === 'unassignedCount') return (summary.unassignedCount || 0) > 0 ? 'Assign now' : 'Assigned';
    return 'Click details';
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
      <PageHeader
        eyebrow={industryWidgets?.eyebrow || (isHqView ? 'Headquarters overview' : activeBranch?.name || 'Branch overview')}
        headingTag="h1"
        title={title}
        description={subtitle}
        badge={
          isHqView ? (
            <span className={`${common.branchChip} ${common.branchChipGlobal}`}>
              <Globe size={12} aria-hidden="true" /> HQ Consolidated
            </span>
          ) : (
            <span className={common.branchChip}>
              <Building2 size={12} aria-hidden="true" /> {activeBranch?.name || 'Scoped Branch'}
            </span>
          )
        }
        actions={
          <>
            {onExportCsv && (
              <button type="button" className={common.btnSecondary} onClick={onExportCsv}>
                <Download size={14} aria-hidden="true" />
                Export
              </button>
            )}
            {onRefresh && (
              <button type="button" className={common.btnPrimary} onClick={onRefresh} disabled={refreshing}>
                <RefreshCw size={14} aria-hidden="true" />
                {refreshing ? 'Refreshing…' : 'Refresh'}
              </button>
            )}
          </>
        }
      />

      {/* Unified Dashboard Filter Bar */}
      {onFiltersChange && (
        <DashboardFilterBar
          filters={filters}
          onChange={onFiltersChange}
          onReset={onResetFilters}
          categories={categories}
          services={services}
          staff={staff}
          resources={resources}
          showStaffFilter={showStaffFilter}
          showResourceFilter={showResourceFilter}
          terminology={terminology}
        />
      )}

      {error && (
        <div
          className={common.card}
          style={{
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            borderLeftWidth: 3,
            borderLeftStyle: 'solid',
            borderLeftColor: 'var(--ub-danger)',
          }}
        >
          <span style={{ fontSize: '0.84rem', color: 'var(--ub-danger)', fontWeight: 600 }}>
            Dashboard metrics could not be refreshed: {error}
          </span>
          {onRefresh && (
            <button type="button" className={common.btnSecondary} onClick={onRefresh}>
              Retry
            </button>
          )}
        </div>
      )}

      {hasMixedCurrencies && (
        <div
          className={common.card}
          style={{
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            borderLeftWidth: 3,
            borderLeftStyle: 'solid',
            borderLeftColor: 'var(--ub-warning)',
          }}
        >
          <AlertTriangle size={18} color="var(--ub-warning)" style={{ flexShrink: 0, marginTop: 2 }} />
          <div style={{ fontSize: '0.84rem', minWidth: 0 }}>
            <strong>Multiple currencies detected ({currencies.join(', ')}):</strong> Monetary totals are separated per currency below so incompatible currencies are never summed together.
          </div>
        </div>
      )}

      {/* Primary Interactive 4-up KPI Row */}
      <div className={adminStyles.kpiGrid} style={{ marginBottom: 0 }}>
        {primaryKpis.map((kpi) => {
          const IconComp = KPI_ICON_MAP[kpi.icon] || CalendarDays;
          const iconTone = ICON_TONE_CLASS[kpi.tone] || adminStyles.kpiIconBlue;
          const isSelected = activeDrilldownKey === `kpi_${kpi.key}`;
          const rawVal = summary[kpi.key] ?? 0;
          const warnBadge = (kpi.key === 'outstandingDueMinor' && Number(rawVal) > 0) ||
            (kpi.key === 'pendingApprovals' && Number(rawVal) > 0) ||
            (kpi.key === 'overdueReturns' && Number(rawVal) > 0) ||
            (kpi.key === 'unassignedCount' && Number(rawVal) > 0);

          return (
            <button
              key={kpi.key}
              type="button"
              className={`${adminStyles.kpiCard} ${adminStyles.kpiCardInteractive}${isSelected ? ` ${adminStyles.kpiCardSelected}` : ''}`}
              aria-pressed={isSelected}
              onClick={() => onOpenDrilldown?.(kpi.drilldown, { key: `kpi_${kpi.key}` })}
            >
              <div className={adminStyles.kpiTopRow}>
                <span className={`${adminStyles.kpiIconBox} ${iconTone}`} aria-hidden="true">
                  <IconComp size={18} />
                </span>
                <span className={`${adminStyles.kpiBadge} ${warnBadge ? adminStyles.kpiBadgeWarn : adminStyles.kpiBadgeMuted}`}>
                  {badgeForKpi(kpi.key)}
                </span>
              </div>
              <div>
                <div className={adminStyles.kpiValue}>
                  {formatKpiValue(rawVal, kpi.format, currency, hasMixedCurrencies)}
                </div>
                <div className={adminStyles.kpiLabel}>{kpi.label}</div>
                <div className={adminStyles.kpiHint}>
                  Inspect records <ChevronRight size={12} aria-hidden="true" />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Secondary Clickable Operational KPI Strip */}
      <div className={adminStyles.kpiGrid} style={{ marginBottom: 0 }}>
        {secondaryKpis.map((kpi) => {
          const isSelected = activeDrilldownKey === `kpi_${kpi.key}`;
          return (
            <button
              key={kpi.key}
              type="button"
              className={`${adminStyles.kpiCard} ${adminStyles.kpiCardInteractive}${isSelected ? ` ${adminStyles.kpiCardSelected}` : ''}`}
              style={{ padding: '14px 18px', gap: 4 }}
              aria-pressed={isSelected}
              onClick={() => onOpenDrilldown?.(kpi.drilldown, { key: `kpi_${kpi.key}` })}
            >
              <div className={adminStyles.kpiLabel}>{kpi.label}</div>
              <div className={adminStyles.kpiValue} style={{ fontSize: '1.25rem' }}>
                {formatKpiValue(summary[kpi.key] ?? 0, kpi.format, currency, hasMixedCurrencies)}
              </div>
              <div className={adminStyles.kpiHint}>View details</div>
            </button>
          );
        })}
      </div>

      {/* Centralized Action Center */}
      <DashboardActionCenter
        actionCenter={actionCenter}
        onOpenDrilldown={(type) => onOpenDrilldown?.(type, { key: `action_${type}` })}
        onQuickApprove={onQuickApprove}
        onQuickReject={onQuickReject}
        onQuickCollectPayment={onQuickCollectPayment}
        onQuickNotifyWaitlist={onQuickNotifyWaitlist}
        onNavigateTab={onNavigateTab}
      />

      {/* Per-currency ledger breakdown when mixed currencies are present */}
      {hasMixedCurrencies && byCurrency.length > 0 && (
        <div className={adminStyles.tableCard}>
          <div className={adminStyles.tableCardHeader}>
            <div>
              <h2 className={adminStyles.panelTitle}>Totals by Currency</h2>
              <p className={adminStyles.panelSubtitle}>Unconverted native currency ledger summaries.</p>
            </div>
          </div>
          <div className={adminStyles.tableCardInner}>
            <div className={common.tableWrap}>
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Currency</th>
                    <th className={common.numCol}>Bookings</th>
                    <th className={common.numCol}>Gross Value</th>
                    <th className={common.numCol}>Collected</th>
                    <th className={common.numCol}>Refunded</th>
                    <th className={common.numCol}>Net</th>
                    <th className={common.numCol}>Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {byCurrency.map((row) => (
                    <tr key={row.currency}>
                      <td className={common.mono} style={{ fontWeight: 700 }}>{row.currency}</td>
                      <td className={common.numCol}>{row.totalBookings}</td>
                      <td className={common.numCol}>{formatMoney(row.recognizedRevenueMinor, row.currency)}</td>
                      <td className={common.numCol}>{formatMoney(row.collectedPaymentMinor, row.currency)}</td>
                      <td className={common.numCol}>{formatMoney(row.refundedMinor, row.currency)}</td>
                      <td className={common.numCol} style={{ fontWeight: 600 }}>{formatMoney(row.netCollectionsMinor, row.currency)}</td>
                      <td className={common.numCol}>{formatMoney(row.outstandingDueMinor, row.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Split Analytics Row 1: Clickable Column Chart + Operations Pulse & Status Distribution */}
      <div className={adminStyles.analyticsGrid} style={{ marginBottom: 0 }}>
        <div className={adminStyles.panelCard}>
          <div className={adminStyles.panelHeaderRow}>
            <div>
              <h2 className={adminStyles.panelTitle}>
                {chartMode === 'branches'
                  ? 'Revenue by branch'
                  : chartMode === 'revenue'
                    ? 'Daily revenue trend'
                    : 'Daily booking trend'}
              </h2>
              <p className={adminStyles.panelSubtitle}>
                Click any column to inspect matching transactions or bookings.
              </p>
            </div>
            <div className={adminStyles.tabStrip} role="tablist" aria-label="Chart series">
              {[
                { id: 'branches', label: 'Branches' },
                { id: 'revenue', label: 'Revenue' },
                { id: 'bookings', label: 'Volume' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={chartMode === m.id}
                  className={`${adminStyles.filterPresetBtn}${chartMode === m.id ? ` ${adminStyles.filterPresetBtnActive}` : ''}`}
                  onClick={() => setChartMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {chartColumns.length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--ub-text-muted)', padding: '24px 0' }}>
              No data recorded for the selected filters yet.
            </div>
          ) : (
            <div className={adminStyles.colChart} role="list" aria-label="Interactive performance chart">
              {chartColumns.map((col) => (
                <button
                  key={col.key}
                  type="button"
                  role="listitem"
                  className={`${adminStyles.colItemBtn}${col.isActive ? ` ${adminStyles.colItemActive}` : ''}`}
                  title={col.tooltip}
                  onClick={col.onClick}
                >
                  <div className={adminStyles.colTrack}>
                    <div className={adminStyles.colFill} style={{ height: `${Math.max(col.pct, 6)}%` }} />
                  </div>
                  <div className={adminStyles.colLabel}>{col.label}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={adminStyles.panelCard}>
          <div className={adminStyles.panelHeaderRow} style={{ marginBottom: 8 }}>
            <div>
              <h2 className={adminStyles.panelTitle}>Operations pulse</h2>
              <p className={adminStyles.panelSubtitle}>Click a status below to filter records</p>
            </div>
          </div>
          <div className={adminStyles.pulseBody} style={{ padding: '8px 0' }}>
            <div className={adminStyles.pulseScore}>{fulfillmentRatePct}%</div>
            <div className={adminStyles.pulseLabel}>active &amp; completed rate</div>
          </div>

          {/* Clickable Segmented Status Distribution */}
          {statusDistribution.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div className={adminStyles.segmentedBar} role="group" aria-label="Booking status distribution">
                {statusDistribution.map((s) => {
                  const pct = totalStatusCount > 0 ? Math.max(4, Math.round((s.count / totalStatusCount) * 100)) : 0;
                  return (
                    <button
                      key={s.status}
                      type="button"
                      className={`${adminStyles.segmentSlice} ${statusSegmentClass(s.status)}`}
                      style={{ width: `${pct}%` }}
                      title={`${statusDisplay(s.status).label}: ${s.count}`}
                      aria-label={`${statusDisplay(s.status).label}: ${s.count} bookings`}
                      onClick={() => onOpenDrilldown?.('bookings', { key: `st_${s.status}`, status: s.status })}
                    />
                  );
                })}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 10 }}>
                {statusDistribution.slice(0, 5).map((s) => (
                  <button
                    key={s.status}
                    type="button"
                    className={adminStyles.interactiveListRow}
                    style={{ padding: '6px 8px' }}
                    onClick={() => onOpenDrilldown?.('bookings', { key: `st_${s.status}`, status: s.status })}
                  >
                    <span className={`${common.statusText} ${statusToneClass(statusDisplay(s.status).tone)}`}>
                      {statusDisplay(s.status).label}
                    </span>
                    <span className={common.tabular} style={{ fontWeight: 700, fontSize: '0.82rem' }}>{s.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Split Analytics Row 2: Popular Services + Professional / Resource Performance */}
      <div className={adminStyles.analyticsGrid} style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', marginBottom: 0 }}>
        <div className={adminStyles.panelCard}>
          <div className={adminStyles.panelHeaderRow}>
            <div>
              <h2 className={adminStyles.panelTitle}>Popular {terminology.servicePlural || 'services'}</h2>
              <p className={adminStyles.panelSubtitle}>Click a service to inspect its bookings.</p>
            </div>
            {onNavigateTab && (
              <button type="button" className={adminStyles.panelLinkBtn} onClick={() => onNavigateTab('catalog')}>
                Catalog
              </button>
            )}
          </div>
          {servicePopularity.length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>No service bookings recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {servicePopularity.slice(0, 6).map((svc) => {
                const pct = Math.round(((svc.booking_count || 0) / maxServiceCount) * 100);
                return (
                  <button
                    key={svc.service_id}
                    type="button"
                    className={adminStyles.interactiveListRow}
                    onClick={() => onOpenDrilldown?.('bookings', { key: `svc_${svc.service_id}`, serviceId: svc.service_id })}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {svc.service_name}
                        </span>
                        <span className={common.tabular} style={{ fontSize: '0.78rem', color: 'var(--ub-text-muted)', flexShrink: 0 }}>
                          {svc.booking_count} booking{svc.booking_count === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className={adminStyles.barTrack}>
                        <div className={adminStyles.barFill} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className={adminStyles.panelCard}>
          <div className={adminStyles.panelHeaderRow}>
            <div>
              <h2 className={adminStyles.panelTitle}>
                {perfTab === 'staff' ? `${terminology.staffSingular || 'Professional'} performance` : 'Resource utilization'}
              </h2>
              <p className={adminStyles.panelSubtitle}>Click a row to inspect assigned appointments.</p>
            </div>
            {showStaffFilter && showResourceFilter && (
              <div className={adminStyles.tabStrip} role="tablist" aria-label="Utilization view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={perfTab === 'staff'}
                  className={`${adminStyles.filterPresetBtn}${perfTab === 'staff' ? ` ${adminStyles.filterPresetBtnActive}` : ''}`}
                  onClick={() => setPerfTab('staff')}
                >
                  Staff
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={perfTab === 'resources'}
                  className={`${adminStyles.filterPresetBtn}${perfTab === 'resources' ? ` ${adminStyles.filterPresetBtnActive}` : ''}`}
                  onClick={() => setPerfTab('resources')}
                >
                  Resources
                </button>
              </div>
            )}
          </div>

          {perfTab === 'staff' ? (
            staffPerformance.length === 0 ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>No active professionals found.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {staffPerformance.slice(0, 6).map((st) => {
                  const pct = Math.round(((st.appointment_count || 0) / maxPerfVal) * 100);
                  return (
                    <button
                      key={st.staff_id}
                      type="button"
                      className={adminStyles.interactiveListRow}
                      onClick={() => onOpenDrilldown?.('bookings', { key: `staff_${st.staff_id}`, staffId: st.staff_id })}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                          <span style={{ fontWeight: 600, fontSize: '0.82rem' }}>{st.staff_name}</span>
                          <span className={common.tabular} style={{ fontSize: '0.76rem', color: 'var(--ub-text-muted)' }}>
                            {st.appointment_count} appts · {st.booked_minutes}m
                          </span>
                        </div>
                        <div className={adminStyles.barTrack}>
                          <div className={adminStyles.barFill} style={{ width: `${Math.max(pct, st.appointment_count > 0 ? 8 : 0)}%` }} />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : resourceUtilization.length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>No active resources found.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {resourceUtilization.slice(0, 6).map((res) => {
                const pct = Math.round(((res.usage_count || 0) / maxPerfVal) * 100);
                return (
                  <button
                    key={res.resource_id}
                    type="button"
                    className={adminStyles.interactiveListRow}
                    onClick={() => onOpenDrilldown?.('bookings', { key: `res_${res.resource_id}`, resourceId: res.resource_id })}
                  >
                    <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontWeight: 600, fontSize: '0.82rem' }}>{res.resource_name}</span>
                        <span className={common.tabular} style={{ fontSize: '0.76rem', color: 'var(--ub-text-muted)' }}>
                          {res.usage_count} uses · {res.booked_minutes}m
                        </span>
                      </div>
                      <div className={adminStyles.barTrack}>
                        <div className={adminStyles.barFill} style={{ width: `${Math.max(pct, res.usage_count > 0 ? 8 : 0)}%` }} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* HQ Branch Performance Comparison Table Card */}
      {byBranch.length > 0 && (
        <div className={adminStyles.tableCard}>
          <div className={adminStyles.tableCardHeader}>
            <div>
              <h2 className={adminStyles.panelTitle}>
                {isHqView ? 'Active branch performance' : 'Branch collection summary'}
              </h2>
              <p className={adminStyles.panelSubtitle}>
                Click any branch row to inspect its collected transactions.
              </p>
            </div>
            {onNavigateTab && (
              <button type="button" className={adminStyles.panelLinkBtn} onClick={() => onNavigateTab('branches')}>
                Manage locations
              </button>
            )}
          </div>
          <div className={adminStyles.tableCardInner}>
            <div className={common.tableWrap}>
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Location</th>
                    <th className={common.numCol}>Bookings</th>
                    <th className={common.numCol}>Staff</th>
                    <th className={common.numCol}>Resources</th>
                    <th className={common.numCol}>Collected</th>
                    <th>Collection Rate</th>
                    <th className={common.numCol}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {byBranch.map((br) => {
                    const gross = Number(br.recognizedRevenueMinor || 0);
                    const collected = Number(br.collectedPaymentMinor || 0);
                    const ratioPct = gross > 0 ? Math.min(100, Math.round((collected / gross) * 100)) : collected > 0 ? 100 : 0;
                    const barTone =
                      ratioPct >= 75
                        ? adminStyles.inlineProgressSuccess
                        : ratioPct >= 40
                          ? adminStyles.inlineProgressWarn
                          : '';
                    return (
                      <tr
                        key={`${br.branchId}_${br.currency}`}
                        className={adminStyles.clickableTr}
                        onClick={() => onOpenDrilldown?.('branch_transactions', { key: `br_${br.branchId}`, branchId: br.branchId })}
                      >
                        <td>
                          <div style={{ fontWeight: 600 }}>{br.branchName}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--ub-text-subtle)' }}>
                            Gross {formatMoney(gross, br.currency)} · Due {formatMoney(br.outstandingDueMinor, br.currency)}
                          </div>
                        </td>
                        <td className={`${common.numCol} ${common.tabular}`}>{br.totalBookings}</td>
                        <td className={`${common.numCol} ${common.tabular}`}>{br.activeStaffCount ?? '—'}</td>
                        <td className={`${common.numCol} ${common.tabular}`}>{br.activeResourceCount ?? '—'}</td>
                        <td className={`${common.numCol} ${common.mono}`} style={{ fontWeight: 600 }}>
                          {formatMoney(collected, br.currency)}
                        </td>
                        <td>
                          <div className={adminStyles.inlineProgress}>
                            <div className={adminStyles.inlineProgressTrack}>
                              <div className={`${adminStyles.inlineProgressFill} ${barTone}`} style={{ width: `${ratioPct}%` }} />
                            </div>
                            <span className={common.tabular} style={{ fontSize: '0.78rem', fontWeight: 600, minWidth: 34 }}>
                              {ratioPct}%
                            </span>
                          </div>
                        </td>
                        <td className={common.numCol} onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className={common.btnSecondary}
                            style={{ minHeight: 30, padding: '4px 11px', fontSize: '0.76rem' }}
                            onClick={() => onOpenDrilldown?.('branch_transactions', { key: `br_${br.branchId}`, branchId: br.branchId })}
                          >
                            Transactions
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Schedule & Recent Payments / Activity Row */}
      <div className={adminStyles.analyticsGrid} style={{ marginBottom: 0 }}>
        <div className={adminStyles.tableCard}>
          <div className={adminStyles.tableCardHeader}>
            <div>
              <h2 className={adminStyles.panelTitle}>
                {scheduleTab === 'today' ? "Today's schedule" : 'Upcoming bookings'}
              </h2>
              <p className={adminStyles.panelSubtitle}>Limited live preview — open desk for full management.</p>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div className={adminStyles.tabStrip} role="tablist" aria-label="Schedule preview">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scheduleTab === 'today'}
                  className={`${adminStyles.filterPresetBtn}${scheduleTab === 'today' ? ` ${adminStyles.filterPresetBtnActive}` : ''}`}
                  onClick={() => setScheduleTab('today')}
                >
                  Today ({todaySchedule.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scheduleTab === 'upcoming'}
                  className={`${adminStyles.filterPresetBtn}${scheduleTab === 'upcoming' ? ` ${adminStyles.filterPresetBtnActive}` : ''}`}
                  onClick={() => setScheduleTab('upcoming')}
                >
                  Upcoming ({upcomingBookings.length})
                </button>
              </div>
              {onViewAll && (
                <button
                  type="button"
                  className={adminStyles.panelLinkBtn}
                  onClick={() => onViewAll({ tab: 'bookings', filters: {} })}
                >
                  View all
                </button>
              )}
            </div>
          </div>
          <div className={adminStyles.tableCardInner}>
            <div className={common.tableWrap}>
              <table className={common.table}>
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Customer</th>
                    <th>Branch</th>
                    <th>Time</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleSchedule.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 22, color: 'var(--ub-text-subtle)' }}>
                        No {scheduleTab === 'today' ? "bookings scheduled for today" : "upcoming bookings"} in this scope.
                      </td>
                    </tr>
                  ) : (
                    visibleSchedule.map((b) => {
                      const st = statusDisplay(b.status);
                      return (
                        <tr
                          key={b.id}
                          className={adminStyles.clickableTr}
                          onClick={() => onOpenDrilldown?.(scheduleTab === 'today' ? 'today_bookings' : 'bookings', { key: `sched_${b.id}` })}
                        >
                          <td className={common.mono} style={{ fontWeight: 600 }}>{b.reference_code}</td>
                          <td>{b.customer_first_name} {b.customer_last_name}</td>
                          <td><BranchBadge branchId={b.branch_id} branches={branches} /></td>
                          <td style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>{formatDateTime(b.start_at, b.timezone)}</td>
                          <td><span className={`${common.statusText} ${statusToneClass(st.tone)}`}>{st.label}</span></td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className={adminStyles.panelCard}>
          <div className={adminStyles.panelHeaderRow}>
            <div>
              <h2 className={adminStyles.panelTitle}>Recent payments &amp; activity</h2>
              <p className={adminStyles.panelSubtitle}>Verified ledger entries and latest operational events.</p>
            </div>
            <button type="button" className={adminStyles.panelLinkBtn} onClick={() => onOpenDrilldown?.('payments', { key: 'kpi_netCollectionsMinor' })}>
              Payments
            </button>
          </div>
          {recentPayments.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
              {recentPayments.slice(0, 3).map((p) => (
                <div key={p.id} className={adminStyles.actionBucketItem}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600 }}>{formatMoney(p.amount_minor, p.currency || 'USD')} · {p.method || 'manual'}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>Booking #{p.booking_id}</div>
                  </div>
                  <span style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)', whiteSpace: 'nowrap' }}>
                    {formatDateTime(p.paid_at || p.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
          {recentActivity.length === 0 ? (
            <div style={{ fontSize: '0.84rem', color: 'var(--ub-text-muted)' }}>No recent activity recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {recentActivity.slice(0, 5).map((ev) => (
                <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--ub-border)' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ev.title}</div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--ub-text-subtle)' }}>{ev.subtitle}{ev.branchName ? ` · ${ev.branchName}` : ''}</div>
                  </div>
                  <span style={{ fontSize: '0.7rem', color: 'var(--ub-text-subtle)', whiteSpace: 'nowrap' }}>
                    {ev.timestamp ? formatDateTime(ev.timestamp) : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right-Side Drill-Down Drawer */}
      <DashboardDrilldownDrawer
        open={drilldownOpen}
        onClose={onCloseDrilldown}
        data={drilldownData}
        loading={drilldownLoading}
        error={drilldownError}
        branches={branches}
        onLoadMore={onLoadMoreDrilldown}
        onRetry={onRetryDrilldown}
        onViewAll={onViewAll}
        onQuickApprove={onQuickApprove}
        onQuickReject={onQuickReject}
        onQuickCollectPayment={onQuickCollectPayment}
        onQuickNotifyWaitlist={onQuickNotifyWaitlist}
      />
    </div>
  );
}
