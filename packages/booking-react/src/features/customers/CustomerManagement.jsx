import React from 'react';
import { Search } from 'lucide-react';
import { useBookingContext } from '../../core/context/BookingContext.jsx';
import { formatDateInZone } from '../../core/localization/formatters.js';
import { EmptyState, SkeletonList } from '../../shared/components/Primitives.jsx';
import { useCustomers } from '../../shared/hooks/useBookingHooks.js';

export function CustomerManagement() {
  const { labels, regional } = useBookingContext();
  const { customers, loading, search, setSearch } = useCustomers();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">{labels.customers}</h2>
          <p className="text-sm" style={{ color: 'var(--booking-text-secondary)' }}>
            Directory of {labels.customers?.toLowerCase()} and their booking activity.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--booking-text-secondary)' }} />
          <input
            type="search"
            placeholder={`Search ${labels.customers?.toLowerCase()}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="booking-input w-full pl-9 pr-3 py-2 text-sm"
          />
        </div>
      </div>

      {loading ? (
        <SkeletonList rows={4} />
      ) : customers.length === 0 ? (
        <EmptyState title={`No ${labels.customers?.toLowerCase()} found`} description="Customers appear here automatically when bookings are submitted." />
      ) : (
        <div className="booking-card overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">Phone</th>
                <th className="py-3 px-4 font-medium text-right">{labels.bookings}</th>
                <th className="py-3 px-4 font-medium">Last Activity</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--booking-border)' }}>
                  <td className="py-3 px-4 font-medium">{c.full_name}</td>
                  <td className="py-3 px-4 text-xs">{c.email}</td>
                  <td className="py-3 px-4 booking-tabular text-xs">{c.phone || '—'}</td>
                  <td className="py-3 px-4 text-right booking-tabular font-medium">{c.total_bookings || 0}</td>
                  <td className="py-3 px-4 booking-tabular text-xs" style={{ color: 'var(--booking-text-secondary)' }}>
                    {c.last_booking_at ? formatDateInZone(c.last_booking_at, regional) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
