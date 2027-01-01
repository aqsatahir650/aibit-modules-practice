import React from 'react'
import Calendar from '../../Calendar'
import TimeSlotsSkeleton from '../../TimeSlotsSkeleton'

export default function TeamStep3DateTime({
  step,
  rescheduleMode,
  rescheduleChoice,
  canUseBooking,
  onLoginTrigger,
  booking,
  setBooking,
  calendarDisabledDates,
  setAlert,
  calendarMinDate,
  calendarMaxDate,
  dealRescheduleConstraints,
  selectedTimePeriod,
  setSelectedTimePeriod,
  loadingSlots,
  groupedTimeSlots,
  checkBookingConflict,
  timeSlotsRef,
}) {
  return (
    <>
          {((step === 3 && !rescheduleMode) || (rescheduleMode && step === 1 && rescheduleChoice === 'datetime') || (rescheduleMode && step === 2 && rescheduleChoice === 'professional')) && (
            <div className="flex flex-col min-h-0">
              <h3 className="text-lg sm:text-xl font-bold mb-2 flex-shrink-0">
                Select Date & Time
              </h3>
              
              {/* Show message if user is not logged in (skip in campaign demo) */}
              {!canUseBooking && (
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-2 sm:p-3 mb-3 flex-shrink-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start">
                      <div className="flex-shrink-0 mt-0.5">
                        <i className="fas fa-exclamation-circle text-yellow-600 text-sm sm:text-base"></i>
                      </div>
                      <div className="ml-2 flex-1">
                        <h4 className="text-xs sm:text-sm font-semibold text-yellow-800 mb-0.5">
                          Login Required
                        </h4>
                        <p className="text-xs sm:text-sm text-yellow-700">
                          To see available time slots, please login first.
                        </p>
                      </div>
                    </div>
                    {onLoginTrigger && (
                      <button
                        onClick={onLoginTrigger}
                        className="flex-shrink-0 text-xs font-bold text-yellow-900 bg-yellow-100 hover:bg-yellow-200 px-3 py-1.5 rounded-md transition duration-200"
                      >
                        Login Now
                      </button>
                    )}
                  </div>
                </div>
              )}
              
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                <div className="flex-shrink-0">
                  <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-2">
                    Choose Date
                  </label>
                  <Calendar
                    selectedDate={booking.date}
                    onDateSelect={(date) => {
                      const key = String(date || '').slice(0, 10)
                      if (calendarDisabledDates.includes(key)) {
                        setAlert({
                          show: true,
                          type: 'warning',
                          title: 'Date unavailable',
                          message: 'That date is already used by another day of this package. Pick a different date.',
                        })
                        return
                      }
                      if (calendarMinDate && key && key < calendarMinDate) {
                        setAlert({
                          show: true,
                          type: 'warning',
                          title: 'Choose a later date',
                          message: dealRescheduleConstraints?.previousDate
                            ? `Day ${dealRescheduleConstraints.dayNumber} must be after Day ${dealRescheduleConstraints.dayNumber - 1} (${dealRescheduleConstraints.previousDate}).`
                            : 'Please choose a date on or after today.',
                        })
                        return
                      }
                      if (calendarMaxDate && key && key > calendarMaxDate) {
                        setAlert({
                          show: true,
                          type: 'warning',
                          title: 'Choose an earlier date',
                          message: dealRescheduleConstraints?.nextDate
                            ? `Day ${dealRescheduleConstraints.dayNumber} must be before Day ${dealRescheduleConstraints.dayNumber + 1} (${dealRescheduleConstraints.nextDate}).`
                            : 'Please choose an earlier date to keep your package days in order.',
                        })
                        return
                      }
                      setBooking({ ...booking, date, time: null })
                      setSelectedTimePeriod(null) // Reset filter when date changes — user must pick a time for the new date
                    }}
                    minDate={calendarMinDate}
                    maxDate={calendarMaxDate}
                    disabledDates={calendarDisabledDates}
                  />
                  {dealRescheduleConstraints && (
                    <p className="text-[11px] text-gray-500 mt-2 leading-snug">
                      Package Day {dealRescheduleConstraints.dayNumber}
                      {dealRescheduleConstraints.totalDays
                        ? ` of ${dealRescheduleConstraints.totalDays}`
                        : ''}
                      {dealRescheduleConstraints.previousDate
                        ? ` · after ${dealRescheduleConstraints.previousDate}`
                        : ''}
                      {' · other visit dates unavailable'}
                    </p>
                  )}
                </div>
                
                <div className="flex flex-col min-h-0">
                  <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-2 flex-shrink-0">
                    Choose Time
                  </label>
                  
                  {/* Time Period Filter Buttons — keep while reloading */}
                  <div className="flex gap-2 mb-2 flex-shrink-0 h-9 items-center">
                    {canUseBooking && groupedTimeSlots.length > 0 && (
                      <>
                      {groupedTimeSlots.some(s => s.title === 'Morning') && (
                        <button
                          type="button"
                          disabled={loadingSlots}
                          onClick={() => setSelectedTimePeriod(selectedTimePeriod === 'Morning' ? null : 'Morning')}
                          className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition ${
                            selectedTimePeriod === 'Morning'
                              ? 'bg-secondary text-white'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          Morning
                        </button>
                      )}
                      {groupedTimeSlots.some(s => s.title === 'Afternoon') && (
                        <button
                          type="button"
                          disabled={loadingSlots}
                          onClick={() => setSelectedTimePeriod(selectedTimePeriod === 'Afternoon' ? null : 'Afternoon')}
                          className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition ${
                            selectedTimePeriod === 'Afternoon'
                              ? 'bg-secondary text-white'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          Afternoon
                        </button>
                      )}
                      {groupedTimeSlots.some(s => s.title === 'Evening') && (
                        <button
                          type="button"
                          disabled={loadingSlots}
                          onClick={() => setSelectedTimePeriod(selectedTimePeriod === 'Evening' ? null : 'Evening')}
                          className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition ${
                            selectedTimePeriod === 'Evening'
                              ? 'bg-secondary text-white'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          Evening
                        </button>
                      )}
                      </>
                    )}
                  </div>
                  
                  <div
                    className="relative shrink-0 w-full overflow-hidden rounded-lg border border-gray-200 bg-white"
                    style={{ height: 280 }}
                  >
                    {loadingSlots && (
                      <div className="absolute inset-0 z-10 bg-white/80">
                        <TimeSlotsSkeleton className="h-full border-0 rounded-none" />
                      </div>
                    )}
                  {!canUseBooking ? (
                    <div className="h-full flex flex-col items-center justify-center bg-gray-50 p-4">
                      <i className="fas fa-lock text-3xl text-gray-300 mb-2"></i>
                      <p className="text-gray-600 font-semibold mb-1 text-xs sm:text-sm">Login Required</p>
                      <p className="text-gray-500 text-xs mb-3">Please login to see available time slots</p>
                      {onLoginTrigger && (
                        <button
                          onClick={onLoginTrigger}
                          className="brand-btn text-xs font-bold uppercase tracking-wider px-4 py-2 rounded-lg transition duration-200 shadow-sm"
                        >
                          Sign In
                        </button>
                      )}
                    </div>
                  ) : groupedTimeSlots.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center bg-gray-50 p-4">
                      <i className="far fa-clock text-3xl text-gray-300 mb-2"></i>
                      <p className="text-gray-600 font-semibold mb-1 text-xs sm:text-sm">No available slots for this date</p>
                      <p className="text-gray-500 text-xs">Please try selecting another date</p>
                    </div>
                  ) : (
                    <div
                      className="h-full overflow-y-auto overscroll-contain touch-pan-y p-2"
                      style={{ WebkitOverflowScrolling: 'touch' }}
                      onWheel={(e) => e.stopPropagation()}
                      ref={timeSlotsRef}
                    >
                      <div className="p-2">
                        {groupedTimeSlots
                          .filter(section => selectedTimePeriod === null || section.title === selectedTimePeriod)
                          .map((section, sectionIndex) => (
                          <div key={sectionIndex} data-section={sectionIndex} className="mb-2">
                            <div className="px-1 py-1 mb-1">
                              <h4 className="font-bold text-gray-900 capitalize text-xs sm:text-sm">{section.title}</h4>
                            </div>
                            <div className="grid grid-cols-2 gap-2 px-1">
                            {section.data.map((time, index) => {
                              const startLabel = time.slotStart || time.slot?.split(' - ')?.[0] || time.slot
                              const endLabel = time.slotEnd || time.slot?.split(' - ')?.[1] || ''
                              return (
                                <button
                                  key={`${section.title}-${index}`}
                                  onClick={() => {
                                    if (!time.available || time.disabled || time.booked) return
                                    if (checkBookingConflict(booking.date, time.slot)) return
                                    setBooking({ ...booking, time })
                                  }}
                                  disabled={!time.available || !!time.disabled || !!time.booked || loadingSlots}
                                  className={`flex items-center justify-center gap-1 py-2.5 px-2 rounded-lg transition text-xs sm:text-sm font-semibold disabled:cursor-not-allowed border whitespace-nowrap ${
                                    !time.available || time.disabled || time.booked
                                      ? 'bg-gray-200 text-gray-400 border-gray-300 cursor-not-allowed'
                                      : booking.time?.slot === time.slot
                                        ? 'bg-secondary text-white border-secondary'
                                        : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300'
                                  }`}
                                  title={time.slot}
                                >
                                  <span className="shrink-0">{startLabel}</span>
                                  {endLabel ? (
                                    <>
                                      <span className={`shrink-0 ${booking.time?.slot === time.slot ? 'text-white/80' : 'text-gray-500'}`}>-</span>
                                      <span className="shrink-0">{endLabel}</span>
                                    </>
                                  ) : null}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                      </div>
                    </div>
                  )}
                  </div>
                </div>
              </div>
            </div>
          )}
          
    </>
  )
}
