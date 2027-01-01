'use client';

import { useState, useCallback, memo, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCurrency } from '@/lib/currency-context';
import { AppointmentDetailsDropdown } from './AppointmentDetailsDropdown';
import { RevenueDetailsDropdown } from './RevenueDetailsDropdown';
import { SparkChart } from './SparkChart';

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

interface DashboardStatsCardsProps {
  todayBookings: number;
  monthBookings: number;
  upcomingBookings?: number;
  totalRevenue: number;
  completedJobsCount: number;
  loading?: boolean;
  snapshots?: {
    today: StatusSnapshot;
    month: StatusSnapshot;
  };
  upcomingSnapshot?: UpcomingSnapshot;
  cancellationLoss?: number;
  cashCancellationLoss?: number;
  onStatsRefresh?: () => void;
}

const snapshotFields: Array<{
  key: keyof StatusSnapshot;
  label: string;
  accent: string;
  status: 'confirmed' | 'completed' | 'cancelled' | 'missed';
  selectedClasses: string;
}> = [
  { 
    key: 'confirmed', 
    label: 'Confirmed', 
    accent: 'text-[var(--admin-blue)]', 
    status: 'confirmed',
    selectedClasses: 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)] shadow-sm ring-1 ring-[var(--admin-border)]'
  },
  { 
    key: 'completed', 
    label: 'Completed', 
    accent: 'text-emerald-600', 
    status: 'completed',
    selectedClasses: 'border-emerald-600 bg-emerald-50 shadow-sm ring-1 ring-emerald-200'
  },
  { 
    key: 'cancelled', 
    label: 'Cancelled', 
    accent: 'text-rose-600', 
    status: 'cancelled',
    selectedClasses: 'border-rose-600 bg-rose-50 shadow-sm ring-1 ring-rose-200'
  },
  { 
    key: 'missed', 
    label: 'Missed', 
    accent: 'text-slate-600', 
    status: 'missed',
    selectedClasses: 'border-slate-600 bg-slate-50 shadow-sm ring-1 ring-slate-200'
  },
];

const upcomingFields: Array<{
  key: keyof UpcomingSnapshot;
  label: string;
  accent: string;
}> = [
  { 
    key: 'confirmed', 
    label: 'Confirmed', 
    accent: 'text-[var(--admin-blue)]'
  },
  { 
    key: 'paid', 
    label: 'Paid', 
    accent: 'text-emerald-600'
  },
  { 
    key: 'cancelled', 
    label: 'Cancelled', 
    accent: 'text-rose-600'
  },
  { 
    key: 'unpaid', 
    label: 'Unpaid', 
    accent: 'text-amber-600'
  },
];

const SnapshotGrid = memo(function SnapshotGrid({
  snapshot,
  loading,
  period,
  onStatusClick,
  selectedStatus,
}: {
  snapshot?: StatusSnapshot;
  loading: boolean;
  period: 'today' | 'month';
  onStatusClick: (status: 'confirmed' | 'completed' | 'cancelled' | 'missed') => void;
  selectedStatus?: 'confirmed' | 'completed' | 'cancelled' | 'missed';
}) {
  if (!snapshot) return null;

  return (
    <div className="mt-1.5 grid grid-cols-2 gap-1 sm:gap-1.5 text-[8px] sm:text-[10px] text-slate-600">
      {snapshotFields.map((field) => {
        const isSelected = selectedStatus === field.status;
        return (
          <button
            key={field.key}
            onClick={(e) => {
              e.stopPropagation();
              onStatusClick(field.status);
            }}
            className={`rounded-md border px-1.5 py-1 flex items-center justify-between transition-all cursor-pointer ${
              isSelected
                ? `${field.selectedClasses}`
                : 'border-slate-200 bg-white/60 hover:bg-white/80 hover:border-slate-300'
            }`}
          >
            <span className={isSelected ? 'font-semibold' : 'font-medium'}>{field.label}</span>
            <span className={`font-semibold ${field.accent}`}>
              {loading ? '...' : snapshot[field.key].toLocaleString()}
            </span>
          </button>
        );
      })}
    </div>
  );
});

