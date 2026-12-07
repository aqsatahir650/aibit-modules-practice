import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingList } from '../../features/bookings/BookingList.jsx';
import { BookingButton, BookingInput, EmptyState } from '../../shared/components/Primitives.jsx';

export function MyBookingsPage({ sessionBookings = [] }) {
  const { labels } = useBookingContext();
  const location = useLocation();
  const navigate = useNavigate();

  const initialRef = location.state?.reference || sessionBookings[0]?.booking_reference || '';
  const initialTok = location.state?.token || sessionBookings[0]?.ownership_token || '';

  const [refInput, setRefInput] = useState(initialRef);
  const [tokenInput, setTokenInput] = useState(initialTok);
  const [activeLookup, setActiveLookup] = useState(
    initialRef && initialTok ? { reference: initialRef, token: initialTok } : null
  );

  const handleLookup = (e) => {
    e.preventDefault();
    if (!refInput.trim() || !tokenInput.trim()) return;
    setActiveLookup({ reference: refInput.trim().toUpperCase(), token: tokenInput.trim() });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">My {labels.bookings}</h1>
        <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
          Verify ownership using your {labels.reference?.toLowerCase()} and access token to view, reschedule, or cancel.
        </p>
      </div>

      <form onSubmit={handleLookup} className="booking-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
        <BookingInput
          id="lookup-ref"
          label={labels.reference}
          placeholder="BK-2026-1001"
          required
          value={refInput}
          onChange={(e) => setRefInput(e.target.value)}
        />
        <BookingInput
          id="lookup-token"
          label="Verification Token"
          placeholder="Paste your access token"
          required
          value={tokenInput}
          onChange={(e) => setTokenInput(e.target.value)}
        />
        <BookingButton type="submit">
          <Search className="w-4 h-4" />
          <span>Find {labels.booking}</span>
        </BookingButton>
      </form>

      {sessionBookings.length > 0 && (
        <div className="booking-card p-4 space-y-2">
          <p className="text-xs font-semibold" style={{ color: 'var(--booking-text-secondary)' }}>
            Bookings created in this session
          </p>
          <div className="flex flex-wrap gap-2">
            {sessionBookings.map((sb) => (
              <button
                key={sb.booking_reference}
                type="button"
                onClick={() => {
                  setRefInput(sb.booking_reference);
                  setTokenInput(sb.ownership_token);
                  setActiveLookup({ reference: sb.booking_reference, token: sb.ownership_token });
                }}
                className="booking-btn-secondary px-3 py-1.5 text-xs booking-mono"
              >
                {sb.booking_reference}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeLookup ? (
        <BookingList
          isAdmin={false}
          lookupParams={activeLookup}
          onCreateNew={() => navigate('/book')}
        />
      ) : (
        <EmptyState
          title={`Enter your ${labels.reference?.toLowerCase()} and verification token`}
          description="For security, guest bookings require both the reference code and the verification token provided at confirmation."
          action={
            <BookingButton onClick={() => navigate('/book')}>
              {labels.createBooking || 'Create a Booking'}
            </BookingButton>
          }
        />
      )}
    </div>
  );
}
