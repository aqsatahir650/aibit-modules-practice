import React from 'react'

/**
 * Clean, structured display for appointment conflict modal alerts.
 * Shows exact existing appointment vs requested conflicting slot.
 */
export default function AppointmentConflictModalContent({ existing, requested, note }) {
  return (
    <div className="space-y-3.5 my-1 text-left w-full">
      <p className="text-sm text-gray-600 text-center leading-relaxed">
        {note || 'You have an existing appointment that conflicts with your selected time slot.'}
      </p>

      {/* Existing Appointment Card */}
      {existing && (
        <div className="bg-amber-50/90 border border-amber-200/90 rounded-xl p-3.5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-amber-200/70">
            <div className="flex items-center gap-1.5 text-amber-900 font-semibold text-xs uppercase tracking-wider">
              <i className="fas fa-calendar-check text-amber-600"></i>
              <span>Your Existing Appointment</span>
            </div>
            {existing.status && (
              <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900">
                {existing.status}
              </span>
            )}
          </div>

          {existing.services && (
            <div className="text-sm font-bold text-gray-900 mb-1.5">
              {existing.services}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-700">
            <div className="flex items-center gap-1.5">
              <span className="text-gray-400">📅</span>
              <span><strong>Date:</strong> {existing.formattedDate || existing.date}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-gray-400">⏰</span>
              <span><strong>Time:</strong> {existing.time || 'Scheduled slot'}</span>
            </div>
            {existing.specialist && (
              <div className="flex items-center gap-1.5">
                <span className="text-gray-400">👤</span>
                <span><strong>Specialist:</strong> {existing.specialist}</span>
              </div>
            )}
            {existing.salon && (
              <div className="flex items-center gap-1.5">
                <span className="text-gray-400">📍</span>
                <span className="truncate"><strong>Branch:</strong> {existing.salon}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Conflicting Requested Slot Card */}
      {requested && (
        <div className="bg-rose-50/90 border border-rose-200/90 rounded-xl p-3.5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-2 pb-1.5 border-b border-rose-200/70">
            <div className="flex items-center gap-1.5 text-rose-900 font-semibold text-xs uppercase tracking-wider">
              <i className="fas fa-exclamation-circle text-rose-600"></i>
              <span>Conflicting Booking {requested.dayLabel ? `(${requested.dayLabel})` : ''}</span>
            </div>
            <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-rose-200/80 text-rose-900">
              Overlap
            </span>
          </div>

          {requested.services && (
            <div className="text-sm font-bold text-gray-900 mb-1.5">
              {requested.services}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-700">
            <div className="flex items-center gap-1.5">
              <span className="text-gray-400">📅</span>
              <span><strong>Date:</strong> {requested.formattedDate || requested.date}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-gray-400">⏰</span>
              <span><strong>Time:</strong> {requested.time || 'Selected slot'}</span>
            </div>
            {requested.specialist && (
              <div className="flex items-center gap-1.5">
                <span className="text-gray-400">👤</span>
                <span><strong>Specialist:</strong> {requested.specialist}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <p className="text-xs text-gray-500 text-center pt-0.5">
        Please select a different date or time slot to complete your booking.
      </p>
    </div>
  )
}
