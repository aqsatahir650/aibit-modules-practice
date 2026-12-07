import React from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatDateInZone, formatTimeInZone } from '../../core/localization/formatters.js';
import { BookingButton, BookingStatusBadge } from '../../shared/components/Primitives.jsx';

export function BookingConfirmation({ booking, onBookAnother, onViewMyBookings }) {
  const { config, labels, regional } = useBookingContext();
  if (!booking) return null;

  const isPending = booking.status === 'pending';

  return (
    <div className="booking-card p-6 sm:p-8 max-w-2xl mx-auto space-y-6">
      <div className="flex items-start gap-4">
        <div
          className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0 text-white"
          style={{ backgroundColor: isPending ? 'var(--booking-warning)' : 'var(--booking-success)' }}
        >
          {isPending ? <Clock className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
        </div>
        <div>
          <h2 className="text-xl font-semibold">
            {isPending ? `${labels.booking} Request Received` : `${labels.booking} Confirmed`}
          </h2>
          <p className="text-sm mt-1" style={{ color: 'var(--booking-text-secondary)' }}>
            {config.form?.confirmationMessage}
          </p>
        </div>
      </div>

      <div
        className="p-4 border flex flex-wrap items-center justify-between gap-4"
        style={{
          borderColor: 'var(--booking-border)',
          backgroundColor: 'var(--booking-surface-muted)',
          borderRadius: 'var(--booking-card-radius)',
        }}
      >
        <div>
          <div className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{labels.reference}</div>
          <div className="text-lg font-bold booking-mono mt-0.5">{booking.booking_reference}</div>
        </div>
        <BookingStatusBadge status={booking.status} />
      </div>

      {booking.ownership_token && (
        <div
          className="p-3.5 border text-xs space-y-1"
          style={{ borderColor: 'var(--booking-border)', borderRadius: 'var(--booking-input-radius)' }}
        >
          <div className="font-semibold">Guest Access Verification Token</div>
          <div className="booking-mono break-all" style={{ color: 'var(--booking-text-secondary)' }}>
            {booking.ownership_token}
          </div>
          <p style={{ color: 'var(--booking-text-secondary)' }}>
            Save this reference and verification token to look up, reschedule, or cancel your booking later.
          </p>
        </div>
      )}

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pt-2 border-t" style={{ borderColor: 'var(--booking-border)' }}>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{labels.service}</dt>
          <dd className="font-medium mt-0.5">{booking.service_name}</dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{labels.resource}</dt>
          <dd className="font-medium mt-0.5">{booking.resource_name}</dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>Date</dt>
          <dd className="font-medium booking-tabular mt-0.5">{formatDateInZone(booking.start_at, regional)}</dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>Time</dt>
          <dd className="font-medium booking-tabular mt-0.5">
            {formatTimeInZone(booking.start_at, regional)} – {formatTimeInZone(booking.end_at, regional)}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center gap-3 pt-2">
        {onViewMyBookings && (
          <BookingButton variant="secondary" onClick={() => onViewMyBookings(booking)}>
            View My {labels.bookings}
          </BookingButton>
        )}
        {onBookAnother && (
          <BookingButton onClick={onBookAnother}>
            {labels.createBooking || 'Book Another'}
          </BookingButton>
        )}
      </div>
    </div>
  );
}
