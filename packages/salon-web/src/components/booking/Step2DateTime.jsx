import React from 'react'
import Calendar from '../Calendar'
import TimeSlotsSkeleton from '../TimeSlotsSkeleton'
import { slotSelectionMatches as defaultSlotSelectionMatches } from '../ServiceBookingModal/serviceBookingTimeSlotHelpers'
import AvailabilityEmptyState from './AvailabilityEmptyState'

/**
 * Step 2: Date & Time selection.
 * Purely presentational — all state, handlers, and scheduling logic
 * are passed from ServiceBookingModal via props.
 */
const Step2DateTime = ({
  booking,
  setBooking,
  // Scheduling mode
  perServiceAllowed,
  isPerServiceMode,
  requireSameDateForPerService = false,
  SCHEDULING_MODE_CONTINUOUS,
  SCHEDULING_MODE_PER_SERVICE,
  // Active scheduling state
  activeServiceScheduleKey,
  setActiveServiceScheduleKey,
  activeSchedulingDay,
  setActiveSchedulingDay,
  selectedTimePeriod,
  setSelectedTimePeriod,
  // Slots
  groupedTimeSlots,
  loadingSlots,
  availabilityDiagnostics = null,
  onChangeProfessional = null,
  onSelectFittingService = null,
  categories = [],
  formatPriceDisplay = null,
  // User state
  canUseBooking,
  onLoginTrigger,
  // Business context
  salonId,
  businessHours,
  specialists,
  onSplitStatusChange,
  onOpenSplitPlanner,
  // Imported helpers (passed from parent to avoid re-importing)
  serviceScheduleKey,
  serviceDayNumber,
  normalizeTimeSelection,
  parseServiceScheduleDuration,
  resolveBookingProfessionalName,
  resolveBookingProfessionalId,
  serviceWantsAnyProfessional,
  toIsoDateKey,
  getTodayIso,
  getDealSequenceMinDate,
  getDealSequenceMaxDate,
  evaluateDurationOverflow,
  sumServicesDurationMinutes,
  getRepresentativeOpenMinutes,
  getOpenMinutesForDate,
  formatDurationHoursLabel,
  getOfferBookingWindow,
  areAllServicesTimed,
  earliestSelectionStart,
  addMinutesHHMM,
  validatePerServiceSelections,
  clearInvalidLaterDealDays,
  // Local handlers from parent
  applyDurationSplitForDate,
  collapseDurationSplitToSingleDay,
  applyMultiDayDateSelection,
  clearMultiDayDateAndTime,
  onPendingOneDayPrompt,
  dismissAlert,
  setAlert,
  checkBookingConflict,
  hasPerServiceConflict,
  getProfessionalsForService,
  slotSelectionMatches = defaultSlotSelectionMatches,
}) => {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-base sm:text-lg font-bold flex-shrink-0">
        Select Date & Time
      </h3>

      {perServiceAllowed && (
        <div className="flex flex-shrink-0 rounded-[10px] bg-gray-100 p-0.5">
          <button
            type="button"
            onClick={() =>
              setBooking({
                ...booking,
                schedulingMode: SCHEDULING_MODE_CONTINUOUS,
                serviceTimeSelections: {},
              })
            }
            className={`flex-1 py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
              !isPerServiceMode
                ? 'brand-btn shadow-sm'
                : 'bg-transparent text-gray-600 hover:text-gray-800'
            }`}
          >
            Together
          </button>
          <button
            type="button"
            onClick={() => {
              const first = (booking.services || [])[0]
              const firstKey = first ? serviceScheduleKey(first, 0) : null
              setActiveServiceScheduleKey(firstKey)
              setBooking({
                ...booking,
                schedulingMode: SCHEDULING_MODE_PER_SERVICE,
                time: null,
                serviceTimeSelections: {},
                daySelections: (booking.daySelections || []).map((sel) => ({
                  ...sel,
                  time: null,
                })),
              })
            }}
            className={`flex-1 py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
              isPerServiceMode
                ? 'brand-btn shadow-sm'
                : 'bg-transparent text-gray-600 hover:text-gray-800'
            }`}
          >
            By service
          </button>
        </div>
      )}

      {isPerServiceMode && (
        <div className="flex-shrink-0">
          <p className="text-[11px] sm:text-xs text-gray-500 mb-1.5">
            {requireSameDateForPerService
              ? 'Pick a time for each service on the same date. Gaps between services are allowed.'
              : 'Pick a date and time for each service. Services can be scheduled on the same or different dates.'}
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1 -mx-0.5 px-0.5">
            {(booking.services || []).map((service, index) => {
              if (
                booking.deal?.total_days > 1 &&
                serviceDayNumber(service) !== Number(activeSchedulingDay)
              ) {
                return null
              }
              const key = serviceScheduleKey(service, index)
              const sel = booking.serviceTimeSelections?.[key]
              const norm = normalizeTimeSelection(sel, parseServiceScheduleDuration(service))
              const isActive = key === activeServiceScheduleKey
              const proName = resolveBookingProfessionalName(service)
              const hasTime = !!norm?.start
              const svcDate = sel?.date || (booking.deal?.total_days > 1 ? null : booking.date)
              let dateLabel = ''
              if (svcDate) {
                try {
                  const [y, m, d] = String(svcDate).split('T')[0].split('-').map(Number)
                  if (y && m && d) {
                    dateLabel = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                  }
                } catch {
                  dateLabel = ''
                }
              }
              let statusLabel = 'Select date & time'
              if (hasTime && dateLabel) {
                statusLabel = `${dateLabel} • ${norm.slot || norm.start}`
              } else if (hasTime) {
                statusLabel = norm.slot || norm.start
              } else if (dateLabel) {
                statusLabel = `${dateLabel} • Select time`
              }
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveServiceScheduleKey(key)}
                  className={`flex-shrink-0 text-left min-w-[130px] max-w-[200px] px-3 py-2 rounded-[10px] border-[1.5px] transition ${
                    isActive
                      ? 'border-primary bg-primary/10 shadow-sm'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  <div
                    className={`text-xs sm:text-sm font-bold truncate ${
                      isActive ? 'text-primary' : 'text-gray-800'
                    }`}
                  >
                    {service.name}
                  </div>
                  <div className="text-[10px] sm:text-[11px] text-gray-500 truncate mt-0.5">
                    {proName}
                  </div>
                  <div
                    className={`text-[10px] sm:text-[11px] font-semibold mt-1 truncate ${
                      hasTime ? 'text-emerald-600' : 'text-amber-600'
                    }`}
                  >
                    {statusLabel}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      
      {/* Day selection tabs for multi-day offers */}
      {booking.deal?.total_days > 1 && (
        <div className="flex gap-2 flex-shrink-0">
          {Array.from({ length: booking.deal.total_days }).map((_, i) => {
            const dNum = i + 1;
            const focusDay = Number(booking.cartEditFocusDayNumber)
            // Package cascade (Day 1 moved past Day 2): show all days so user can finish Day 2+.
            if (
              booking.editingCartItemId &&
              booking.cartEditSingleService &&
              !booking.cartEditPackageReselect &&
              Number.isFinite(focusDay) &&
              focusDay > 0 &&
              dNum !== focusDay
            ) {
              return null
            }
            const isCompleted = booking.daySelections?.[i]?.date && booking.daySelections?.[i]?.time;
            const isActive = activeSchedulingDay === dNum;
            return (
              <button
                key={dNum}
                type="button"
                onClick={() => setActiveSchedulingDay(dNum)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                  isActive
                    ? 'brand-btn border-primary shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                }`}
              >
                <span>Day {dNum}</span>
                {isCompleted && <span className="text-emerald-500 font-bold">✓</span>}
              </button>
            );
          })}
        </div>
      )}
      
      {/* Show message if user is not logged in */}
      {!canUseBooking && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-2 sm:p-3 flex-shrink-0">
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
      
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        <div className="w-full overflow-visible">
          <label className="block text-xs sm:text-sm font-medium text-gray-700 mb-1.5">
            Choose Date {booking.deal?.total_days > 1 ? `for Day ${activeSchedulingDay}` : ''}
          </label>
          <Calendar
            selectedDate={
              booking.deal?.total_days > 1
                ? (booking.daySelections?.[activeSchedulingDay - 1]?.date || '')
                : requireSameDateForPerService
                  ? (booking.date || '')
                  : isPerServiceMode && activeServiceScheduleKey
                    ? (booking.serviceTimeSelections?.[activeServiceScheduleKey]?.date || booking.date || '')
                    : (booking.date || '')
            }
            onDateSelect={(date) => {
              const currentDate = booking.deal?.total_days > 1
                ? (booking.daySelections?.[activeSchedulingDay - 1]?.date || '')
                : requireSameDateForPerService
                  ? (booking.date || '')
                  : isPerServiceMode && activeServiceScheduleKey
                    ? (booking.serviceTimeSelections?.[activeServiceScheduleKey]?.date || booking.date || '')
                    : (booking.date || '')
              if (typeof onPendingOneDayPrompt === 'function') {
                onPendingOneDayPrompt(null)
              }
              // Tap selected date again to clear date + time
              if (currentDate && toIsoDateKey(currentDate) === toIsoDateKey(date)) {
                if (booking.deal?.total_days > 1) {
                  clearMultiDayDateAndTime(date)
                } else if (isPerServiceMode && activeServiceScheduleKey) {
                  setBooking({
                    ...booking,
                    serviceTimeSelections: {
                      ...(booking.serviceTimeSelections || {}),
                      [activeServiceScheduleKey]: {
                        ...(booking.serviceTimeSelections?.[activeServiceScheduleKey] || {}),
                        date: '',
                        slot: null,
                        start: null,
                        end: null,
                      },
                    },
                  })
                } else {
                  setBooking({
                    ...booking,
                    date: '',
                    time: null,
                    serviceTimeSelections: {},
                  })
                }
                setSelectedTimePeriod(null)
                return
              }

              if (booking.deal?.total_days > 1) {
                const dateKey = toIsoDateKey(date)
                // Only earlier days block a date. Later days with that date (or before it)
                // are cleared by applyMultiDayDateSelection — so reschedule can move forward.
                const earlierTaken = (booking.daySelections || [])
                  .slice(0, activeSchedulingDay - 1)
                  .map((sel) => toIsoDateKey(sel?.date))
                  .filter(Boolean)
                if (earlierTaken.includes(dateKey)) {
                  setAlert({
                    show: true,
                    type: 'info',
                    title: 'Date already used',
                    message: 'That date is already used by an earlier day of this package.',
                  })
                  return
                }
                const minDate = getDealSequenceMinDate(
                  booking.daySelections,
                  activeSchedulingDay,
                  booking.deal,
                )
                if (dateKey && dateKey < minDate) {
                  setAlert({
                    show: true,
                    type: 'info',
                    title: 'Choose a later date',
                    message: 'Each deal day must be after the previous day\u2019s date.',
                  })
                  return
                }
                // Duration-split: probe only when open hours could fit everything.
                // Short days (e.g. Fri 3:30–6) → no popup; stay multi-day.
                // Long day with full-cart slots → Book on one day?; without slots → silent.
                if (booking.deal?.isDurationSplit) {
                  const openMinutes = getOpenMinutesForDate(businessHours, date) || 0
                  const totalMinutes = sumServicesDurationMinutes(booking.services)
                  if (openMinutes > 0 && totalMinutes <= openMinutes) {
                    const days = Number(booking.deal.total_days) || 2
                    applyMultiDayDateSelection(date)
                    if (typeof onPendingOneDayPrompt === 'function') {
                      onPendingOneDayPrompt({
                        id: `${toIsoDateKey(date) || date}-${Date.now()}`,
                        date,
                        openMinutes,
                        totalMinutes,
                        days,
                      })
                    }
                    return
                  }
                }

                applyMultiDayDateSelection(date)
                return
              } else {
                // Match app: By service already schedules per date — skip overflow popup.
                if (
                  !isPerServiceMode &&
                  !(booking.deal?.total_days > 1)
                ) {
                  const overflow = evaluateDurationOverflow(
                    booking.services,
                    businessHours,
                    { date, existingDeal: booking.deal }
                  )
                  if (overflow?.needed) {
                    setAlert({
                      show: true,
                      type: 'confirm',
                      title: 'Book across multiple days?',
                      message: overflow.message,
                      confirmText: `Continue with ${overflow.totalDays} days`,
                      cancelText: 'Choose another date',
                      onConfirm: () => {
                        dismissAlert()
                        if (onOpenSplitPlanner) {
                          onOpenSplitPlanner(overflow.services, overflow.totalDays)
                        } else {
                          applyDurationSplitForDate(date, overflow)
                        }
                      },
                      onCancel: () => {
                        dismissAlert()
                      },
                    })
                    return
                  }
                }
                if (isPerServiceMode && activeServiceScheduleKey) {
                  const dateKey = toIsoDateKey(date)
                  const prevSelections = booking.serviceTimeSelections || {}
                  // Reschedule by-service: changing the calendar clears all service times
                  // so the whole visit moves to one new day (cannot split across dates).
                  if (requireSameDateForPerService) {
                    const hadAnyTime = Object.values(prevSelections).some(
                      (sel) => normalizeTimeSelection(sel)?.start,
                    )
                    const cleared = {}
                    ;(booking.services || []).forEach((service, index) => {
                      const key = serviceScheduleKey(service, index)
                      cleared[key] = {
                        date: dateKey || date,
                        slot: null,
                        start: null,
                        end: null,
                      }
                    })
                    setBooking({
                      ...booking,
                      date: dateKey || date,
                      time: null,
                      serviceTimeSelections: cleared,
                    })
                    if (hadAnyTime) {
                      setAlert({
                        show: true,
                        type: 'info',
                        title: 'Date changed',
                        message:
                          'All services must be on the same date. Pick times again on this date.',
                      })
                    }
                  } else {
                    setBooking({
                      ...booking,
                      date,
                      serviceTimeSelections: {
                        ...prevSelections,
                        [activeServiceScheduleKey]: {
                          ...(prevSelections[activeServiceScheduleKey] || {}),
                          date,
                          slot: null,
                          start: null,
                          end: null,
                        },
                      },
                    })
                  }
                } else {
                  setBooking({
                    ...booking,
                    date,
                    time: null,
                    serviceTimeSelections: isPerServiceMode ? {} : (booking.serviceTimeSelections || {}),
                  })
                }
              }
              setSelectedTimePeriod(null) // Reset filter when date changes
            }}
            minDate={(() => {
              const offerWindow = booking.deal ? getOfferBookingWindow(booking.deal) : null
              const offerMin = offerWindow?.minKey || getTodayIso()
              if (booking.deal?.total_days > 1) {
                const seqMin = getDealSequenceMinDate(booking.daySelections, activeSchedulingDay, booking.deal)
                return seqMin && seqMin > offerMin ? seqMin : offerMin
              }
              return offerMin
            })()}
            maxDate={(() => {
              const offerWindow = booking.deal ? getOfferBookingWindow(booking.deal) : null
              // Cart Change time (package cascade or duration-split day edit):
              // do not cap by the next day's date — only the offer window applies.
              return offerWindow?.maxKey || null
            })()}
            disabledDates={
              booking.deal?.total_days > 1
                ? (booking.daySelections || [])
                    .slice(0, activeSchedulingDay - 1)
                    .map((sel) => sel?.date)
                    .filter(Boolean)
                : []
            }
          />
        </div>
        
        <div className="flex flex-col w-full min-h-0">
          <div className="flex items-center justify-between mb-2 min-h-[1.25rem]">
            <label className="block text-xs sm:text-sm font-medium text-gray-700">
              Choose Time
              {isPerServiceMode
                ? ' for selected service'
                : booking.deal?.total_days > 1
                  ? ` for Day ${activeSchedulingDay}`
                  : ''}
            </label>
            {booking.deal?.total_days > 1 && booking.daySelections?.[activeSchedulingDay - 1]?.time?.slot && (
              <span className="text-xs brand-chip text-primary font-semibold bg-primary/10 border border-primary/20 px-2 py-0.5 rounded">
                Selected: {booking.daySelections[activeSchedulingDay - 1].time.slot}
              </span>
            )}
          </div>
          
          {/* Time Period Filter Buttons — keep visible while reloading so height stays stable */}
          <div className="flex gap-1 mb-2 flex-shrink-0 h-7 items-center">
            {canUseBooking && groupedTimeSlots.length > 0 && (
              <>
              {groupedTimeSlots.some(s => s.title === 'Morning') && (
                <button
                  type="button"
                  disabled={loadingSlots}
                  onClick={() => setSelectedTimePeriod(selectedTimePeriod === 'Morning' ? null : 'Morning')}
                  className={`px-2 py-1 rounded text-[10px] sm:text-xs font-semibold transition border ${
                    selectedTimePeriod === 'Morning'
                      ? 'bg-secondary text-white border-secondary'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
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
                  className={`px-2 py-1 rounded text-[10px] sm:text-xs font-semibold transition border ${
                    selectedTimePeriod === 'Afternoon'
                      ? 'bg-secondary text-white border-secondary'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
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
                  className={`px-2 py-1 rounded text-[10px] sm:text-xs font-semibold transition border ${
                    selectedTimePeriod === 'Evening'
                      ? 'bg-secondary text-white border-secondary'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  Evening
                </button>
              )}
              </>
            )}
          </div>
          
          {/* Fixed shell: loading overlays content instead of swapping height */}
          <div
            className="relative shrink-0 w-full overflow-hidden rounded-lg border border-gray-200 bg-white"
            style={{
              height:
                !canUseBooking || loadingSlots || groupedTimeSlots.length > 0
                  ? 280
                  : 340,
            }}
          >
            {loadingSlots && (
              <div className="absolute inset-0 z-10 bg-white/80">
                <TimeSlotsSkeleton className="h-full border-0 rounded-none" />
              </div>
            )}
            {!canUseBooking ? (
              <div className="h-full flex items-center justify-center bg-gray-50 p-4 flex-col">
                <p className="text-gray-500 text-xs mb-3">Please login to see available time slots</p>
              </div>
            ) : groupedTimeSlots.length === 0 ? (
              <AvailabilityEmptyState
                diagnostics={availabilityDiagnostics}
                professionalName={
                  resolveBookingProfessionalName?.(booking?.services?.[0]) ||
                  booking?.specialist?.name ||
                  null
                }
                categories={categories}
                specialists={specialists}
                currentProfessionalId={
                  booking?.specialist?.id ||
                  resolveBookingProfessionalId?.(booking?.services?.[0]) ||
                  null
                }
                currentServiceIds={(booking?.services || []).map((s) => s?.id).filter(Boolean)}
                formatPriceDisplay={formatPriceDisplay}
                hideServicePicker={Boolean(booking?.deal?.id && !booking?.deal?.isDurationSplit)}
                onChangeProfessional={onChangeProfessional}
                onSelectFittingService={onSelectFittingService}
              />
            ) : (
            <div
              className="h-full overflow-y-auto overscroll-contain touch-pan-y p-2"
              style={{ WebkitOverflowScrolling: 'touch' }}
              onWheel={(e) => e.stopPropagation()}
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
                      const activeDate = booking.deal?.total_days > 1
                        ? (booking.daySelections?.[activeSchedulingDay - 1]?.date || '')
                        : requireSameDateForPerService
                          ? (booking.date || '')
                          : isPerServiceMode && activeServiceScheduleKey
                            ? (booking.serviceTimeSelections?.[activeServiceScheduleKey]?.date || booking.date || '')
                            : (booking.date || '')
                      const selectedTime = isPerServiceMode
                        ? booking.serviceTimeSelections?.[activeServiceScheduleKey]
                        : booking.deal?.total_days > 1
                          ? booking.daySelections?.[activeSchedulingDay - 1]?.time
                          : booking.time
                      const isSelected = !!(
                        selectedTime &&
                        typeof slotSelectionMatches === 'function' &&
                        slotSelectionMatches(selectedTime, time)
                      )
                      const startLabel = time.slotStart || time.slot?.split(' - ')?.[0] || time.slot
                      const endLabel = time.slotEnd || time.slot?.split(' - ')?.[1] || ''
                      return (
                        <button
                          key={`${section.title}-${index}`}
                          type="button"
                          onClick={() => {
                            if (!time.available || time.disabled || time.booked) return
                            // Tap selected time again to clear it
                            if (isSelected) {
                              if (isPerServiceMode && activeServiceScheduleKey) {
                                const next = { ...(booking.serviceTimeSelections || {}) }
                                delete next[activeServiceScheduleKey]
                                setBooking({
                                  ...booking,
                                  serviceTimeSelections: next,
                                  time: earliestSelectionStart(next)
                                    ? booking.time
                                    : null,
                                })
                                return
                              }
                              if (booking.deal?.total_days > 1) {
                                const nextSelections = [...(booking.daySelections || [])]
                                nextSelections[activeSchedulingDay - 1] = {
                                  ...(nextSelections[activeSchedulingDay - 1] || {}),
                                  time: null,
                                }
                                setBooking({ ...booking, daySelections: nextSelections })
                              } else {
                                setBooking({ ...booking, time: null })
                              }
                              return
                            }
                            if (checkBookingConflict(activeDate, time.slot)) return

                            if (isPerServiceMode && activeServiceScheduleKey) {
                              if (hasPerServiceConflict(activeDate, time.slot, activeServiceScheduleKey)) {
                                setAlert({
                                  show: true,
                                  type: 'warning',
                                  title: 'Time Conflict',
                                  message: 'This time slot overlaps with another service in your appointment. Please choose a different time.',
                                })
                                return
                              }

                              const sharedDate = requireSameDateForPerService
                                ? (toIsoDateKey(booking.date) || toIsoDateKey(activeDate) || activeDate)
                                : activeDate

                              if (requireSameDateForPerService && sharedDate && activeDate) {
                                const a = toIsoDateKey(activeDate)
                                const b = toIsoDateKey(sharedDate)
                                if (a && b && a !== b) {
                                  setAlert({
                                    show: true,
                                    type: 'warning',
                                    title: 'Same date required',
                                    message:
                                      'All services must be on the same date. Pick times on one day only.',
                                  })
                                  return
                                }
                              }

                              const next = {
                                ...(booking.serviceTimeSelections || {}),
                                [activeServiceScheduleKey]: {
                                  ...time,
                                  date: sharedDate || activeDate,
                                },
                              }

                              const validation = validatePerServiceSelections({
                                services: booking.services || [],
                                serviceTimeSelections: next,
                                appointmentDate: sharedDate || activeDate,
                                dayNumber: booking.deal?.total_days > 1 ? activeSchedulingDay : null,
                                requireAll: false,
                                requireSameDate: requireSameDateForPerService,
                              })

                              if (!validation.ok) {
                                setAlert({
                                  show: true,
                                  type: 'warning',
                                  title: validation.error?.includes('same date')
                                    ? 'Same date required'
                                    : 'Time Conflict',
                                  message: validation.error,
                                })
                                return
                              }

                              // Assign a real professional for "Any" (match app) using
                              // pros free for this slot when available.
                              const freeIds = (time.availableProfessionals || [])
                                .map(String)
                                .filter(Boolean)
                              const usedIds = new Set()
                              let nextServices = (booking.services || []).map((service, idx) => {
                                const key2 = serviceScheduleKey(service, idx)
                                const alreadyId = resolveBookingProfessionalId(service)
                                if (alreadyId) usedIds.add(String(alreadyId))

                                if (key2 !== activeServiceScheduleKey) return service
                                if (!serviceWantsAnyProfessional(service, booking.specialist?.id)) {
                                  return service
                                }

                                const eligible = (
                                  Array.isArray(service.allowedProfessionalIds) &&
                                  service.allowedProfessionalIds.length > 0
                                    ? service.allowedProfessionalIds
                                    : getProfessionalsForService(service)
                                        .filter((pro) => pro?.id && pro.id !== 'any')
                                        .map((pro) => pro.id)
                                ).map(String)

                                const freeEligible =
                                  freeIds.length > 0
                                    ? eligible.filter((id) => freeIds.includes(id))
                                    : eligible
                                const unused = freeEligible.find((id) => !usedIds.has(id))
                                const pickId =
                                  unused ||
                                  freeEligible[0] ||
                                  freeIds.find((id) => eligible.includes(id)) ||
                                  freeIds[0] ||
                                  null
                                if (!pickId) return service
                                usedIds.add(String(pickId))
                                const resolved =
                                  (specialists || []).find(
                                    (pro) => String(pro.id) === String(pickId)
                                  ) || { id: pickId, name: 'Assigned Professional' }
                                return {
                                  ...service,
                                  allowAnyProfessional: true,
                                  assignedProfessional: resolved,
                                  autoAssignedProfessionalId: pickId,
                                }
                              })

                              // Sync parent/day time to earliest so confirm + draft stay compatible
                              const earliest = earliestSelectionStart(next)
                              const dayServicesTimed = areAllServicesTimed(
                                nextServices,
                                next,
                                booking.deal?.total_days > 1 ? activeSchedulingDay : null
                              )
                              if (booking.deal?.total_days > 1) {
                                const nextSelections = [...(booking.daySelections || [])]
                                while (nextSelections.length < booking.deal.total_days) {
                                  nextSelections.push({ date: '', time: null })
                                }
                                nextSelections[activeSchedulingDay - 1] = {
                                  ...(nextSelections[activeSchedulingDay - 1] || {}),
                                  date: activeDate,
                                  time: dayServicesTimed
                                    ? { ...time, slot: earliest || time.slot, start: earliest }
                                    : nextSelections[activeSchedulingDay - 1]?.time,
                                }
                                const cartDayOnly =
                                  booking.editingCartItemId &&
                                  booking.cartEditSingleService &&
                                  booking.cartEditFocus === 'datetime' &&
                                  !booking.cartEditPackageReselect
                                // Cart Change time stays on one day — unless package cascade
                                // cleared Day 2+, then advance so user can reselect.
                                if (
                                  dayServicesTimed &&
                                  !cartDayOnly &&
                                  activeSchedulingDay < booking.deal.total_days
                                ) {
                                  const nextDayIdx = activeSchedulingDay
                                  if (!nextSelections[nextDayIdx]?.date) {
                                    nextSelections[nextDayIdx] = {
                                      ...(nextSelections[nextDayIdx] || {}),
                                      date: getDealSequenceMinDate(nextSelections, activeSchedulingDay + 1),
                                      time: null,
                                    }
                                  }
                                  setActiveSchedulingDay(activeSchedulingDay + 1)
                                }
                                setBooking({
                                  ...booking,
                                  services: nextServices,
                                  serviceTimeSelections: next,
                                  daySelections: nextSelections,
                                })
                              } else {
                                const selDates = Object.values(next)
                                  .map((s) => s?.date)
                                  .filter(Boolean)
                                  .sort()
                                const effectiveDate = selDates[0] || activeDate || booking.date
                                setBooking({
                                  ...booking,
                                  date: effectiveDate,
                                  services: nextServices,
                                  serviceTimeSelections: next,
                                  time: dayServicesTimed
                                    ? { ...time, slot: earliest || time.slot, start: earliest }
                                    : booking.time,
                                })
                              }
                              // Advance to next untimed service on this day
                              const indexed = nextServices.map((s, idx) => ({ s, idx }))
                              const dayItems = booking.deal?.total_days > 1
                                ? indexed.filter(({ s }) => serviceDayNumber(s) === Number(activeSchedulingDay))
                                : indexed
                              const nextUntimed = dayItems.find(({ s, idx }) => {
                                const k = serviceScheduleKey(s, idx)
                                if (k === activeServiceScheduleKey) return false
                                return !normalizeTimeSelection(next[k], parseServiceScheduleDuration(s))?.start
                              })
                              if (nextUntimed) {
                                setActiveServiceScheduleKey(
                                  serviceScheduleKey(nextUntimed.s, nextUntimed.idx)
                                )
                              }
                              return
                            }
                            
                            if (booking.deal?.total_days > 1) {
                              const nextSelections = [...(booking.daySelections || [])]
                              while (nextSelections.length < booking.deal.total_days) {
                                nextSelections.push({ date: '', time: null })
                              }
                              nextSelections[activeSchedulingDay - 1] = {
                                ...(nextSelections[activeSchedulingDay - 1] || {}),
                                time
                              }
                              const cartDayOnly =
                                booking.editingCartItemId &&
                                booking.cartEditSingleService &&
                                booking.cartEditFocus === 'datetime' &&
                                !booking.cartEditPackageReselect
                              if (!cartDayOnly && activeSchedulingDay < booking.deal.total_days) {
                                const nextDayIdx = activeSchedulingDay
                                if (!nextSelections[nextDayIdx]?.date) {
                                  nextSelections[nextDayIdx] = {
                                    ...(nextSelections[nextDayIdx] || {}),
                                    date: getDealSequenceMinDate(nextSelections, activeSchedulingDay + 1),
                                    time: null,
                                  }
                                }
                                setActiveSchedulingDay(activeSchedulingDay + 1)
                              }
                              setBooking({ ...booking, daySelections: nextSelections })
                            } else {
                              setBooking({ ...booking, time })
                            }
                          }}
                          disabled={!time.available || !!time.disabled || !!time.booked}
                          className={`flex items-center justify-center gap-1 py-2.5 px-2 rounded-lg transition text-xs sm:text-sm font-semibold disabled:cursor-not-allowed border whitespace-nowrap ${
                            !time.available || time.disabled || time.booked
                              ? 'bg-gray-200 text-gray-400 border-gray-300 cursor-not-allowed'
                              : isSelected
                                ? 'bg-secondary text-white border-secondary'
                                : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50 hover:border-gray-300'
                          }`}
                          title={time.slot}
                        >
                          <span className="shrink-0">{startLabel}</span>
                          {endLabel ? (
                            <>
                              <span className={`shrink-0 ${isSelected ? 'text-white/80' : 'text-gray-500'}`}>-</span>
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
  )
}

export default Step2DateTime
