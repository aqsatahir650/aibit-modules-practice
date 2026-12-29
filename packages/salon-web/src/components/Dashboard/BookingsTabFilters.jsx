import React from 'react'
import { Clock, ArrowUp, ArrowDown } from 'lucide-react'

export default function BookingsTabFilters({
  bookingFilter,
  setBookingFilter,
  upcomingCount,
  completedCount,
  cancelledCount,
  missedCount,
  sortBy = 'latest',
  setSortBy,
}) {
  // "Latest booked" is Upcoming-only — other tabs only get date ASC/DESC.
  const sortOptions = [
    ...(bookingFilter === 'upcoming'
      ? [{ id: 'latest', label: 'Latest booked', icon: Clock }]
      : []),
    { id: 'date_asc', label: 'Date ASC', icon: ArrowUp },
    { id: 'date_desc', label: 'Date DESC', icon: ArrowDown },
  ]

  return (
    <div className="mb-4">
      <div className="flex gap-2 px-4 border-b border-gray-200 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setBookingFilter('upcoming')}
          className={`px-3 py-2 text-sm font-semibold transition relative whitespace-nowrap ${
            bookingFilter === 'upcoming'
              ? 'brand-tab-active text-primary border-b-2 border-primary'
              : 'text-gray-600 hover:text-primary'
          }`}
        >
          Upcoming
          {upcomingCount > 0 && (
            <span className="ml-1.5 bg-secondary text-white text-xs rounded-full px-1.5 py-0.5">
              {upcomingCount}
            </span>
          )}
        </button>
        
        <button
          onClick={() => setBookingFilter('completed')}
          className={`px-3 py-2 text-sm font-semibold transition relative whitespace-nowrap ${
            bookingFilter === 'completed'
              ? 'brand-tab-active text-primary border-b-2 border-primary'
              : 'text-gray-600 hover:text-primary'
          }`}
        >
          Completed
          {completedCount > 0 && (
            <span className="ml-1.5 bg-secondary text-white text-xs rounded-full px-1.5 py-0.5">
              {completedCount}
            </span>
          )}
        </button>
        
        <button
          onClick={() => setBookingFilter('cancelled')}
          className={`px-3 py-2 text-sm font-semibold transition relative whitespace-nowrap ${
            bookingFilter === 'cancelled'
              ? 'brand-tab-active text-primary border-b-2 border-primary'
              : 'text-gray-600 hover:text-primary'
          }`}
        >
          Cancelled
          {cancelledCount > 0 && (
            <span className="ml-1.5 bg-secondary text-white text-xs rounded-full px-1.5 py-0.5">
              {cancelledCount}
            </span>
          )}
        </button>
        
        <button
          onClick={() => setBookingFilter('missed')}
          className={`px-3 py-2 text-sm font-semibold transition relative whitespace-nowrap ${
            bookingFilter === 'missed'
              ? 'brand-tab-active text-primary border-b-2 border-primary'
              : 'text-gray-600 hover:text-primary'
          }`}
        >
          Missed
          {missedCount > 0 && (
            <span className="ml-1.5 bg-secondary text-white text-xs rounded-full px-1.5 py-0.5">
              {missedCount}
            </span>
          )}
        </button>
      </div>

      {setSortBy && (
        <div className="flex items-center gap-2.5 px-4 pt-3.5 pb-1 overflow-x-auto scrollbar-none">
          {sortOptions.map((opt) => {
            const Icon = opt.icon
            const isActive = sortBy === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs sm:text-sm transition-all whitespace-nowrap border ${
                  isActive
                    ? 'border-primary bg-primary/10 text-primary font-semibold shadow-xs'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 font-medium'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isActive ? 'text-primary' : 'text-slate-600'}`} />
                <span>{opt.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

