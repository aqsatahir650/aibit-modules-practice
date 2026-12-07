import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatTimeInZone } from '../../core/localization/formatters.js';
import { EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useBookingCalendar, useResources, useServices } from '../../shared/hooks/useBookingHooks.js';
import { BookingDetails } from '../bookings/BookingDetails.jsx';

export function BookingCalendar({ renderEvent = null, onSelectBooking = null }) {
  const { config, labels, regional, isFeatureEnabled } = useBookingContext();
  const cal = useBookingCalendar();
  const { services } = useServices();
  const { resources } = useResources();
  const [selectedBooking, setSelectedBooking] = useState(null);

  if (!isFeatureEnabled('calendarView')) {
    return <EmptyState title="Calendar Disabled" description="Enable calendarView in booking.config.json to use the interactive calendar." />;
  }

  const days = [];
  if (cal.view === 'day') {
    days.push(new Date(cal.dateRange.startDateObj));
  } else if (cal.view === 'week' || cal.view === 'resource') {
    for (let i = 0; i < 7; i++) {
      const d = new Date(cal.dateRange.startDateObj);
      d.setDate(d.getDate() + i);
      days.push(d);
    }
  } else {
    const first = new Date(cal.dateRange.startDateObj);
    const last = new Date(cal.dateRange.endDateObj);
    for (let d = new Date(first); d <= last; d.setDate(d.getDate() + 1)) {
      days.push(new Date(d));
    }
  }

  const handleOpenBooking = (b) => {
    if (typeof onSelectBooking === 'function') {
      onSelectBooking(b);
    } else {
      setSelectedBooking(b);
    }
  };

  const renderEventCard = (b) => {
    if (typeof renderEvent === 'function') {
      return renderEvent(b, () => handleOpenBooking(b));
    }
    const statusColor = config.statuses?.[b.status]?.color || 'var(--booking-primary)';
    return (
      <button
        key={b.id}
        type="button"
        onClick={() => handleOpenBooking(b)}
        className="w-full text-left px-2.5 py-1.5 text-xs border transition-opacity hover:opacity-90"
        style={{
          backgroundColor: 'var(--booking-surface)',
          borderColor: statusColor,
          borderRadius: 'var(--booking-calendar-event-radius)',
          color: 'var(--booking-text)',
        }}
      >
        <div className="font-semibold truncate">{b.service_name}</div>
        <div className="booking-tabular opacity-80 truncate">
          {formatTimeInZone(b.start_at, regional)} · {b.customer_name}
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => cal.navigate('prev')} className="booking-btn-secondary px-2.5 py-2" aria-label="Previous">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => cal.setAnchorDate(new Date())} className="booking-btn-secondary px-3 py-2 text-xs font-medium">
            Today
          </button>
          <button type="button" onClick={() => cal.navigate('next')} className="booking-btn-secondary px-2.5 py-2" aria-label="Next">
            <ChevronRight className="w-4 h-4" />
          </button>
          <h2 className="text-base font-semibold ml-2 booking-tabular">
            {cal.dateRange.fromDate} – {cal.dateRange.toDate}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={`Filter by ${labels.service}`}
            value={cal.serviceFilter}
            onChange={(e) => cal.setServiceFilter(e.target.value)}
            className="booking-input px-3 py-1.5 text-xs"
          >
            <option value="">All {labels.services}</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select
            aria-label={`Filter by ${labels.resource}`}
            value={cal.resourceFilter}
            onChange={(e) => cal.setResourceFilter(e.target.value)}
            className="booking-input px-3 py-1.5 text-xs"
          >
            <option value="">All {labels.resources}</option>
            {resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <div className="flex items-center gap-1 p-1 border" style={{ borderColor: 'var(--booking-border)', borderRadius: 'var(--booking-button-radius)', backgroundColor: 'var(--booking-surface-muted)' }}>
            {['day', 'week', 'month', 'resource'].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => cal.setView(v)}
                className="px-2.5 py-1 text-xs font-medium capitalize transition-colors"
                style={{
                  borderRadius: 'calc(var(--booking-button-radius) - 2px)',
                  backgroundColor: cal.view === v ? 'var(--booking-surface)' : 'transparent',
                  color: cal.view === v ? 'var(--booking-text)' : 'var(--booking-text-secondary)',
                }}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {cal.loading ? (
        <SkeletonList rows={5} />
      ) : cal.view === 'resource' ? (
        <div className="booking-card overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 text-left font-medium w-44">{labels.resource}</th>
                {days.map((d) => (
                  <th key={d.toISOString()} className="py-3 px-3 text-left font-medium booking-tabular text-xs">
                    {d.toLocaleDateString(regional.locale || 'en', { weekday: 'short', day: 'numeric' })}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {resources.map((res) => (
                <tr key={res.id} className="border-b last:border-b-0 align-top" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4 font-medium">{res.name}</td>
                  {days.map((d) => {
                    const key = d.toISOString().slice(0, 10);
                    const cellBookings = cal.bookings.filter(
                      (b) => Number(b.resource_id) === Number(res.id) && b.start_at.slice(0, 10) === key
                    );
                    return (
                      <td key={key} className="py-2 px-2 space-y-1.5 min-w-[130px]">
                        {cellBookings.map(renderEventCard)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className={`grid gap-3 ${
            cal.view === 'day'
              ? 'grid-cols-1'
              : cal.view === 'month'
                ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-7'
                : 'grid-cols-1 sm:grid-cols-3 lg:grid-cols-7'
          }`}
        >
          {days.map((d) => {
            const key = d.toISOString().slice(0, 10);
            const dayBookings = cal.bookings.filter((b) => b.start_at.slice(0, 10) === key);
            return (
              <div
                key={key}
                className="booking-card p-3 min-h-[140px] flex flex-col gap-2"
              >
                <div className="flex items-center justify-between text-xs font-semibold pb-1.5 border-b" style={{ borderColor: 'var(--booking-border)' }}>
                  <span>{d.toLocaleDateString(regional.locale || 'en', { weekday: 'short' })}</span>
                  <span className="booking-tabular" style={{ color: 'var(--booking-text-secondary)' }}>
                    {d.toLocaleDateString(regional.locale || 'en', { day: 'numeric', month: 'short' })}
                  </span>
                </div>
                <div className="space-y-1.5 flex-1">
                  {dayBookings.length === 0 ? (
                    <p className="text-xs opacity-50 pt-2">Open</p>
                  ) : (
                    dayBookings.map(renderEventCard)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BookingDetails
        booking={selectedBooking}
        open={Boolean(selectedBooking)}
        onClose={() => setSelectedBooking(null)}
        isAdmin
        onStatusChange={(id, status) => cal.updateStatus(id, status).then(() => setSelectedBooking(null))}
      />
    </div>
  );
}
