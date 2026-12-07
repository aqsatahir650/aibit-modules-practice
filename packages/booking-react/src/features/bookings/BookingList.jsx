import React, { useState } from 'react';
import { Download, Eye, CalendarClock, XCircle, ChevronLeft, ChevronRight } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatCurrency, formatDateInZone, formatTimeInZone } from '../../core/localization/formatters.js';
import { BookingButton, BookingStatusBadge, EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useBookingFilters, useBookings, useResources, useServices } from '../../shared/hooks/useBookingHooks.js';
import { CancelBookingModal } from '../cancellation/CancelBookingModal.jsx';
import { RescheduleBookingModal } from '../rescheduling/RescheduleBookingModal.jsx';
import { BookingDetails } from './BookingDetails.jsx';
import { BookingFilters } from './BookingFilters.jsx';

export function BookingList({ isAdmin = true, customerEmail = null, lookupParams = null, onCreateNew = null }) {
  const { apiClient, config, labels, regional, isFeatureEnabled, notify } = useBookingContext();
  const { filters, updateFilter, resetFilters } = useBookingFilters({
    pageSize: config.ui?.pageSize || 10,
    ...(customerEmail ? { customerEmail } : {}),
    ...(lookupParams || {}),
  });
  const mergedFilters = {
    ...filters,
    ...(customerEmail ? { customerEmail } : {}),
    ...(lookupParams || {}),
  };

  const { bookings, total, loading, error, cancelBooking, rescheduleBooking, updateStatus, approveBooking, rejectBooking } =
    useBookings(mergedFilters);
  const { services } = useServices();
  const { resources } = useResources();

  const [detailBooking, setDetailBooking] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [rescheduleTarget, setRescheduleTarget] = useState(null);

  const handleExportCsv = async () => {
    try {
      const clean = Object.fromEntries(Object.entries(mergedFilters).filter(([, v]) => v !== '' && v != null));
      const res = await apiClient.get('/bookings/export', { params: clean, responseType: 'text' });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bookings-export-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      notify('CSV exported', 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / (filters.pageSize || 10)));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{labels.bookings}</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            {total} total record(s)
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isAdmin && isFeatureEnabled('csvExport') && (
            <BookingButton variant="secondary" onClick={handleExportCsv}>
              <Download className="w-4 h-4" />
              <span>Export CSV</span>
            </BookingButton>
          )}
          {onCreateNew && (
            <BookingButton onClick={onCreateNew}>
              <span>{labels.createBooking || 'New Booking'}</span>
            </BookingButton>
          )}
        </div>
      </div>

      {isAdmin && isFeatureEnabled('searchAndFilter') && (
        <BookingFilters
          filters={filters}
          onChange={updateFilter}
          onReset={resetFilters}
          services={services}
          resources={resources}
        />
      )}

      {loading ? (
        <SkeletonList rows={5} />
      ) : error ? (
        <div className="p-4 border text-sm" style={{ borderColor: 'var(--booking-danger)', color: 'var(--booking-danger)', borderRadius: 'var(--booking-card-radius)' }}>
          {error}
        </div>
      ) : bookings.length === 0 ? (
        <EmptyState
          title={labels.emptyBookings || 'No bookings found'}
          description="Adjust your filters or create a new booking."
          action={onCreateNew ? <BookingButton onClick={onCreateNew}>{labels.createBooking}</BookingButton> : null}
        />
      ) : (
        <div className="booking-card overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 font-medium">Reference</th>
                <th className="py-3 px-4 font-medium">{labels.customer}</th>
                <th className="py-3 px-4 font-medium">{labels.service}</th>
                <th className="py-3 px-4 font-medium">{labels.resource}</th>
                <th className="py-3 px-4 font-medium">Schedule</th>
                <th className="py-3 px-4 font-medium text-right">Fee</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr
                  key={b.id}
                  className="border-b last:border-b-0 transition-colors"
                  style={{ borderColor: 'var(--booking-border)', height: 'var(--booking-table-row-height)' }}
                >
                  <td className="py-3 px-4 booking-mono text-xs font-semibold">{b.booking_reference}</td>
                  <td className="py-3 px-4">
                    <div className="font-medium">{b.customer_name}</div>
                    <div className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{b.customer_email}</div>
                  </td>
                  <td className="py-3 px-4">{b.service_name}</td>
                  <td className="py-3 px-4 text-xs">{b.resource_name}</td>
                  <td className="py-3 px-4 booking-tabular text-xs">
                    <div>{formatDateInZone(b.start_at, regional)}</div>
                    <div style={{ color: 'var(--booking-text-secondary)' }}>
                      {formatTimeInZone(b.start_at, regional)} · {b.duration_minutes}m
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right booking-tabular font-medium">
                    {formatCurrency(b.price_minor_units, b.currency || regional.currency, regional.locale)}
                  </td>
                  <td className="py-3 px-4">
                    <BookingStatusBadge status={b.status} />
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button type="button" onClick={() => setDetailBooking(b)} className="p-1.5 rounded hover:opacity-80" title="View details" aria-label={`View ${b.booking_reference}`}>
                        <Eye className="w-4 h-4" />
                      </button>
                      {isFeatureEnabled('rescheduleBooking') && ['confirmed', 'pending'].includes(b.status) && (
                        <button type="button" onClick={() => setRescheduleTarget(b)} className="p-1.5 rounded hover:opacity-80" title="Reschedule" aria-label={`Reschedule ${b.booking_reference}`}>
                          <CalendarClock className="w-4 h-4" />
                        </button>
                      )}
                      {isFeatureEnabled('cancelBooking') && ['confirmed', 'pending'].includes(b.status) && (
                        <button type="button" onClick={() => setCancelTarget(b)} className="p-1.5 rounded hover:opacity-80" style={{ color: 'var(--booking-danger)' }} title="Cancel" aria-label={`Cancel ${b.booking_reference}`}>
                          <XCircle className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t text-xs" style={{ borderColor: 'var(--booking-border)' }}>
              <span className="booking-tabular" style={{ color: 'var(--booking-text-secondary)' }}>
                Page {filters.page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <BookingButton variant="secondary" disabled={filters.page <= 1} onClick={() => updateFilter('page', filters.page - 1)}>
                  <ChevronLeft className="w-3.5 h-3.5" />
                </BookingButton>
                <BookingButton variant="secondary" disabled={filters.page >= totalPages} onClick={() => updateFilter('page', filters.page + 1)}>
                  <ChevronRight className="w-3.5 h-3.5" />
                </BookingButton>
              </div>
            </div>
          )}
        </div>
      )}

      <BookingDetails
        booking={detailBooking}
        token={lookupParams?.token || detailBooking?.ownership_token || null}
        open={Boolean(detailBooking)}
        onClose={() => setDetailBooking(null)}
        isAdmin={isAdmin}
        onStatusChange={(id, status) => updateStatus(id, status).then(() => setDetailBooking(null))}
        onApprove={(b) => approveBooking(b.id).then(() => setDetailBooking(null))}
        onReject={(b) => rejectBooking(b.id).then(() => setDetailBooking(null))}
        onCancel={(b) => { setDetailBooking(null); setCancelTarget(b); }}
        onReschedule={(b) => { setDetailBooking(null); setRescheduleTarget(b); }}
      />

      <CancelBookingModal
        booking={cancelTarget}
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={(b, reason) => cancelBooking(b.id, reason, lookupParams?.token || b.ownership_token || null)}
      />

      <RescheduleBookingModal
        booking={rescheduleTarget}
        open={Boolean(rescheduleTarget)}
        onClose={() => setRescheduleTarget(null)}
        onConfirm={(b, payload) => rescheduleBooking(b.id, payload, lookupParams?.token || b.ownership_token || null)}
      />
    </div>
  );
}
