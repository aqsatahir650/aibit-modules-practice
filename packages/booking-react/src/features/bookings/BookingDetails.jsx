import React from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatCurrency, formatDateInZone, formatTimeInZone } from '../../core/localization/formatters.js';
import { BookingButton, BookingModal, BookingStatusBadge } from '../../shared/components/Primitives.jsx';
import { useBooking } from '../../shared/hooks/useBookingHooks.js';

export function BookingDetails({
  bookingId,
  booking: initialBooking = null,
  token = null,
  open,
  onClose,
  isAdmin = false,
  onStatusChange = null,
  onCancel = null,
  onReschedule = null,
  onApprove = null,
  onReject = null,
}) {
  const { config, labels, regional, isFeatureEnabled } = useBookingContext();
  const { booking: fetched, history } = useBooking(open && !initialBooking ? bookingId : null, { token });
  const { history: fetchedHistory } = useBooking(open && initialBooking ? initialBooking.id : null, { token });

  const b = initialBooking || fetched;
  const hist = initialBooking ? fetchedHistory : history;

  if (!open || !b) return null;

  const allowedTransitions = config.statuses?.[b.status]?.transitions || [];

  return (
    <BookingModal open={open} onClose={onClose} title={`${labels.booking} ${b.booking_reference}`} maxWidth="max-w-2xl">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-lg font-semibold">{b.service_name}</p>
            <p className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
              {b.resource_name} · {formatDateInZone(b.start_at, regional)} · {formatTimeInZone(b.start_at, regional)} – {formatTimeInZone(b.end_at, regional)}
            </p>
          </div>
          <BookingStatusBadge status={b.status} />
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border-y py-4" style={{ borderColor: 'var(--booking-border)' }}>
          <div>
            <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{labels.customer}</dt>
            <dd className="font-medium mt-0.5">{b.customer_name}</dd>
            <dd className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{b.customer_email}</dd>
            {b.customer_phone && <dd className="text-xs booking-tabular" style={{ color: 'var(--booking-text-secondary)' }}>{b.customer_phone}</dd>}
          </div>
          <div>
            <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>Fee & Duration</dt>
            <dd className="font-medium booking-tabular mt-0.5">
              {formatCurrency(b.price_minor_units, b.currency || regional.currency, regional.locale)} · {b.duration_minutes} min
            </dd>
            {b.location_name && (
              <dd className="text-xs mt-0.5" style={{ color: 'var(--booking-text-secondary)' }}>Location: {b.location_name}</dd>
            )}
          </div>
          {b.notes && (
            <div className="sm:col-span-2">
              <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>Notes</dt>
              <dd className="mt-0.5">{b.notes}</dd>
            </div>
          )}
          {b.cancellation_reason && (
            <div className="sm:col-span-2">
              <dt className="text-xs" style={{ color: 'var(--booking-danger)' }}>Cancellation Reason</dt>
              <dd className="mt-0.5">{b.cancellation_reason}</dd>
            </div>
          )}
        </dl>

        {Array.isArray(b.custom_fields) && b.custom_fields.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold" style={{ color: 'var(--booking-text-secondary)' }}>Form Responses</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              {b.custom_fields.map((cf) => (
                <div key={cf.field_key}>
                  <span className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{cf.field_label_snapshot}: </span>
                  <span className="font-medium">{cf.value_text}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {isFeatureEnabled('bookingHistory') && (hist.statusHistory?.length > 0 || hist.rescheduleHistory?.length > 0) && (
          <div className="space-y-2">
            <h4 className="text-xs font-semibold" style={{ color: 'var(--booking-text-secondary)' }}>Activity History</h4>
            <ul className="space-y-1.5 text-xs">
              {hist.statusHistory.map((h) => (
                <li key={`sh-${h.id}`} className="flex items-center justify-between gap-2">
                  <span>
                    Status changed {h.previous_status ? `from ${h.previous_status} ` : ''}to <strong>{h.new_status}</strong>
                    {h.reason ? ` — ${h.reason}` : ''}
                  </span>
                  <span className="booking-tabular shrink-0" style={{ color: 'var(--booking-text-secondary)' }}>
                    {formatDateInZone(h.created_at, regional)}
                  </span>
                </li>
              ))}
              {hist.rescheduleHistory.map((rh) => (
                <li key={`rh-${rh.id}`} className="flex items-center justify-between gap-2">
                  <span>
                    Rescheduled from {formatDateInZone(rh.previous_start_at, regional)} {formatTimeInZone(rh.previous_start_at, regional)} to{' '}
                    {formatDateInZone(rh.new_start_at, regional)} {formatTimeInZone(rh.new_start_at, regional)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--booking-border)' }}>
          {isAdmin && isFeatureEnabled('adminApproval') && b.status === 'pending' && (
            <>
              <BookingButton variant="danger" onClick={() => onReject?.(b)}>Reject</BookingButton>
              <BookingButton onClick={() => onApprove?.(b)}>Approve</BookingButton>
            </>
          )}
          {isAdmin && allowedTransitions.includes('completed') && (
            <BookingButton variant="secondary" onClick={() => onStatusChange?.(b.id, 'completed')}>
              Mark Completed
            </BookingButton>
          )}
          {isAdmin && allowedTransitions.includes('no_show') && (
            <BookingButton variant="secondary" onClick={() => onStatusChange?.(b.id, 'no_show')}>
              Mark No-Show
            </BookingButton>
          )}
          {isFeatureEnabled('rescheduleBooking') && ['confirmed', 'pending'].includes(b.status) && onReschedule && (
            <BookingButton variant="secondary" onClick={() => onReschedule(b)}>
              {labels.rescheduleBooking || 'Reschedule'}
            </BookingButton>
          )}
          {isFeatureEnabled('cancelBooking') && ['confirmed', 'pending'].includes(b.status) && onCancel && (
            <BookingButton variant="danger" onClick={() => onCancel(b)}>
              {labels.cancelBooking || 'Cancel'}
            </BookingButton>
          )}
        </div>
      </div>
    </BookingModal>
  );
}
