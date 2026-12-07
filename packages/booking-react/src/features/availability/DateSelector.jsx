import React from 'react';
import { getDateInputStrInZone } from '../../core/localization/formatters.js';
import { useBookingContext } from '../../core/context/BookingContext.jsx';

export function DateSelector({ selectedDate, onChange, daysToShow = 14 }) {
  const { config, regional } = useBookingContext();
  const tz = regional?.timezone || 'UTC';
  const allowSameDay = config.booking?.allowSameDayBooking !== false;
  const startOffset = allowSameDay ? 0 : 1;

  const quickDates = Array.from({ length: daysToShow }).map((_, i) => {
    const d = new Date(Date.now() + (i + startOffset) * 86400000);
    const iso = getDateInputStrInZone(d, tz);
    const weekday = new Intl.DateTimeFormat(regional.locale || 'en', { timeZone: tz, weekday: 'short' }).format(d);
    const dayNum = new Intl.DateTimeFormat(regional.locale || 'en', { timeZone: tz, day: 'numeric', month: 'short' }).format(d);
    return { iso, weekday, dayNum };
  });

  const minDate = quickDates[0]?.iso;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-medium">Select Date</span>
        <input
          type="date"
          min={minDate}
          value={selectedDate || ''}
          onChange={(e) => onChange?.(e.target.value)}
          aria-label="Pick booking date"
          className="booking-input px-3 py-1.5 text-sm booking-tabular"
        />
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-7 gap-2">
        {quickDates.slice(0, 7).map((item) => {
          const active = selectedDate === item.iso;
          return (
            <button
              key={item.iso}
              type="button"
              onClick={() => onChange?.(item.iso)}
              className="p-2.5 border text-center transition-colors"
              style={{
                borderColor: active ? 'var(--booking-primary)' : 'var(--booking-border)',
                backgroundColor: active ? 'var(--booking-primary)' : 'var(--booking-surface)',
                color: active ? '#ffffff' : 'var(--booking-text)',
                borderRadius: 'var(--booking-button-radius)',
              }}
            >
              <div className="text-xs opacity-80">{item.weekday}</div>
              <div className="text-sm font-semibold booking-tabular mt-0.5">{item.dayNum}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
