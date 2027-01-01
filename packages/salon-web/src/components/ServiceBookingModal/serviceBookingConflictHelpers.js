import {
  serviceScheduleKey,
  normalizeTimeSelection,
  rangesOverlap,
  addMinutesHHMM,
} from '../../utils/serviceScheduling'

export function parseTimeSlotToMinutes(timeSlotString) {
  if (!timeSlotString) return null

  // Handle formats like "10:00 AM - 11:00 AM" or "10:00 AM"
  const parts = timeSlotString.split(' - ')
  const startTime = parts[0].trim()

  // Parse start time
  const [time, period] = startTime.split(' ')
  const [hours, minutes] = time.split(':')
  let hour24 = parseInt(hours)
  if (period === 'PM' && hour24 !== 12) hour24 += 12
  if (period === 'AM' && hour24 === 12) hour24 = 0

  return {
    start: hour24 * 60 + (parseInt(minutes) || 0),
    end: parts[1]
      ? (() => {
          const [endTime, endPeriod] = parts[1].trim().split(' ')
          const [endHours, endMinutes] = endTime.split(':')
          let endHour24 = parseInt(endHours)
          if (endPeriod === 'PM' && endHour24 !== 12) endHour24 += 12
          if (endPeriod === 'AM' && endHour24 === 12) endHour24 = 0
          return endHour24 * 60 + (parseInt(endMinutes) || 0)
        })()
      : null,
  }
}

// Helper function to check if two time ranges overlap
export function timeRangesOverlap(startA, endA, startB, endB) {
  if (startA === null || startB === null) return false
  // If end times are not provided, assume 1 hour duration
  const actualEndA = endA !== null ? endA : startA + 60
  const actualEndB = endB !== null ? endB : startB + 60

  // Check if ranges overlap: startA < endB && startB < endA
  return startA < actualEndB && startB < actualEndA
}

