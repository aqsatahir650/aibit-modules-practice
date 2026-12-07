import React, { useEffect, useState } from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatDateInZone } from '../../core/localization/formatters.js';
import { AvailabilityManager } from '../../features/availability/AvailabilityManager.jsx';
import { BookingDashboard } from '../../features/analytics/BookingDashboard.jsx';
import { BookingForm } from '../../features/bookings/BookingForm.jsx';
import { BookingList } from '../../features/bookings/BookingList.jsx';
import { BookingCalendar } from '../../features/calendar/BookingCalendar.jsx';
import { CustomFieldManager } from '../../features/custom-fields/CustomFieldManager.jsx';
import { CustomerManagement } from '../../features/customers/CustomerManagement.jsx';
import { HolidayManager } from '../../features/holidays/HolidayManager.jsx';
import { ResourceManagement } from '../../features/resources/ResourceManagement.jsx';
import { ServiceManagement } from '../../features/services/ServiceManagement.jsx';
import { BookingSettings } from '../../features/theme-settings/BookingSettings.jsx';
import { ThemeCustomizer } from '../../features/theme-settings/ThemeCustomizer.jsx';
import { BookingModal, EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';

export function AdminDashboardPage() {
  return <BookingDashboard />;
}

export function AdminBookingsPage() {
  const { labels } = useBookingContext();
  const [createOpen, setCreateOpen] = useState(false);

  return (
    <>
      <BookingList isAdmin onCreateNew={() => setCreateOpen(true)} />
      <BookingModal open={createOpen} onClose={() => setCreateOpen(false)} title={`Create ${labels.booking} on Behalf of ${labels.customer}`} maxWidth="max-w-3xl">
        <BookingForm onBookingCreated={() => setCreateOpen(false)} />
      </BookingModal>
    </>
  );
}

export function AdminCalendarPage() {
  return <BookingCalendar />;
}

export function AdminServicesPage() {
  return <ServiceManagement />;
}

export function AdminResourcesPage() {
  return <ResourceManagement />;
}

export function AdminCustomersPage() {
  return <CustomerManagement />;
}

export function AdminAvailabilityPage() {
  return <AvailabilityManager />;
}

export function AdminHolidaysPage() {
  return <HolidayManager />;
}

export function AdminCustomFieldsPage() {
  return <CustomFieldManager />;
}

export function AdminSettingsPage() {
  return <BookingSettings />;
}

export function AdminThemePage() {
  return <ThemeCustomizer />;
}

export function AdminAuditLogsPage() {
  const { apiClient, regional, isFeatureEnabled } = useBookingContext();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isFeatureEnabled('auditHistory')) {
      setLoading(false);
      return;
    }
    apiClient
      .get('/audit-logs')
      .then((res) => setLogs(res?.data?.data?.items || []))
      .finally(() => setLoading(false));
  }, [apiClient, isFeatureEnabled]);

  if (!isFeatureEnabled('auditHistory')) {
    return <EmptyState title="Audit Logs Disabled" description="Enable auditHistory in booking.config.json to record administrative audit logs." />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Audit Logs</h2>
        <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
          Chronological record of booking changes, status updates, and configuration edits.
        </p>
      </div>

      {loading ? (
        <SkeletonList rows={5} />
      ) : logs.length === 0 ? (
        <EmptyState title="No audit entries yet" description="Actions performed in this session or stored in MySQL appear here." />
      ) : (
        <div className="booking-card overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Entity</th>
                <th className="py-3 px-4 font-medium">Actor</th>
                <th className="py-3 px-4 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4 booking-mono text-xs font-medium">{l.action_type}</td>
                  <td className="py-3 px-4 text-xs">{l.entity_type} #{l.entity_id}</td>
                  <td className="py-3 px-4 text-xs">{l.actor_id} ({l.actor_role})</td>
                  <td className="py-3 px-4 booking-tabular text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                    {formatDateInZone(l.created_at, regional)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
