import React from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatTimeStr } from '../../core/localization/formatters.js';
import { EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';

export function TimeSlotPicker({ slots = [], selectedSlot, onSelect, loading = false, error = null }) {
  const { regional, components } = useBookingContext();

  if (loading) return <SkeletonList rows={3} />;
  if (error) {
    return (
      <div className="p-4 border text-sm" style={{ borderColor: 'var(--booking-danger)', color: 'var(--booking-danger)', borderRadius: 'var(--booking-card-radius)' }}>
        {error}
      </div>
    );
  }
  if (!slots.length) {
    return (
      <EmptyState
        title="No available time slots"
        description="Try selecting a different date or resource."
      />
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
      {slots.map((slot) => {
        const isSelected =
          selectedSlot?.startTime === slot.startTime &&
          Number(selectedSlot?.resourceId) === Number(slot.resourceId);

        if (components?.TimeSlot) {
          const CustomSlot = components.TimeSlot;
          return (
            <CustomSlot
              key={`${slot.resourceId}-${slot.startTime}`}
              slot={slot}
              selected={isSelected}
              onSelect={() => onSelect?.(slot)}
            />
          );
        }

        return (
          <button
            key={`${slot.resourceId}-${slot.startTime}`}
            type="button"
            onClick={() => onSelect?.(slot)}
            className="px-3 py-2.5 border text-left transition-colors"
            style={{
              borderColor: isSelected ? 'var(--booking-primary)' : 'var(--booking-border)',
              backgroundColor: isSelected ? 'var(--booking-primary)' : 'var(--booking-surface)',
              color: isSelected ? '#ffffff' : 'var(--booking-text)',
              borderRadius: 'var(--booking-button-radius)',
            }}
          >
            <div className="text-sm font-semibold booking-tabular">
              {formatTimeStr(slot.startTime, regional.timeFormat)}
            </div>
            <div className="text-xs truncate opacity-80 mt-0.5">{slot.resourceName}</div>
          </button>
        );
      })}
    </div>
  );
}
