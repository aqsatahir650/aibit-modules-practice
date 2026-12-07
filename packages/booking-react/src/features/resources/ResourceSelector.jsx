import React from 'react';
import { Check, User } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { SkeletonList } from '../../shared/components/Primitives.jsx';

export function ResourceSelector({ resources = [], selectedResourceId, onSelect, loading = false, allowAny = true }) {
  const { labels } = useBookingContext();

  if (loading) return <SkeletonList rows={3} />;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {allowAny && (
        <button
          type="button"
          onClick={() => onSelect?.(null)}
          className="booking-card text-left p-4 flex items-center justify-between gap-3 transition-all"
          style={{
            borderColor: !selectedResourceId ? 'var(--booking-primary)' : 'var(--booking-border)',
            backgroundColor: !selectedResourceId ? 'var(--booking-surface-muted)' : 'var(--booking-surface)',
          }}
        >
          <div>
            <p className="text-sm font-semibold">Any Available {labels.resource}</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--booking-text-secondary)' }}>
              Automatically match with the earliest open slot.
            </p>
          </div>
          {!selectedResourceId && (
            <span className="w-5 h-5 rounded-full flex items-center justify-center text-white shrink-0" style={{ backgroundColor: 'var(--booking-primary)' }}>
              <Check className="w-3.5 h-3.5" />
            </span>
          )}
        </button>
      )}

      {resources.map((res) => {
        const isSelected = Number(selectedResourceId) === Number(res.id);
        return (
          <button
            key={res.id}
            type="button"
            onClick={() => onSelect?.(res.id)}
            className="booking-card text-left p-4 flex items-start justify-between gap-3 transition-all"
            style={{
              borderColor: isSelected ? 'var(--booking-primary)' : 'var(--booking-border)',
              backgroundColor: isSelected ? 'var(--booking-surface-muted)' : 'var(--booking-surface)',
            }}
          >
            <div className="flex items-start gap-3">
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--booking-surface-muted)', color: 'var(--booking-primary)' }}
              >
                <User className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">{res.name}</p>
                <p className="text-xs mt-0.5" style={{ color: 'var(--booking-text-secondary)' }}>
                  {[res.resource_type_label, res.location_name].filter(Boolean).join(' · ')}
                </p>
                {res.description && (
                  <p className="text-xs mt-1.5 line-clamp-2" style={{ color: 'var(--booking-text-secondary)' }}>
                    {res.description}
                  </p>
                )}
              </div>
            </div>
            {isSelected && (
              <span className="w-5 h-5 rounded-full flex items-center justify-center text-white shrink-0" style={{ backgroundColor: 'var(--booking-primary)' }}>
                <Check className="w-3.5 h-3.5" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
