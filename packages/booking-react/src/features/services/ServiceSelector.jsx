import React from 'react';
import { Clock, Check } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatCurrency } from '../../core/localization/formatters.js';
import { EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';

export function ServiceSelector({ services = [], selectedServiceId, onSelect, loading = false }) {
  const { labels, regional } = useBookingContext();

  if (loading) return <SkeletonList rows={3} />;
  if (!services.length) {
    return (
      <EmptyState
        title={`No ${labels.services?.toLowerCase() || 'services'} available`}
        description="Please check back later or contact the business administrator."
      />
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {services.map((svc) => {
        const isSelected = Number(selectedServiceId) === Number(svc.id);
        return (
          <button
            key={svc.id}
            type="button"
            onClick={() => onSelect?.(svc.id)}
            className="booking-card text-left p-5 transition-all flex flex-col justify-between gap-4"
            style={{
              borderColor: isSelected ? 'var(--booking-primary)' : 'var(--booking-border)',
              backgroundColor: isSelected ? 'var(--booking-surface-muted)' : 'var(--booking-surface)',
            }}
          >
            <div className="space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-semibold" style={{ color: 'var(--booking-text)' }}>
                  {svc.name}
                </h3>
                {isSelected && (
                  <span
                    className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-white"
                    style={{ backgroundColor: 'var(--booking-primary)' }}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
              {svc.category_name && (
                <p className="text-xs font-medium" style={{ color: 'var(--booking-text-secondary)' }}>
                  {svc.category_name}
                </p>
              )}
              {svc.description && (
                <p className="text-sm leading-relaxed pt-1" style={{ color: 'var(--booking-text-secondary)' }}>
                  {svc.description}
                </p>
              )}
            </div>

            <div
              className="flex items-center justify-between pt-3 border-t text-sm"
              style={{ borderColor: 'var(--booking-border)' }}
            >
              <span className="inline-flex items-center gap-1.5 booking-tabular" style={{ color: 'var(--booking-text-secondary)' }}>
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{svc.duration_minutes} min</span>
              </span>
              <span className="font-semibold booking-tabular" style={{ color: 'var(--booking-text)' }}>
                {svc.price_minor_units > 0
                  ? formatCurrency(svc.price_minor_units, svc.currency || regional.currency, regional.locale)
                  : 'Free'}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
