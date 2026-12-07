import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatCurrency } from '../../core/localization/formatters.js';
import { EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useBookingAnalytics } from '../../shared/hooks/useBookingHooks.js';
import { DashboardWidget } from './DashboardWidget.jsx';

export function BookingDashboard() {
  const { config, labels, regional, theme, isFeatureEnabled } = useBookingContext();
  const { stats, trends, utilization, loading, error } = useBookingAnalytics();

  if (!isFeatureEnabled('dashboardAnalytics')) {
    return <EmptyState title="Analytics Disabled" description="Enable dashboardAnalytics in booking.config.json to view analytics." />;
  }

  if (loading) return <SkeletonList rows={6} />;
  if (error) {
    return (
      <div className="p-4 border text-sm" style={{ borderColor: 'var(--booking-danger)', color: 'var(--booking-danger)', borderRadius: 'var(--booking-card-radius)' }}>
        {error}
      </div>
    );
  }

  const widgets = (config.dashboard?.widgets || [
    { id: 'kpis', label: 'Key Metrics', enabled: true, order: 1 },
    { id: 'trends', label: 'Booking Trends', enabled: true, order: 2 },
    { id: 'popularServices', label: `Popular ${labels.services}`, enabled: true, order: 3 },
    { id: 'resourceUtilization', label: `${labels.resource} Utilization`, enabled: true, order: 4 },
  ])
    .filter((w) => w.enabled !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const primaryColor = theme.colors?.primary || '#4F46E5';
  const accentColor = theme.colors?.accent || '#0EA5E9';
  const borderColor = theme.colors?.border || '#E2E8F0';
  const textSecondary = theme.colors?.textSecondary || '#64748B';

  const kpis = [
    { label: `Total ${labels.bookings}`, value: stats?.totalBookings ?? 0 },
    { label: 'Today', value: stats?.todaysBookings ?? 0 },
    { label: 'Upcoming', value: stats?.upcomingBookings ?? 0 },
    { label: 'Pending', value: stats?.pendingBookings ?? 0 },
    { label: 'Confirmed', value: stats?.confirmedBookings ?? 0 },
    { label: 'Completed', value: stats?.completedBookings ?? 0 },
    { label: 'Cancellation Rate', value: `${stats?.cancellationRate ?? 0}%` },
    { label: 'Confirmed Revenue', value: formatCurrency(stats?.totalRevenueMinorUnits ?? 0, regional.currency, regional.locale) },
  ];

  const renderPopularServices = () => (
    <DashboardWidget key="popularServices" title={`Popular ${labels.services}`} subtitle="By booking count">
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={stats?.popularServices || []}>
            <CartesianGrid strokeDasharray="3 3" stroke={borderColor} />
            <XAxis dataKey="name" tick={{ fill: textSecondary, fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fill: textSecondary, fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="booking_count" name={labels.bookings} fill={primaryColor} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </DashboardWidget>
  );

  const renderResourceUtilization = () => (
    <DashboardWidget key="resourceUtilization" title={`${labels.resource} Utilization`} subtitle="Booked minutes per resource">
      <div className="h-64 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={utilization}>
            <CartesianGrid strokeDasharray="3 3" stroke={borderColor} />
            <XAxis dataKey="name" tick={{ fill: textSecondary, fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fill: textSecondary, fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="booked_minutes" name="Minutes" fill={accentColor} radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </DashboardWidget>
  );

  const renderedBlocks = [];
  for (let i = 0; i < widgets.length; i += 1) {
    const w = widgets[i];
    if (w.id === 'kpis') {
      renderedBlocks.push(
        <div key="kpis" className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {kpis.map((item) => (
            <div key={item.label} className="booking-card p-4">
              <div className="text-xs font-medium" style={{ color: 'var(--booking-text-secondary)' }}>
                {item.label}
              </div>
              <div className="text-2xl font-bold booking-tabular mt-1.5">
                {item.value}
              </div>
            </div>
          ))}
        </div>
      );
    } else if (w.id === 'trends') {
      renderedBlocks.push(
        <DashboardWidget key="trends" title={w.label || 'Booking Trends'} subtitle="Daily volume across statuses">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trends}>
                <CartesianGrid strokeDasharray="3 3" stroke={borderColor} />
                <XAxis dataKey="date" tick={{ fill: textSecondary, fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fill: textSecondary, fontSize: 12 }} />
                <Tooltip />
                <Area type="monotone" dataKey="total" name="Total" stroke={primaryColor} fill={primaryColor} fillOpacity={0.16} strokeWidth={2} />
                <Area type="monotone" dataKey="confirmed" name="Confirmed" stroke={accentColor} fill={accentColor} fillOpacity={0.1} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </DashboardWidget>
      );
    } else if (w.id === 'popularServices' || w.id === 'resourceUtilization') {
      const next = widgets[i + 1];
      if (next && (next.id === 'popularServices' || next.id === 'resourceUtilization') && next.id !== w.id) {
        renderedBlocks.push(
          <div key={`${w.id}-${next.id}`} className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {w.id === 'popularServices' ? renderPopularServices() : renderResourceUtilization()}
            {next.id === 'popularServices' ? renderPopularServices() : renderResourceUtilization()}
          </div>
        );
        i += 1;
      } else {
        renderedBlocks.push(
          w.id === 'popularServices' ? renderPopularServices() : renderResourceUtilization()
        );
      }
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">{labels.booking} Analytics</h2>
        <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
          Live operational metrics computed directly from booking records.
        </p>
      </div>

      {renderedBlocks}
    </div>
  );
}
