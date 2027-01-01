import React, { useState, useMemo } from 'react'
import AlertModal from '../AlertModal'
import {
  formatDurationHoursLabel,
  parseServiceDurationMinutes,
  getRepresentativeOpenMinutes,
  packServicesIntoDays,
  DEFAULT_OPEN_MINUTES,
} from '../../utils/openHoursOverflow'

/**
 * DurationSplitModal
 * Split planner UI (dedicated modal, no dates on this step)
 * Matches the mobile app user flow and UI specifications.
 */
export default function DurationSplitModal({
  isOpen,
  onClose,
  services: initialServices = [],
  initialTotalDays = 2,
  businessHours = null,
  onConfirm,
}) {
  const openMinutes = useMemo(() => {
    return getRepresentativeOpenMinutes(businessHours) || DEFAULT_OPEN_MINUTES
  }, [businessHours])

  const [totalDays, setTotalDays] = useState(() => Math.max(2, Math.min(7, initialTotalDays || 2)))

  const [services, setServices] = useState(() => {
    const list = Array.isArray(initialServices) ? initialServices : []
    const hasExistingSplit = list.some((s) => Number(s.day_number) > 1)
    if (hasExistingSplit) {
      return list.map((s) => ({
        ...s,
        day_number: Math.max(1, Math.min(totalDays, Number(s.day_number) || 1)),
      }))
    }
    // Initial pack (greedy fill) as starting assignment
    const packed = packServicesIntoDays(list, openMinutes)
    return packed.services
  })

  const [alert, setAlert] = useState({
    show: false,
    type: 'warning',
    title: '',
    message: '',
  })

  if (!isOpen) return null

  // Calculate day stats
  const dayStats = Array.from({ length: totalDays }).map((_, i) => {
    const dayNum = i + 1
    const dayServices = services.filter((s) => (Number(s.day_number) || 1) === dayNum)
    const usedMinutes = dayServices.reduce((sum, s) => sum + parseServiceDurationMinutes(s), 0)
    const leftMinutes = Math.max(0, openMinutes - usedMinutes)
    const isOver = usedMinutes > openMinutes
    const isEmpty = dayServices.length === 0
    return {
      dayNum,
      services: dayServices,
      usedMinutes,
      leftMinutes,
      isOver,
      isEmpty,
    }
  })

  const anyOverCapacity = dayStats.some((d) => d.isOver)
  const anyEmptyDay = dayStats.some((d) => d.isEmpty)
  const canContinue = !anyOverCapacity && !anyEmptyDay

  const handleChipClick = (serviceId, targetDayNum) => {
    const service = services.find((s) => s.id === serviceId)
    if (!service) return

    const currentDay = Number(service.day_number) || 1
    if (currentDay === targetDayNum) return

    const serviceDuration = parseServiceDurationMinutes(service)
    const targetDayStat = dayStats.find((d) => d.dayNum === targetDayNum)
    const targetUsed = targetDayStat ? targetDayStat.usedMinutes : 0
    const projectedUsed = targetUsed + serviceDuration

    // Moving a service onto a day that would exceed open hours → block + popup
    if (projectedUsed > openMinutes) {
      setAlert({
        show: true,
        type: 'warning',
        title: 'Exceeds salon hours',
        message: `This day needs ${formatDurationHoursLabel(
          projectedUsed
        )}, but the salon’s longest open day is only ${formatDurationHoursLabel(
          openMinutes
        )}. Move a service to another day.`,
      })
      return
    }

    // Move service
    setServices((prev) =>
      prev.map((s) => (s.id === serviceId ? { ...s, day_number: targetDayNum } : s))
    )
  }

  const handleAddDay = () => {
    if (totalDays >= 7) return
    setTotalDays((prev) => prev + 1)
  }

  const handleRemoveDay = (dayNumToRemove) => {
    if (totalDays <= 2) return
    setServices((prev) =>
      prev.map((s) => {
        const d = Number(s.day_number) || 1
        if (d === dayNumToRemove) return { ...s, day_number: 1 }
        if (d > dayNumToRemove) return { ...s, day_number: d - 1 }
        return s
      })
    )
    setTotalDays((prev) => prev - 1)
  }

  const handleContinue = () => {
    if (!canContinue) return
    onConfirm({
      services,
      totalDays,
    })
  }

  return (
    <>
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-[70] p-3 sm:p-4 animate-fadeIn"
        onClick={onClose}
      >
        <div
          className="bg-white rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-scaleUp"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex-shrink-0 px-5 sm:px-6 pt-5 pb-4 border-b border-gray-100 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-gray-900">
                Split across days
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Choose which services go on each day. You will pick dates and times next.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              aria-label="Close"
            >
              <i className="fas fa-times text-base"></i>
            </button>
          </div>

          {/* Open-window hint banner */}
          <div className="flex-shrink-0 px-5 sm:px-6 py-2.5 bg-amber-50/70 border-b border-amber-100 flex items-center gap-2 text-xs text-amber-900">
            <i className="fas fa-clock text-amber-600"></i>
            <span>
              Salon open window used for checks: <strong>{formatDurationHoursLabel(openMinutes)}</strong>
            </span>
          </div>

          {/* Body: Scrollable list of Day Cards */}
          <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-4 space-y-4">
            {dayStats.map((day) => {
              const pct = openMinutes > 0 ? Math.min(100, Math.round((day.usedMinutes / openMinutes) * 100)) : 100
              return (
                <div
                  key={day.dayNum}
                  className={`rounded-xl border p-4 transition-all ${
                    day.isOver
                      ? 'border-rose-300 bg-rose-50/30 ring-1 ring-rose-200'
                      : day.isEmpty
                      ? 'border-amber-200 bg-amber-50/20'
                      : 'border-gray-200 bg-white hover:border-gray-300'
                  }`}
                >
                  {/* Day Card Header */}
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-sm font-bold text-gray-900">
                      Day {day.dayNum}
                    </span>
                    {totalDays > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveDay(day.dayNum)}
                        className="text-xs text-rose-500 hover:text-rose-700 font-medium transition-colors"
                      >
                        − Remove day
                      </button>
                    )}
                  </div>

                  {/* Capacity line: Xh used · Yh open · Zh left */}
                  <div className="flex items-center justify-between text-xs text-gray-600 font-medium mb-1.5">
                    <span>
                      {formatDurationHoursLabel(day.usedMinutes)} used · {formatDurationHoursLabel(openMinutes)} open ·{' '}
                      {formatDurationHoursLabel(day.leftMinutes)} left
                    </span>
                    {day.isOver && (
                      <span className="text-rose-600 font-bold text-[11px]">
                        Over by {formatDurationHoursLabel(day.usedMinutes - openMinutes)}
                      </span>
                    )}
                  </div>

                  {/* Progress / Capacity bar */}
                  <div className="h-2 w-full bg-gray-100 rounded-full overflow-hidden mb-3">
                    <div
                      className={`h-full transition-all duration-300 rounded-full ${
                        day.isOver ? 'bg-rose-500' : pct > 85 ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>

                  {/* Services list */}
                  <div className="space-y-2">
                    {day.services.length === 0 ? (
                      <div className="text-xs text-amber-700 bg-amber-50 border border-dashed border-amber-200 rounded-lg p-2.5 text-center italic">
                        Day {day.dayNum} is empty. Move a service here or remove the day.
                      </div>
                    ) : (
                      day.services.map((service) => {
                        const durLabel = formatDurationHoursLabel(parseServiceDurationMinutes(service))
                        const currentDay = Number(service.day_number) || 1
                        return (
                          <div
                            key={service.id}
                            className="bg-gray-50 border border-gray-100 rounded-lg p-2.5 flex items-center justify-between gap-3 hover:bg-gray-100/60 transition-colors"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs sm:text-sm font-semibold text-gray-800 truncate">
                                {service.name}
                              </div>
                              <div className="text-[11px] text-gray-500">
                                {durLabel}
                              </div>
                            </div>

                            {/* Chips D1 / D2 / … to move the service */}
                            <div className="flex items-center gap-1 flex-shrink-0">
                              {Array.from({ length: totalDays }).map((_, dIdx) => {
                                const targetDNum = dIdx + 1
                                const isActive = currentDay === targetDNum
                                return (
                                  <button
                                    key={targetDNum}
                                    type="button"
                                    onClick={() => handleChipClick(service.id, targetDNum)}
                                    className={`px-2.5 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                                      isActive
                                        ? 'brand-btn shadow-xs'
                                        : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100 hover:text-gray-900'
                                    }`}
                                  >
                                    D{targetDNum}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )
            })}

            {/* + Add day button */}
            {totalDays < 7 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleAddDay}
                  className="w-full py-2.5 border-2 border-dashed border-gray-300 hover:border-primary text-gray-600 hover:text-primary rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <i className="fas fa-plus text-xs"></i>
                  <span>Add day</span>
                </button>
              </div>
            )}
          </div>

          {/* Footer CTA */}
          <div className="flex-shrink-0 p-4 sm:p-5 border-t border-gray-100 bg-gray-50/50">
            {anyEmptyDay && (
              <div className="text-xs text-rose-600 font-medium mb-2 text-center">
                Every day must have at least one service assigned.
              </div>
            )}
            {anyOverCapacity && (
              <div className="text-xs text-rose-600 font-medium mb-2 text-center">
                One or more days exceed the salon open window. Move services to balance the schedule.
              </div>
            )}
            <button
              type="button"
              disabled={!canContinue}
              onClick={handleContinue}
              className={`w-full py-3 rounded-xl font-bold text-sm transition-all shadow-md flex items-center justify-center gap-2 ${
                canContinue
                  ? 'brand-btn cursor-pointer hover:shadow-lg'
                  : 'bg-gray-200 text-gray-400 cursor-not-allowed shadow-none'
              }`}
            >
              <span>Continue to pick times</span>
              <i className="fas fa-arrow-right text-xs"></i>
            </button>
          </div>
        </div>
      </div>

      {/* Exceeds salon hours popup modal */}
      <AlertModal
        isOpen={alert.show}
        type={alert.type}
        title={alert.title}
        message={alert.message}
        onClose={() => setAlert({ show: false, type: 'warning', title: '', message: '' })}
      />
    </>
  )
}
