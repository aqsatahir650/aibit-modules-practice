import React, { useState, useEffect, useRef } from 'react'
import { previewDurationSplit } from '../../services/appointmentService'
import { formatDurationHoursLabel, parseServiceDurationMinutes } from '../../utils/openHoursOverflow'

/**
 * DurationSplitConfigurator
 * Allows customers to inspect and control how services are distributed across
 * multiple days when cart duration exceeds single-day open hours (non-offer bookings).
 */
export default function DurationSplitConfigurator({
  booking,
  setBooking,
  salonId,
  businessHours,
  activeSchedulingDay = 1,
  setActiveSchedulingDay = () => {},
  onSplitStatusChange = () => {},
}) {
  const [loading, setLoading] = useState(false)
  const [previewData, setPreviewData] = useState(null)
  const [isExpanded, setIsExpanded] = useState(true)
  const debounceTimerRef = useRef(null)

  const totalDays = Math.max(2, Number(booking.deal?.total_days) || 2)
  const services = booking.services || []

  // Re-call preview on changes to services, day assignment, or dates (debounced ~300ms)
  useEffect(() => {
    if (!salonId || !booking.deal?.isDurationSplit) return

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current)
    }

    debounceTimerRef.current = setTimeout(async () => {
      setLoading(true)
      try {
        const todayIso = new Date().toISOString().slice(0, 10)
        const days = Array.from({ length: totalDays }, (_, i) => {
          const dayNumber = i + 1
          let date = booking.daySelections?.[i]?.date
          if (!date) {
            // Representative sequence date if user has not picked a calendar date yet
            const firstDate = booking.daySelections?.[0]?.date
            if (firstDate) {
              const d = new Date(firstDate)
              d.setDate(d.getDate() + i)
              date = d.toISOString().slice(0, 10)
            } else {
              const d = new Date()
              d.setDate(d.getDate() + i)
              date = d.toISOString().slice(0, 10)
            }
          }
          return { dayNumber, date: date || todayIso }
        })

        const svcPayload = services.map((s) => ({
          serviceId: String(s.id),
          dayNumber: Math.max(1, Math.min(totalDays, Number(s.day_number) || 1)),
          durationMinutes: parseServiceDurationMinutes(s),
        }))

        // Only include days that have at least one service
        const daysWithServices = days.filter((d) =>
          svcPayload.some((s) => s.dayNumber === d.dayNumber)
        )

        if (daysWithServices.length === 0) {
          setLoading(false)
          return
        }

        const res = await previewDurationSplit({
          salonId,
          offerId: null,
          days: daysWithServices,
          services: svcPayload,
        })

        setPreviewData(res)
        onSplitStatusChange(res)
      } catch (err) {
        console.error('Failed to preview duration split capacity:', err)
        const fallbackErr = {
          ok: false,
          overCapacity: true,
          message: err?.message || 'Failed to check salon hours capacity',
          days: [],
        }
        setPreviewData(fallbackErr)
        onSplitStatusChange(fallbackErr)
      } finally {
        setLoading(false)
      }
    }, 300)

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [services, booking.daySelections, totalDays, salonId, booking.deal?.isDurationSplit])

  const moveServiceToDay = (serviceIndex, targetDayNumber) => {
    setBooking((prev) => {
      const nextServices = (prev.services || []).map((s, idx) => {
        if (idx !== serviceIndex) return s
        return { ...s, day_number: targetDayNumber }
      })
      return {
        ...prev,
        services: nextServices,
      }
    })
  }

  const addAnotherDay = () => {
    const nextTotalDays = totalDays + 1
    setBooking((prev) => {
      const nextSelections = [...(prev.daySelections || [])]
      while (nextSelections.length < nextTotalDays) {
        nextSelections.push({ date: '', time: null })
      }
      return {
        ...prev,
        deal: {
          ...(prev.deal || {}),
          total_days: nextTotalDays,
          isDurationSplit: true,
        },
        daySelections: nextSelections,
      }
    })
  }

  const removeDay = (dayNumToRemove) => {
    if (totalDays <= 2) return
    setBooking((prev) => {
      // Reassign any services on the removed day to Day 1
      const nextServices = (prev.services || []).map((s) => {
        const d = Number(s.day_number) || 1
        if (d === dayNumToRemove) return { ...s, day_number: 1 }
        if (d > dayNumToRemove) return { ...s, day_number: d - 1 }
        return s
      })
      const nextSelections = [...(prev.daySelections || [])]
      nextSelections.splice(dayNumToRemove - 1, 1)
      const nextTotal = Math.max(2, totalDays - 1)
      return {
        ...prev,
        deal: {
          ...(prev.deal || {}),
          total_days: nextTotal,
          isDurationSplit: true,
        },
        services: nextServices,
        daySelections: nextSelections,
      }
    })
    if (activeSchedulingDay >= dayNumToRemove) {
      setActiveSchedulingDay(Math.max(1, activeSchedulingDay - 1))
    }
  }

  return (
    <div className="bg-gradient-to-br from-amber-50/70 to-orange-50/40 border border-amber-200/80 rounded-xl p-3 sm:p-4 mb-3 transition-all duration-200 shadow-xs">
      {/* Header bar */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold text-xs flex-shrink-0">
            <i className="fas fa-calendar-alt"></i>
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-slate-800 flex items-center gap-2">
              Multi-Day Schedule Manager
              {loading && (
                <span className="text-[10px] font-normal text-amber-600 animate-pulse">
                  Checking capacity…
                </span>
              )}
            </h4>
            <p className="text-[11px] text-slate-500">
              Your cart takes longer than one open day. You can customize which service happens on which day.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="text-xs text-slate-500 hover:text-slate-800 font-semibold px-2 py-1 rounded hover:bg-amber-100/50 transition-colors"
        >
          {isExpanded ? 'Collapse' : 'Customize Days'}
        </button>
      </div>

      {/* Error or Warning Message from Preview API */}
      {previewData && !previewData.ok && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-lg p-2.5 text-xs flex items-start gap-2 mb-3 animate-fadeIn">
          <i className="fas fa-exclamation-triangle text-rose-500 mt-0.5 flex-shrink-0"></i>
          <div className="flex-1">
            <span className="font-bold">Capacity limit: </span>
            {previewData.message || 'One or more days exceed salon business hours. Please reassign services.'}
          </div>
        </div>
      )}

      {isExpanded && (
        <div className="space-y-3 mt-3">
          {/* Day Columns / Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {Array.from({ length: totalDays }).map((_, i) => {
              const dayNum = i + 1
              const dayServices = services.filter(
                (s) => (Number(s.day_number) || 1) === dayNum
              )
              const dayUsedMinutes = dayServices.reduce(
                (sum, s) => sum + parseServiceDurationMinutes(s),
                0
              )
              const dayPreview = (previewData?.days || []).find((d) => d.dayNumber === dayNum)
              const openMins = dayPreview?.openMinutes || 480
              const isOver = dayPreview?.overCapacity || dayUsedMinutes > openMins
              const pct = openMins > 0 ? Math.min(100, Math.round((dayUsedMinutes / openMins) * 100)) : 100
              const isActiveDay = activeSchedulingDay === dayNum
              const selectedDate = booking.daySelections?.[i]?.date

              return (
                <div
                  key={dayNum}
                  onClick={() => setActiveSchedulingDay(dayNum)}
                  className={`bg-white rounded-xl border p-3 cursor-pointer transition-all ${
                    isActiveDay
                      ? 'border-primary shadow-sm ring-1 ring-primary/30'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {/* Day Title & Capacity Badge */}
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-800">
                        Day {dayNum}
                      </span>
                      {selectedDate ? (
                        <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                          {selectedDate}
                        </span>
                      ) : (
                        <span className="text-[10px] text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">
                          Date not picked
                        </span>
                      )}
                    </div>
                    {totalDays > 2 && dayServices.length === 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          removeDay(dayNum)
                        }}
                        className="text-[10px] text-rose-500 hover:text-rose-700 underline"
                      >
                        Remove Day
                      </button>
                    )}
                  </div>

                  {/* Capacity Bar */}
                  <div className="space-y-1 mb-2">
                    <div className="flex justify-between text-[11px] text-slate-500 font-medium">
                      <span>{formatDurationHoursLabel(dayUsedMinutes)}</span>
                      <span className={isOver ? 'text-rose-600 font-bold' : ''}>
                        {isOver
                          ? `Exceeds by ${formatDurationHoursLabel(dayUsedMinutes - openMins)}`
                          : `${formatDurationHoursLabel(openMins)} salon hours`}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          isOver ? 'bg-rose-500' : pct > 85 ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                  </div>

                  {/* Services assigned to this day */}
                  <div className="space-y-1.5 pt-1">
                    {dayServices.length === 0 ? (
                      <div className="text-[11px] text-slate-400 italic py-2 text-center border border-dashed border-slate-200 rounded-lg">
                        No services on Day {dayNum}. Move a service here.
                      </div>
                    ) : (
                      dayServices.map((svc) => {
                        const originalIndex = services.findIndex((s) => s.id === svc.id)
                        const svcDuration = parseServiceDurationMinutes(svc)
                        return (
                          <div
                            key={svc.id}
                            className="flex items-center justify-between gap-1.5 bg-slate-50 border border-slate-100 rounded-lg p-1.5 text-xs"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-slate-800 truncate text-[11px]">
                                {svc.name}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {formatDurationHoursLabel(svcDuration)}
                              </div>
                            </div>

                            {/* Move to other days selector */}
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-slate-400">Day:</span>
                              <select
                                value={dayNum}
                                onChange={(e) =>
                                  moveServiceToDay(originalIndex, Number(e.target.value))
                                }
                                className="text-[11px] font-semibold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-700 cursor-pointer focus:outline-none focus:border-primary"
                              >
                                {Array.from({ length: totalDays }).map((_, dIdx) => (
                                  <option key={dIdx + 1} value={dIdx + 1}>
                                    Day {dIdx + 1}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Add Day Button */}
          {totalDays < 5 && (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={addAnotherDay}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-100/70 hover:bg-amber-200/80 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <i className="fas fa-plus text-[10px]"></i>
                Add Another Day
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