const UpcomingGrid = memo(function UpcomingGrid({
  snapshot,
  loading,
  onStatusClick,
  selectedStatus,
}: {
  snapshot?: UpcomingSnapshot;
  loading: boolean;
  onStatusClick: (status: 'confirmed' | 'cancelled' | 'paid' | 'unpaid') => void;
  selectedStatus?: 'confirmed' | 'cancelled' | 'paid' | 'unpaid';
}) {
  if (!snapshot) return null;

  const getSelectedClasses = (key: keyof UpcomingSnapshot) => {
    switch (key) {
      case 'confirmed':
        return 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)] shadow-sm ring-1 ring-[var(--admin-border)]';
      case 'cancelled':
        return 'border-rose-600 bg-rose-50 shadow-sm ring-1 ring-rose-200';
      case 'paid':
        return 'border-emerald-600 bg-emerald-50 shadow-sm ring-1 ring-emerald-200';
      case 'unpaid':
        return 'border-amber-600 bg-amber-50 shadow-sm ring-1 ring-amber-200';
      default:
        return '';
    }
  };

  return (
    <div className="mt-1.5 grid grid-cols-2 gap-1 sm:gap-1.5 text-[8px] sm:text-[10px] text-slate-600">
      {upcomingFields.map((field) => {
        const isSelected = selectedStatus === field.key;
        return (
          <button
            key={field.key}
            onClick={(e) => {
              e.stopPropagation();
              onStatusClick(field.key as 'confirmed' | 'cancelled' | 'paid' | 'unpaid');
            }}
            className={`rounded-md border px-1.5 py-1 flex items-center justify-between transition-all cursor-pointer ${
              isSelected
                ? getSelectedClasses(field.key)
                : 'border-slate-200 bg-white/60 hover:bg-white/80 hover:border-slate-300'
            }`}
          >
            <span className={isSelected ? 'font-semibold' : 'font-medium'}>{field.label}</span>
            <span className={`font-semibold ${field.accent}`}>
              {loading ? '...' : snapshot[field.key].toLocaleString()}
            </span>
          </button>
        );
      })}
    </div>
  );
});

