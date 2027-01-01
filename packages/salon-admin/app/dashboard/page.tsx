'use client';

import { useEffect, useState, useCallback } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { api, asList, fetchAllPages, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { getPageSnapshot, pageSnapshotKey, setPageSnapshot } from '@/lib/page-snapshot-cache';
import { derivePaymentState } from '@/lib/payment-status';
import {
  buildRescheduleMaps,
  buildSharedPaymentMaps,
  buildTotalRevenueLedger,
  buildTxTotalsMap,
  getRevenueAmountForAppointment,
  getRefundAmountForAppointment,
  isRescheduleSource,
} from '@/lib/revenue-metrics';
import { format, startOfToday, startOfWeek, startOfMonth, startOfYear, endOfWeek, endOfMonth, endOfYear, subDays, startOfDay, endOfDay, addDays } from 'date-fns';
import { DashboardStatsCards } from '@/components/dashboard/DashboardStatsCards';
import { RevenueChart } from '@/components/dashboard/RevenueChart';
import { AppointmentsChart } from '@/components/dashboard/AppointmentsChart';
import { DashboardHero } from '@/components/dashboard/DashboardHero';
import { DashboardQuickActions } from '@/components/dashboard/DashboardQuickActions';
import { DashboardBottomPanels } from '@/components/dashboard/DashboardBottomPanels';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { useReportingFx } from '@/lib/currency-context';
import { applyReportingFx } from '@/lib/fx';
import { useSalonLiveSync } from '@/hooks/useSalonLiveSync';
import {
  buildDealCatalogFromContext,
  countCollapsedDealListRows,
  fetchDealContext,
  listCollapsedDealRepresentatives,
} from '@/lib/offer-display';
import { getUnifiedPackageStatus } from '@/components/appointments/DealParentBlock';
import { isLoginTransition, signalDashboardReady } from '@/lib/login-transition';
import { useSignalPageReady } from '@/hooks/useSignalPageReady';
import {
  DEFAULT_HISTORY_MONTHS,
  HISTORY_RANGE_OPTIONS,
  historyRangeLabel,
  historyStartDate,
  persistHistoryMonths,
  readStoredHistoryMonths,
  type HistoryRangeMonths,
} from '@/lib/history-range';
// KPI cards keep existing status breakdowns + click-through dropdowns.

type StatusSnapshot = {
  confirmed: number;
  completed: number;
  cancelled: number;
  missed: number;
};

type UpcomingSnapshot = {
  confirmed: number;
  cancelled: number;
  paid: number;
  unpaid: number;
};

interface Stats {
  todayBookings: number;
  monthBookings: number;
  upcomingBookings: number;
  totalRevenue: number;
  completedJobsCount: number;
  statusSnapshots: {
    today: StatusSnapshot;
    month: StatusSnapshot;
  };
  upcomingSnapshot: UpcomingSnapshot;
  cancellationLoss: number;
  cashCancellationLoss: number;
  upcomingAppointments: any[];
  topStaff: Array<{
    id: string;
    name: string;
    completed: number;
    rating: number;
  }>;
  revenueData: Array<{
    date: string;
    revenue: number;
  }>;
  appointmentsData: Array<{
    date: string;
    appointments: number;
  }>;
  statusData: Array<{
    status: string;
    count: number;
  }>;
}

type TimePeriod = 'today' | 'week' | 'month' | 'year' | 'custom';

export default function DashboardPage() {
  const { salonId, salonReady, viewingAll } = useSalon();
  const scopedSalonId = useScopedSalonId();
  const reportingFx = useReportingFx();
  const snapshotKey = pageSnapshotKey('home', scopedSalonId);
  const initialSnap = getPageSnapshot<{ stats: Stats }>(snapshotKey);

  const [stats, setStats] = useState<Stats>(
    () =>
      initialSnap?.stats || {
        todayBookings: 0,
        monthBookings: 0,
        upcomingBookings: 0,
        totalRevenue: 0,
        completedJobsCount: 0,
        statusSnapshots: {
          today: { confirmed: 0, completed: 0, cancelled: 0, missed: 0 },
          month: { confirmed: 0, completed: 0, cancelled: 0, missed: 0 },
        },
        upcomingSnapshot: { confirmed: 0, cancelled: 0, paid: 0, unpaid: 0 },
        cancellationLoss: 0,
        cashCancellationLoss: 0,
        upcomingAppointments: [],
        topStaff: [],
        revenueData: [],
        appointmentsData: [],
        statusData: [],
      }
  );
  const [loading, setLoading] = useState(() => !initialSnap?.stats);
  const [revenueLoading, setRevenueLoading] = useState(false);
  const [chartLoading, setChartLoading] = useState(() => !initialSnap?.stats);
  const [sharedPeriod, setSharedPeriod] = useState<TimePeriod>('week');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [historyMonths, setHistoryMonths] = useState<HistoryRangeMonths>(DEFAULT_HISTORY_MONTHS);

  useEffect(() => {
    setHistoryMonths(readStoredHistoryMonths());
  }, []);

  useEffect(() => {
    if (!salonReady) return;
    const snap = getPageSnapshot<{ stats: Stats }>(snapshotKey);
    if (snap?.stats) {
      setStats(snap.stats);
      setLoading(false);
      setChartLoading(false);
    }
    fetchDashboardStats();
  }, [salonReady, salonId, viewingAll, historyMonths]);

  useEffect(() => {
    if (!salonReady) return;
    fetchChartData();
  }, [sharedPeriod, customStartDate, customEndDate, salonReady, salonId, viewingAll]);

  // Ready after fast KPIs + charts — do not wait on revenue history window
  useSignalPageReady(salonReady && !loading && !chartLoading);

  // After login, keep the transition overlay until initial dashboard data is ready
  useEffect(() => {
    if (!isLoginTransition()) return;
    if (!salonReady || loading || chartLoading) return;
    signalDashboardReady();
  }, [salonReady, loading, chartLoading]);

  function handleHistoryMonthsChange(next: HistoryRangeMonths) {
    setHistoryMonths(next);
    persistHistoryMonths(next);
  }

  function getDateRangeForPeriod(period: TimePeriod): { start: string; end: string } {
    const now = new Date();
    switch (period) {
      case 'today':
        return {
          start: format(startOfDay(now), 'yyyy-MM-dd'),
          end: format(endOfDay(now), 'yyyy-MM-dd'),
        };
      case 'week':
        return {
          start: format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
          end: format(endOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
        };
      case 'month':
        return {
          start: format(startOfMonth(now), 'yyyy-MM-dd'),
          end: format(endOfMonth(now), 'yyyy-MM-dd'),
        };
      case 'year':
        return {
          start: format(startOfYear(now), 'yyyy-MM-dd'),
          end: format(endOfYear(now), 'yyyy-MM-dd'),
        };
      case 'custom':
        if (customStartDate && customEndDate) {
          return {
            start: customStartDate,
            end: customEndDate,
          };
        }
        // Fallback to week if custom dates not set
        return {
          start: format(startOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
          end: format(endOfWeek(now, { weekStartsOn: 1 }), 'yyyy-MM-dd'),
        };
      default:
        return {
          start: format(subDays(now, 30), 'yyyy-MM-dd'),
          end: format(now, 'yyyy-MM-dd'),
        };
    }
  }

  function generateDateArray(period: TimePeriod): string[] {
    const now = new Date();
    const dates: string[] = [];
    
    switch (period) {
      case 'today':
        dates.push(format(now, 'yyyy-MM-dd'));
        break;
      case 'week':
        for (let i = 6; i >= 0; i--) {
          dates.push(format(subDays(now, i), 'yyyy-MM-dd'));
        }
        break;
      case 'month':
        const monthStart = startOfMonth(now);
        const monthEnd = endOfMonth(now);
        const daysInMonth = monthEnd.getDate();
        for (let i = 0; i < daysInMonth; i++) {
          dates.push(format(new Date(monthStart.getFullYear(), monthStart.getMonth(), i + 1), 'yyyy-MM-dd'));
        }
        break;
      case 'year':
        const yearStart = startOfYear(now);
        for (let i = 0; i < 12; i++) {
          dates.push(format(new Date(yearStart.getFullYear(), i, 1), 'yyyy-MM'));
        }
        break;
      case 'custom':
        if (customStartDate && customEndDate) {
          const start = new Date(customStartDate);
          const end = new Date(customEndDate);
          const diffTime = Math.abs(end.getTime() - start.getTime());
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          
          // If range is more than 90 days, use monthly grouping
          if (diffDays > 90) {
            const current = new Date(start);
            while (current <= end) {
              dates.push(format(current, 'yyyy-MM'));
              current.setMonth(current.getMonth() + 1);
            }
          } else {
            // Otherwise, use daily grouping
            const current = new Date(start);
            while (current <= end) {
              dates.push(format(current, 'yyyy-MM-dd'));
              current.setDate(current.getDate() + 1);
            }
          }
        }
        break;
    }
    
    return dates;
  }

  const fetchChartData = useCallback(async () => {
    setChartLoading(true);
    try {
      const range = getDateRangeForPeriod(sharedPeriod);
      const overview = (await api.dashboardOverview(
        {
          today: format(startOfToday(), 'yyyy-MM-dd'),
          chartFrom: range.start,
          chartTo: range.end,
          chartBucket:
            sharedPeriod === 'year' ||
            (sharedPeriod === 'custom' &&
              !!customStartDate &&
              !!customEndDate &&
              Math.ceil(
                Math.abs(new Date(customEndDate).getTime() - new Date(customStartDate).getTime()) /
                  (1000 * 60 * 60 * 24),
              ) > 90)
              ? 'month'
              : 'day',
          revenueFrom: historyStartDate(historyMonths),
        },
        scopedSalonId,
      )) as {
        appointmentsByDate?: Record<string, { total: number; confirmed: number; completed: number; cancelled: number; missed: number }>;
        revenueByDate?: Record<string, number>;
      };
      const appointmentsDateArray = generateDateArray(sharedPeriod);
      const processedAppointmentsData = appointmentsDateArray.map((date) => ({
        date,
        appointments: overview.appointmentsByDate?.[date]?.total || 0,
      }));
      const processedRevenueData = generateDateArray(sharedPeriod).map((date) => ({
        date,
        revenue: overview.revenueByDate?.[date] || 0,
      }));
      setStats((prev) => ({
        ...prev,
        appointmentsData: processedAppointmentsData,
        revenueData: processedRevenueData,
      }));
      setChartLoading(false);
      return;
    } catch (error) {
      console.error('Error fetching chart data:', error);
    } finally {
      setChartLoading(false);
    }
  }, [sharedPeriod, customStartDate, customEndDate, scopedSalonId, reportingFx]);

  const fetchDashboardStats = useCallback(async () => {
    try {
      const today = format(startOfToday(), 'yyyy-MM-dd');
      const monthStartFast = format(startOfMonth(new Date()), 'yyyy-MM-dd');
      const monthEndFast = format(endOfMonth(new Date()), 'yyyy-MM-dd');
      const overview = (await api.dashboardOverview(
        {
          today,
          monthStart: monthStartFast,
          monthEnd: monthEndFast,
          revenueFrom: historyStartDate(historyMonths),
          chartFrom: monthStartFast,
          chartTo: monthEndFast,
        },
        scopedSalonId,
      )) as any;
      const performanceRows = await api.reportsProfessionals('2000-01-01', '2099-12-31', scopedSalonId);
      let performanceData = asList<any>(performanceRows);
      if (salonId) {
        const branchPros = asList<any>(await api.professionals(salonId, true));
        const branchProIds = new Set((branchPros || []).map((row: { id: string }) => row.id));
        performanceData = performanceData.filter((row: any) => branchProIds.has(row.professional_id));
      }
      const topProfessionals = performanceData
        .map((row: any) => ({
          id: row.professional_id,
          name: row.professional_name || 'Unknown Professional',
          completed: Number(row.completed_appointments || 0),
          rating: Number(row.avg_rating || 0),
        }))
        .sort((a: any, b: any) => b.completed - a.completed)
        .slice(0, 4);
      setStats((prev) => ({
        ...prev,
        todayBookings: Number(overview.todayBookings || 0),
        monthBookings: Number(overview.monthBookings || 0),
        upcomingBookings: Number(overview.upcomingBookings || 0),
        statusSnapshots: overview.statusSnapshots || prev.statusSnapshots,
        upcomingSnapshot: overview.upcomingSnapshot || prev.upcomingSnapshot,
        upcomingAppointments: overview.upcomingAppointments || [],
        topStaff: topProfessionals,
        totalRevenue: Number(overview.totalRevenue || 0),
        completedJobsCount: Number(overview.completedJobsCount || 0),
        cancellationLoss: Number(overview.cancellationLoss || 0),
        cashCancellationLoss: Number(overview.cashCancellationLoss || 0),
        statusData: overview.statusData || [],
      }));
      setLoading(false);
      setRevenueLoading(false);
      setPageSnapshot(snapshotKey, {
        stats: {
          todayBookings: Number(overview.todayBookings || 0),
          monthBookings: Number(overview.monthBookings || 0),
          upcomingBookings: Number(overview.upcomingBookings || 0),
          statusSnapshots: overview.statusSnapshots,
          upcomingSnapshot: overview.upcomingSnapshot,
          upcomingAppointments: overview.upcomingAppointments || [],
          topStaff: topProfessionals,
          totalRevenue: Number(overview.totalRevenue || 0),
          completedJobsCount: Number(overview.completedJobsCount || 0),
          cancellationLoss: Number(overview.cancellationLoss || 0),
          cashCancellationLoss: Number(overview.cashCancellationLoss || 0),
          statusData: overview.statusData || [],
          appointmentsData: [],
          revenueData: [],
        },
      });
      return;
    } catch (error) {
      console.error('Error fetching dashboard stats:', error);
      setLoading(false);
    } finally {
      setRevenueLoading(false);
    }
  }, [salonId, scopedSalonId, snapshotKey, reportingFx, historyMonths]);

  useSalonLiveSync({
    enabled: salonReady,
    debounceMs: 800,
    onEvents: () => {
      void fetchDashboardStats();
      void fetchChartData();
    },
  });

  return (
    <DashboardLayout>
      <div className="dashboard-home-shell mx-auto w-full max-w-[1680px]">
        <div className="dashboard-home-grid">
          <DashboardHero />

          <DashboardQuickActions />

          {/* KPI cards — same data, status breakdowns, and click-through behavior */}
          <section aria-label="Key metrics" className="dashboard-home-metrics min-h-0 space-y-2">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <label className="text-xs text-slate-500" htmlFor="dashboard-history-range">
                Revenue history
              </label>
              <select
                id="dashboard-history-range"
                className="h-8 rounded-md border border-[var(--admin-border)] bg-white px-2 text-xs text-slate-700 shadow-sm"
                value={historyMonths}
                onChange={(e) =>
                  handleHistoryMonthsChange(Number(e.target.value) as HistoryRangeMonths)
                }
                disabled={loading || revenueLoading}
              >
                {HISTORY_RANGE_OPTIONS.map((opt) => (
                  <option key={opt.months} value={opt.months}>
                    Last {opt.label}
                  </option>
                ))}
              </select>
              {revenueLoading && (
                <span className="text-[11px] text-slate-400">Updating…</span>
              )}
            </div>
            <DashboardStatsCards
              todayBookings={stats.todayBookings}
              monthBookings={stats.monthBookings}
              upcomingBookings={stats.upcomingBookings}
              totalRevenue={stats.totalRevenue}
              completedJobsCount={stats.completedJobsCount}
              loading={loading}
              snapshots={stats.statusSnapshots}
              upcomingSnapshot={stats.upcomingSnapshot}
              cancellationLoss={stats.cancellationLoss}
              cashCancellationLoss={stats.cashCancellationLoss}
              onStatsRefresh={fetchDashboardStats}
            />
            <p className="text-[11px] text-slate-400 text-right">
              Total revenue uses the last {historyRangeLabel(historyMonths)}
            </p>
          </section>

          <section
            aria-label="Trends"
            className="relative z-20 min-h-0 overflow-visible grid grid-cols-2 gap-2 sm:gap-3"
          >
            <div className="min-h-0 h-full">
              <AppointmentsChart
                data={stats.appointmentsData}
                loading={chartLoading}
                currentPeriod={sharedPeriod}
                onPeriodChange={setSharedPeriod}
                customStartDate={customStartDate}
                customEndDate={customEndDate}
                onCustomDateChange={(start, end) => {
                  setCustomStartDate(start);
                  setCustomEndDate(end);
                }}
              />
            </div>
            <div className="min-h-0 h-full">
              <RevenueChart
                data={stats.revenueData}
                loading={chartLoading}
                currentPeriod={sharedPeriod}
                onPeriodChange={setSharedPeriod}
                customStartDate={customStartDate}
                customEndDate={customEndDate}
                onCustomDateChange={(start, end) => {
                  setCustomStartDate(start);
                  setCustomEndDate(end);
                }}
              />
            </div>
          </section>

          <section aria-label="Activity overview" className="min-h-0 overflow-hidden">
            <DashboardBottomPanels
              appointments={stats.upcomingAppointments}
              professionals={stats.topStaff}
              loading={loading}
              totalRevenue={stats.totalRevenue}
              cancellationLoss={stats.cancellationLoss}
              cashCancellationLoss={stats.cashCancellationLoss}
              completedJobsCount={stats.completedJobsCount}
            />
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
}