export function createCheckBookingConflict({
  booking,
  bookings,
  activeSchedulingDay,
  serviceDayNumber,
  parseDurationMinutes,
}) {
  return (date, timeSlot) => {
    if (!date || !timeSlot) return false

    // Only this scheduling day's services (multi-day must not use full package duration)
    const isMultiDay = booking.deal?.total_days > 1
    const servicesForDuration = isMultiDay
      ? (booking.services || []).filter((s) => serviceDayNumber(s) === Number(activeSchedulingDay))
      : booking.services || []
    const totalDuration = servicesForDuration.reduce(
      (sum, service) => sum + parseDurationMinutes(service),
      0,
    )

    // Parse the new booking time slot
    const newTimeRange = parseTimeSlotToMinutes(timeSlot)
    if (!newTimeRange || newTimeRange.start === null) return false

    // Calculate end time
    const newEnd = newTimeRange.end || newTimeRange.start + totalDuration

    // Package / visit being rescheduled — cancelled on submit; do not treat as busy.
    // Book Again from Cancelled must also ignore that appointment id.
    const excludeIds = new Set()
    const group =
      booking?.rescheduleGroupAppointments ||
      booking?.packageReschedule?.originalDays ||
      []
    ;(group || []).forEach((d) => {
      if (d?.id != null) excludeIds.add(String(d.id))
    })
    if (booking?.rescheduleAppointmentId != null) {
      excludeIds.add(String(booking.rescheduleAppointmentId))
    }
    if (booking?.cancelledAppointmentId != null) {
      excludeIds.add(String(booking.cancelledAppointmentId))
    }
    if (booking?.cancelledAppointment?.id != null) {
      excludeIds.add(String(booking.cancelledAppointment.id))
    }
    const packageGroupId =
      booking?.packageReschedule?.active
        ? String(
            booking?.packageReschedule?.originalDays?.[0]?.group_booking_id ||
              booking?.packageReschedule?.originalDays?.[0]?.groupBookingId ||
              booking?.rescheduleGroupAppointments?.[0]?.group_booking_id ||
              booking?.rescheduleGroupAppointments?.[0]?.groupBookingId ||
              '',
          ).trim() || null
        : null

    return bookings.some((existingBooking) => {
      if (
        existingBooking?.id != null &&
        excludeIds.has(String(existingBooking.id))
      ) {
        return false
      }
      if (packageGroupId) {
        const gid = String(
          existingBooking?.group_booking_id ||
            existingBooking?.groupBookingId ||
            existingBooking?.originalData?.group_booking_id ||
            '',
        )
        if (gid && gid === packageGroupId) return false
      }

      // Only check upcoming/pending/confirmed bookings
      if (
        existingBooking.status &&
        !['upcoming', 'pending', 'confirmed'].includes(existingBooking.status)
      ) {
        return false
      }

      // Check if same date
      const existingDate = String(existingBooking.date || existingBooking.appointment_date || '').slice(
        0,
        10,
      )
      if (existingDate !== String(date).slice(0, 10)) return false

      // Check if time slots overlap
      const existingSlot = existingBooking.time?.slot || existingBooking.start_time
      if (existingSlot) {
        const existingTimeRange = parseTimeSlotToMinutes(existingSlot)
        if (existingTimeRange && existingTimeRange.start !== null) {
          // Calculate existing booking end time
          let existingEnd = existingTimeRange.end
          if (!existingEnd && existingBooking.duration) {
            const duration = parseInt((existingBooking.duration || '0 min').replace(/\D/g, '')) || 60
            existingEnd = existingTimeRange.start + duration
          } else if (!existingEnd && existingBooking.duration_minutes) {
            existingEnd = existingTimeRange.start + Number(existingBooking.duration_minutes)
          } else if (!existingEnd) {
            existingEnd = existingTimeRange.start + 60 // Default 1 hour
          }

          // Check for overlap
          if (timeRangesOverlap(newTimeRange.start, newEnd, existingTimeRange.start, existingEnd)) {
            return true
          }
        }
      }

      return false
    })
  }
}

export function createHasPerServiceConflict({
  isPerServiceMode,
  booking,
  parseDurationMinutes,
  serviceDayNumber,
  toIsoDateKey,
}) {
  return (date, slot, activeKey) => {
    if (!isPerServiceMode || !activeKey || !date || !slot) return false
    const selections = booking?.serviceTimeSelections || {}
    const services = booking?.services || []
    const indexed = services.map((s, idx) => ({ s, idx }))
    const activeEntry = indexed.find(({ s, idx }) => serviceScheduleKey(s, idx) === activeKey)
    if (!activeEntry) return false

    const activeDuration = parseDurationMinutes(activeEntry.s)
    const slotNorm = normalizeTimeSelection(slot, activeDuration)
    if (!slotNorm?.start) return false
    const slotStart = slotNorm.start
    const slotEnd = slotNorm.end || addMinutesHHMM(slotStart, activeDuration)

    const isMultiDay = booking.deal?.total_days > 1

    for (const { s, idx } of indexed) {
      const key = serviceScheduleKey(s, idx)
      if (key === activeKey) continue
      const otherSel = selections[key]
      if (!otherSel) continue

      const otherDuration = parseDurationMinutes(s)
      const otherNorm = normalizeTimeSelection(otherSel, otherDuration)
      if (!otherNorm?.start) continue

      const otherDate =
        otherSel.date ||
        (isMultiDay ? booking.daySelections?.[serviceDayNumber(s) - 1]?.date : booking.date)
      if (otherDate && toIsoDateKey(otherDate) !== toIsoDateKey(date)) continue

      const otherStart = otherNorm.start
      const otherEnd = otherNorm.end || addMinutesHHMM(otherStart, otherDuration)

      if (rangesOverlap(slotStart, slotEnd, otherStart, otherEnd)) {
        return true
      }
    }
    return false
  }
}
