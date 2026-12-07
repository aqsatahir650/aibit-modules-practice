import React from 'react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatCurrency, formatTimeStr } from '../../core/localization/formatters.js';

export function BookingSummary({
  service,
  resource,
  date,
  slot,
  customer,
  customFields = [],
  customValues = {},
}) {
  const { labels, regional, components } = useBookingContext();

  if (components?.BookingSummary) {
    const CustomSummary = components.BookingSummary;
    return (
      <CustomSummary
        service={service}
        resource={resource}
        date={date}
        slot={slot}
        customer={customer}
        customFields={customFields}
        customValues={customValues}
      />
    );
  }

  return (
    <div className="booking-card p-5 space-y-4">
      <h3 className="text-base font-semibold border-b pb-3" style={{ borderColor: 'var(--booking-border)' }}>
        {labels.booking} Summary
      </h3>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{labels.service}</dt>
          <dd className="font-medium mt-0.5">{service?.name || '—'}</dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{labels.resource}</dt>
          <dd className="font-medium mt-0.5">{slot?.resourceName || resource?.name || 'Any Available'}</dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>Date & Time</dt>
          <dd className="font-medium booking-tabular mt-0.5">
            {date || '—'}{slot ? ` · ${formatTimeStr(slot.startTime, regional.timeFormat)} – ${formatTimeStr(slot.endTime, regional.timeFormat)}` : ''}
          </dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>Duration & Fee</dt>
          <dd className="font-medium booking-tabular mt-0.5">
            {service?.duration_minutes ? `${service.duration_minutes} min` : '—'}
            {service?.price_minor_units > 0
              ? ` · ${formatCurrency(service.price_minor_units, service.currency || regional.currency, regional.locale)}`
              : ' · Free'}
          </dd>
        </div>
        <div>
          <dt className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{labels.customer}</dt>
          <dd className="font-medium mt-0.5">{customer?.full_name || '—'}</dd>
          <dd className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{customer?.email || ''}</dd>
        </div>
      </dl>

      {customFields.some((f) => customValues[f.field_key]) && (
        <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--booking-border)' }}>
          <p className="text-xs font-medium" style={{ color: 'var(--booking-text-secondary)' }}>Additional Details</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-sm">
            {customFields.map((f) => {
              const v = customValues[f.field_key];
              if (!v && v !== false) return null;
              return (
                <div key={f.field_key}>
                  <span className="text-xs" style={{ color: 'var(--booking-text-secondary)' }}>{f.label}: </span>
                  <span className="font-medium">{Array.isArray(v) ? v.join(', ') : String(v)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