export function DashboardStatsCards({
  todayBookings,
  monthBookings,
  upcomingBookings,
  totalRevenue,
  completedJobsCount,
  loading = false,
  snapshots,
  upcomingSnapshot,
  cancellationLoss = 0,
  cashCancellationLoss = 0,
  onStatsRefresh,
}: DashboardStatsCardsProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [openDropdown, setOpenDropdown] = useState<{
    type: 'appointments' | 'revenue' | 'status' | 'upcoming-status';
    period?: 'today' | 'week' | 'month' | 'all' | 'upcoming';
    status?: 'confirmed' | 'completed' | 'cancelled' | 'missed' | 'paid' | 'unpaid';
    title?: string;
  } | null>(null);
  const [focusAppointmentId, setFocusAppointmentId] = useState<string | null>(null);

  const displayRevenue = convertFromUSD(totalRevenue);
  const displayLoss = convertFromUSD(cancellationLoss);
  const displayCashLoss = convertFromUSD(cashCancellationLoss);

  const closeDropdown = useCallback(() => {
    setFocusAppointmentId(null);
    setOpenDropdown(null);
  }, []);

  // When any KPI details panel is open, unlock home-dashboard scroll so the full panel is reachable
  useEffect(() => {
    const shell = document.querySelector('.dashboard-home-shell');
    if (!shell) return;

    if (openDropdown) {
      shell.classList.add('dashboard-home-shell--expanded');
      const timer = window.setTimeout(() => {
        const details = document.querySelector('[data-details-card]');
        details?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 80);
      return () => {
        window.clearTimeout(timer);
        shell.classList.remove('dashboard-home-shell--expanded');
      };
    }

    shell.classList.remove('dashboard-home-shell--expanded');
    return undefined;
  }, [openDropdown]);

  const handleCardClick = useCallback((period: 'today' | 'week' | 'month') => {
    setFocusAppointmentId(null);
    setOpenDropdown((prev) => {
      const sameCardOpen =
        prev?.period === period &&
        (prev.type === 'appointments' || prev.type === 'status');
      if (sameCardOpen) return null;
      return {
        type: 'appointments',
        period,
        title:
          period === 'today'
            ? "Today's Appointments"
            : period === 'week'
              ? "This Week's Appointments"
              : "This Month's Appointments",
      };
    });
  }, []);

  const handleRevenueClick = useCallback(() => {
    setOpenDropdown((prev) => (prev?.type === 'revenue' ? null : { type: 'revenue' }));
  }, []);

  const handleStatusClick = useCallback((period: 'today' | 'month', status: 'confirmed' | 'completed' | 'cancelled' | 'missed') => {
    const periodLabel = period === 'today' ? "Today's" : "This Month's";
    setFocusAppointmentId(null);
    setOpenDropdown((prev) => {
      if (prev?.type === 'status' && prev.period === period && prev.status === status) {
        return null;
      }
      return {
        type: 'status',
        period,
        status,
        title: `${periodLabel} ${status.charAt(0).toUpperCase() + status.slice(1)} Appointments`,
      };
    });
  }, []);

  const handleUpcomingClick = useCallback(() => {
    setFocusAppointmentId(null);
    setOpenDropdown((prev) => {
      const upcomingOpen =
        prev?.period === 'upcoming' &&
        (prev.type === 'appointments' || prev.type === 'upcoming-status');
      if (upcomingOpen) return null;
      // Default list to confirmed — matches the card headline total
      return {
        type: 'upcoming-status',
        period: 'upcoming',
        status: 'confirmed',
        title: 'Upcoming Confirmed Appointments',
      };
    });
  }, []);

  const handleUpcomingStatusClick = useCallback((status: 'confirmed' | 'cancelled' | 'paid' | 'unpaid') => {
    setFocusAppointmentId(null);
    setOpenDropdown((prev) => {
      if (prev?.type === 'upcoming-status' && prev.status === status) {
        return null;
      }
      return {
        type: 'upcoming-status',
        period: 'upcoming',
        status,
        title: `Upcoming ${status.charAt(0).toUpperCase() + status.slice(1)} Appointments`,
      };
    });
  }, []);

  const handleJumpToRelatedPeriod = useCallback((
    period: 'today' | 'upcoming' | 'month',
    appointmentId: string
  ) => {
    setFocusAppointmentId(appointmentId);
    setOpenDropdown({
      type: 'appointments',
      period,
      title:
        period === 'today'
          ? "Today's Appointments"
          : period === 'upcoming'
            ? 'Upcoming Appointments'
            : "This Month's Appointments",
    });
  }, []);
  
  // Determine which card is active
  const isTodayActive = openDropdown?.type === 'appointments' && openDropdown.period === 'today';
  const isUpcomingActive = openDropdown?.type === 'appointments' && openDropdown.period === 'upcoming';
  const isUpcomingStatusActive = openDropdown?.type === 'upcoming-status' && openDropdown.period === 'upcoming';
  const isMonthActive = openDropdown?.type === 'appointments' && openDropdown.period === 'month';
  const isRevenueActive = openDropdown?.type === 'revenue';
  const isTodayStatusActive = openDropdown?.type === 'status' && openDropdown.period === 'today';
  const isMonthStatusActive = openDropdown?.type === 'status' && openDropdown.period === 'month';

  // Upcoming headline total is confirmed (incl. pending) only — never cancelled
  const upcomingCount = upcomingBookings ?? upcomingSnapshot?.confirmed ?? 0;

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5 lg:gap-3">
        <Card 
          data-card-id="today"
          className={`cursor-pointer border-[var(--admin-border)] shadow-sm hover:shadow-md transition-all ${
            isTodayActive || isTodayStatusActive 
              ? 'ring-2 ring-[var(--admin-blue)] shadow-md bg-[var(--admin-blue-soft)]' 
              : ''
          }`}
          onClick={() => handleCardClick('today')}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-1 px-2.5 sm:px-3 pt-2 sm:pt-2.5">
            <CardTitle className="text-[11px] sm:text-xs font-semibold text-slate-700">Today</CardTitle>
            <SparkChart
              loading={loading}
              bars={[
                { value: snapshots?.today?.confirmed ?? 0, color: '#3E9C8C', label: 'Confirmed' },
                { value: snapshots?.today?.completed ?? 0, color: '#059669', label: 'Completed' },
                { value: snapshots?.today?.cancelled ?? 0, color: '#e11d48', label: 'Cancelled' },
                { value: snapshots?.today?.missed ?? 0, color: '#64748b', label: 'Missed' },
              ]}
            />
          </CardHeader>
          <CardContent className="px-2.5 sm:px-3 pb-2 sm:pb-2.5">
            <div className="text-xl sm:text-2xl font-bold text-slate-900 leading-none">
              {loading ? '...' : todayBookings}
            </div>
            <p className="text-[9px] sm:text-[10px] text-slate-500 mt-0.5">Active appointments today</p>
            <SnapshotGrid 
              snapshot={snapshots?.today} 
              loading={loading}
              period="today"
              onStatusClick={(status) => handleStatusClick('today', status)}
              selectedStatus={isTodayStatusActive && openDropdown?.status && ['confirmed', 'completed', 'cancelled', 'missed'].includes(openDropdown.status) 
                ? openDropdown.status as 'confirmed' | 'completed' | 'cancelled' | 'missed' 
                : undefined}
            />
          </CardContent>
        </Card>

        <Card 
          data-card-id="upcoming"
          className={`cursor-pointer border-[var(--admin-border)] shadow-sm hover:shadow-md transition-all ${
            isUpcomingActive || isUpcomingStatusActive
              ? 'ring-2 ring-[var(--admin-blue)] shadow-md bg-[var(--admin-blue-soft)]' 
              : ''
          }`}
          onClick={handleUpcomingClick}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-1 px-2.5 sm:px-3 pt-2 sm:pt-2.5">
            <CardTitle className="text-[11px] sm:text-xs font-semibold text-slate-700">Upcoming</CardTitle>
            <SparkChart
              loading={loading}
              bars={[
                { value: upcomingSnapshot?.confirmed ?? 0, color: '#3E9C8C', label: 'Confirmed' },
                { value: upcomingSnapshot?.paid ?? 0, color: '#059669', label: 'Paid' },
                { value: upcomingSnapshot?.cancelled ?? 0, color: '#e11d48', label: 'Cancelled' },
                { value: upcomingSnapshot?.unpaid ?? 0, color: '#d97706', label: 'Unpaid' },
              ]}
            />
          </CardHeader>
          <CardContent className="px-2.5 sm:px-3 pb-2 sm:pb-2.5">
            <div className="text-xl sm:text-2xl font-bold text-slate-900 leading-none">
              {loading ? '...' : upcomingCount}
            </div>
            <p className="text-[9px] sm:text-[10px] text-slate-500 mt-0.5">Confirmed upcoming appointments</p>
            <UpcomingGrid 
              snapshot={upcomingSnapshot} 
              loading={loading}
              onStatusClick={handleUpcomingStatusClick}
              selectedStatus={isUpcomingStatusActive ? openDropdown?.status as 'confirmed' | 'cancelled' | 'paid' | 'unpaid' : undefined}
            />
          </CardContent>
        </Card>

        <Card 
          data-card-id="month"
          className={`cursor-pointer border-[var(--admin-border)] shadow-sm hover:shadow-md transition-all ${
            isMonthActive || isMonthStatusActive 
              ? 'ring-2 ring-[var(--admin-blue)] shadow-md bg-[var(--admin-blue-soft)]' 
              : ''
          }`}
          onClick={() => handleCardClick('month')}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-1 px-2.5 sm:px-3 pt-2 sm:pt-2.5">
            <CardTitle className="text-[11px] sm:text-xs font-semibold text-slate-700">This Month</CardTitle>
            <SparkChart
              loading={loading}
              bars={[
                { value: snapshots?.month?.confirmed ?? 0, color: '#3E9C8C', label: 'Confirmed' },
                { value: snapshots?.month?.completed ?? 0, color: '#059669', label: 'Completed' },
                { value: snapshots?.month?.cancelled ?? 0, color: '#e11d48', label: 'Cancelled' },
                { value: snapshots?.month?.missed ?? 0, color: '#64748b', label: 'Missed' },
              ]}
            />
          </CardHeader>
          <CardContent className="px-2.5 sm:px-3 pb-2 sm:pb-2.5">
            <div className="text-xl sm:text-2xl font-bold text-slate-900 leading-none">
              {loading ? '...' : monthBookings}
            </div>
            <p className="text-[9px] sm:text-[10px] text-slate-500 mt-0.5">Total appointments this month</p>
            <SnapshotGrid 
              snapshot={snapshots?.month} 
              loading={loading}
              period="month"
              onStatusClick={(status) => handleStatusClick('month', status)}
              selectedStatus={isMonthStatusActive && openDropdown?.status && ['confirmed', 'completed', 'cancelled', 'missed'].includes(openDropdown.status) 
                ? openDropdown.status as 'confirmed' | 'completed' | 'cancelled' | 'missed' 
                : undefined}
            />
          </CardContent>
        </Card>

        <Card 
          data-card-id="revenue"
          className={`cursor-pointer border-[var(--admin-border)] shadow-sm hover:shadow-md transition-all ${
            isRevenueActive 
              ? 'ring-2 ring-emerald-500 shadow-md bg-emerald-50/50' 
              : ''
          }`}
          onClick={handleRevenueClick}
        >
          <CardHeader className="flex flex-row items-center justify-between pb-1 px-2.5 sm:px-3 pt-2 sm:pt-2.5">
            <CardTitle className="text-[11px] sm:text-xs font-semibold text-slate-700">Total Revenue</CardTitle>
            <SparkChart
              loading={loading}
              bars={[
                { value: displayRevenue, color: '#059669', label: 'Revenue', formattedValue: formatCurrency(displayRevenue) },
                { value: displayLoss, color: '#e11d48', label: 'Refunds', formattedValue: formatCurrency(displayLoss) },
                { value: displayCashLoss, color: '#f97316', label: 'Cash Loss', formattedValue: formatCurrency(displayCashLoss) },
              ]}
            />
          </CardHeader>
          <CardContent className="px-2.5 sm:px-3 pb-2 sm:pb-2.5">
            <div className="text-lg sm:text-xl lg:text-2xl font-bold text-slate-900 break-words leading-none">
              {loading ? '...' : formatCurrency(displayRevenue)}
            </div>
            <p className="text-[9px] sm:text-[10px] text-slate-500 mt-0.5">
              {loading ? '...' : `${completedJobsCount} revenue ${completedJobsCount === 1 ? 'transaction' : 'transactions'}`}
            </p>
            <div className="mt-1.5 space-y-1">
              <div className="rounded-md border border-rose-100 bg-rose-50 px-2 py-1 text-[9px] sm:text-[10px] text-rose-700 flex items-center justify-between gap-1">
                <span>Refunds (Card)</span>
                <span className="font-semibold">{loading ? '...' : formatCurrency(displayLoss)}</span>
              </div>
              <div className="rounded-md border border-amber-100 bg-amber-50 px-2 py-1 text-[9px] sm:text-[10px] text-amber-700 flex items-center justify-between gap-1">
                <span>Lost Sales (Cash)</span>
                <span className="font-semibold">{loading ? '...' : formatCurrency(displayCashLoss)}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Dropdowns — stay open until the selected card is clicked again or the X is pressed */}
      <div>
        {openDropdown?.type === 'appointments' && openDropdown.period && openDropdown.period !== 'upcoming' && (
          <AppointmentDetailsDropdown
            isOpen={true}
            onClose={closeDropdown}
            period={openDropdown.period}
            title={openDropdown.title || 'Appointments'}
            onStatsRefresh={onStatsRefresh}
            focusAppointmentId={focusAppointmentId}
            onJumpToRelatedPeriod={handleJumpToRelatedPeriod}
          />
        )}

        {openDropdown?.type === 'appointments' && openDropdown.period === 'upcoming' && (
          <AppointmentDetailsDropdown
            isOpen={true}
            onClose={closeDropdown}
            period="upcoming"
            title={openDropdown.title || 'Upcoming Appointments'}
            onStatsRefresh={onStatsRefresh}
            focusAppointmentId={focusAppointmentId}
            onJumpToRelatedPeriod={handleJumpToRelatedPeriod}
          />
        )}

        {openDropdown?.type === 'upcoming-status' && openDropdown.period === 'upcoming' && openDropdown.status && (
          <AppointmentDetailsDropdown
            isOpen={true}
            onClose={closeDropdown}
            period="upcoming"
            status={openDropdown.status}
            title={openDropdown.title || 'Upcoming Appointments'}
            onStatsRefresh={onStatsRefresh}
            focusAppointmentId={focusAppointmentId}
            onJumpToRelatedPeriod={handleJumpToRelatedPeriod}
          />
        )}

        {openDropdown?.type === 'revenue' && (
          <RevenueDetailsDropdown
            isOpen={true}
            onClose={closeDropdown}
          />
        )}

        {openDropdown?.type === 'status' && openDropdown.period && openDropdown.status && (
          <AppointmentDetailsDropdown
            isOpen={true}
            onClose={closeDropdown}
            period={openDropdown.period}
            status={openDropdown.status}
            title={openDropdown.title || 'Appointments'}
            onStatsRefresh={onStatsRefresh}
            focusAppointmentId={focusAppointmentId}
            onJumpToRelatedPeriod={handleJumpToRelatedPeriod}
          />
        )}
      </div>
    </>
  );
}

