import React from 'react'

/**
 * Placeholder grid shown while time slots load (e.g. after date change).
 */
const TimeSlotsSkeleton = ({ className = '' }) => (
  <div
    className={`border border-gray-200 rounded-lg p-2 flex-1 min-h-0 overflow-hidden ${className}`}
    aria-busy="true"
    aria-label="Loading time slots"
  >
    <div className="p-2 space-y-3">
      <div className="h-3.5 w-16 bg-gray-200 rounded animate-pulse" />
      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={`am-${i}`}
            className="h-10 sm:h-11 rounded-lg bg-gray-200 animate-pulse"
            style={{ animationDelay: `${i * 40}ms` }}
          />
        ))}
      </div>
      <div className="h-3.5 w-20 bg-gray-200 rounded animate-pulse mt-1" />
      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={`pm-${i}`}
            className="h-10 sm:h-11 rounded-lg bg-gray-200 animate-pulse"
            style={{ animationDelay: `${(i + 8) * 40}ms` }}
          />
        ))}
      </div>
    </div>
  </div>
)

export default TimeSlotsSkeleton
