import React, { useState } from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingButton, BookingModal } from '../../shared/components/Primitives.jsx';

export function CancelBookingModal({ booking, open, onClose, onConfirm }) {
  const { labels } = useBookingContext();
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const handleConfirm = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await onConfirm?.(booking, reason);
      setReason('');
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <BookingModal open={open} onClose={onClose} title={`${labels.cancelBooking || 'Cancel Booking'} (${booking?.booking_reference || ''})`}>
      <form onSubmit={handleConfirm} className="space-y-4">
        <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
          Cancelling releases the reserved time slot immediately so others can book it.
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="cancel-reason" className="text-sm font-medium">Reason for cancellation</label>
          <textarea
            id="cancel-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional explanation"
            className="booking-input px-3 py-2 text-sm"
          />
        </div>
        {error && <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <BookingButton variant="secondary" onClick={onClose}>Keep {labels.booking}</BookingButton>
          <BookingButton type="submit" variant="danger" loading={loading}>
            Confirm Cancellation
          </BookingButton>
        </div>
      </form>
    </BookingModal>
  );
}
