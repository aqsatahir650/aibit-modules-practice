import React, { useState } from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { getDateInputStrInZone } from '../../core/localization/formatters.js';
import { BookingButton, BookingModal } from '../../shared/components/Primitives.jsx';
import { useTimeSlots } from '../../shared/hooks/useBookingHooks.js';
import { DateSelector } from '../availability/DateSelector.jsx';
import { TimeSlotPicker } from '../availability/TimeSlotPicker.jsx';

export function RescheduleBookingModal({ booking, open, onClose, onConfirm }) {
  const { labels, regional } = useBookingContext();
  const [date, setDate] = useState(() =>
    getDateInputStrInZone(new Date(Date.now() + 86400000), regional?.timezone || 'UTC')
  );
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const { slots, loading, error: slotsError } = useTimeSlots({
    serviceId: open ? booking?.service_id : null,
    resourceId: booking?.resource_id,
    date: open ? date : null,
    excludeBookingId: booking?.id,
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedSlot) {
      setError('Please select a new time slot.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm?.(booking, {
        date,
        time: selectedSlot.startTime,
        resource_id: selectedSlot.resourceId,
        reason,
      });
      setSelectedSlot(null);
      setReason('');
      onClose?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BookingModal open={open} onClose={onClose} title={`${labels.rescheduleBooking || 'Reschedule'} (${booking?.booking_reference || ''})`} maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-5">
        <DateSelector selectedDate={date} onChange={(d) => { setDate(d); setSelectedSlot(null); }} />
        <div className="space-y-2">
          <span className="text-sm font-medium">Available Time Slots</span>
          <TimeSlotPicker slots={slots} selectedSlot={selectedSlot} onSelect={setSelectedSlot} loading={loading} error={slotsError} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="resched-reason" className="text-sm font-medium">Reason (optional)</label>
          <input
            id="resched-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Schedule change note"
            className="booking-input px-3 py-2 text-sm"
          />
        </div>
        {error && <p className="text-xs" style={{ color: 'var(--booking-danger)' }}>{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <BookingButton variant="secondary" onClick={onClose}>Cancel</BookingButton>
          <BookingButton type="submit" loading={submitting}>Save New Time</BookingButton>
        </div>
      </form>
    </BookingModal>
  );
}
