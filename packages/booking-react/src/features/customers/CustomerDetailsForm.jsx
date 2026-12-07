import React from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { BookingInput } from '../../shared/components/Primitives.jsx';

export function CustomerDetailsForm({ customer, onChange, notes, onNotesChange, errors = {} }) {
  const { labels } = useBookingContext();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <BookingInput
          id="cust-name"
          label={`${labels.customer} Name`}
          required
          placeholder="Full name"
          value={customer.full_name || ''}
          onChange={(e) => onChange?.({ ...customer, full_name: e.target.value })}
          error={errors.full_name}
        />
        <BookingInput
          id="cust-email"
          type="email"
          label="Email Address"
          required
          placeholder="name@example.com"
          value={customer.email || ''}
          onChange={(e) => onChange?.({ ...customer, email: e.target.value })}
          error={errors.email}
        />
      </div>
      <BookingInput
        id="cust-phone"
        type="tel"
        label="Phone Number"
        placeholder="+92-300-0000000"
        value={customer.phone || ''}
        onChange={(e) => onChange?.({ ...customer, phone: e.target.value })}
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="cust-notes" className="text-sm font-medium">Additional Notes (optional)</label>
        <textarea
          id="cust-notes"
          rows={2}
          value={notes || ''}
          onChange={(e) => onNotesChange?.(e.target.value)}
          placeholder="Any special requests or context"
          className="booking-input w-full px-3 py-2 text-sm"
        />
      </div>
    </div>
  );
}
