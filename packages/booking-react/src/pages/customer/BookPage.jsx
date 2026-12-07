import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingForm } from '../../features/bookings/BookingForm.jsx';

export function BookPage({ onSessionBookingCreated = null }) {
  const { labels } = useBookingContext();
  const navigate = useNavigate();

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          {labels.createBooking || 'Book an Appointment'}
        </h1>
        <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
          Select a {labels.service?.toLowerCase()}, choose an available time, and receive an instant reference.
        </p>
      </div>

      <BookingForm
        onBookingCreated={(b) => onSessionBookingCreated?.(b)}
        onViewMyBookings={(b) =>
          navigate('/my-bookings', {
            state: { reference: b.booking_reference, token: b.ownership_token },
          })
        }
      />
    </div>
  );
}
