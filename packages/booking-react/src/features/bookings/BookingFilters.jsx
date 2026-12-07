import React from 'react';
import { Search, RotateCcw } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';

export function BookingFilters({ filters, onChange, onReset, services = [], resources = [] }) {
  const { config, labels } = useBookingContext();
  const statuses = Object.entries(config.statuses || {});

  return (
    <div className="booking-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
      <div className="lg:col-span-2 flex flex-col gap-1">
        <label htmlFor="bk-search" className="text-xs font-medium" style={{ color: 'var(--booking-text-secondary)' }}>
          Search Reference or {labels.customer}
        </label>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--booking-text-secondary)' }} />
          <input
            id="bk-search"
            type="search"
            placeholder="BK-2026-... or name/email"
            value={filters.search || ''}
            onChange={(e) => onChange('search', e.target.value)}
            className="booking-input w-full pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="bk-status" className="text-xs font-medium" style={{ color: 'var(--booking-text-secondary)' }}>
          Status
        </label>
        <select
          id="bk-status"
          value={filters.status || ''}
          onChange={(e) => onChange('status', e.target.value)}
          className="booking-input px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          {statuses.map(([key, meta]) => (
            <option key={key} value={key}>{meta.label}</option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="bk-service" className="text-xs font-medium" style={{ color: 'var(--booking-text-secondary)' }}>
          {labels.service}
        </label>
        <select
          id="bk-service"
          value={filters.serviceId || ''}
          onChange={(e) => onChange('serviceId', e.target.value)}
          className="booking-input px-3 py-2 text-sm"
        >
          <option value="">All {labels.services}</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="bk-resource" className="text-xs font-medium" style={{ color: 'var(--booking-text-secondary)' }}>
          {labels.resource}
        </label>
        <select
          id="bk-resource"
          value={filters.resourceId || ''}
          onChange={(e) => onChange('resourceId', e.target.value)}
          className="booking-input px-3 py-2 text-sm"
        >
          <option value="">All {labels.resources}</option>
          {resources.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <select
          aria-label="Timeframe"
          value={filters.scope || ''}
          onChange={(e) => onChange('scope', e.target.value)}
          className="booking-input px-3 py-2 text-sm flex-1"
        >
          <option value="">All Dates</option>
          <option value="upcoming">Upcoming</option>
          <option value="previous">Previous</option>
        </select>
        <button
          type="button"
          onClick={onReset}
          title="Reset filters"
          className="booking-btn-secondary px-3 py-2 inline-flex items-center justify-center"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
