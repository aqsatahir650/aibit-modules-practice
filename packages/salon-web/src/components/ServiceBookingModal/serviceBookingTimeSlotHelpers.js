import { getOpenCloseForDate } from '../../utils/openHoursOverflow'
import { toHHMM } from '../../utils/serviceScheduling'

/**
 * Compare a saved selection (cart hydrate, daySelections.time, etc.) to a
 * rendered slot. Cart hydrate stores "09:00"; API slots use "9:00 AM - …" /
 * "09:00:00" — string equality misses and clears the highlight.
 */
export function slotSelectionMatches(selected, slot) {
  if (!selected || !slot) return false
  if (
    selected.slot === slot.slot ||
    selected.time === slot.time ||
    selected.slotStart === slot.slotStart
  ) {
    return true
  }

  const selectedStart = toHHMM(
    selected.start ||
      selected.slotStart ||
      selected.time ||
      (typeof selected.slot === 'string' ? selected.slot.split(/\s*[-–—]\s*/)[0] : null),
  )
  const slotStart = toHHMM(
    slot.slotStart ||
      slot.time ||
      slot.start ||
      (typeof slot.slot === 'string' ? slot.slot.split(/\s*[-–—]\s*/)[0] : null),
  )
  return !!(selectedStart && slotStart && selectedStart === slotStart)
}

/** Keep only slots that fully fit inside salon open hours for the date. */
export function filterSlotsWithinSalonHours(slots, businessHours, date) {
  if (!Array.isArray(slots) || slots.length === 0) return slots || []
  const window = getOpenCloseForDate(businessHours, date)
  if (!window) return slots
  return slots.filter((slot) => {
    const start = timeToMinutes(slot.slotStart || slot.displayStart || slot.time)
    const end = timeToMinutes(slot.slotEnd || slot.displayEnd || slot.endTime)
    if (!Number.isFinite(start)) return false
    const endMin = Number.isFinite(end) && end > start ? end : start
    return start >= window.openMin && endMin <= window.closeMin
  })
}

export function timeToMinutes(timeString) {
  if (!timeString) return 0
  // Handle formats like "9:00 AM" or "09:00:00"
  const time = timeString.includes('AM') || timeString.includes('PM')
    ? timeString.split(' ')[0]
    : timeString.split(':')[0] + ':' + timeString.split(':')[1]
  const [hours, minutes] = time.split(':')
  const hour24 = parseInt(hours) || 0
  const min = parseInt(minutes) || 0
  // Convert to 24-hour if needed
  let hour24Final = hour24
  if (timeString.includes('PM') && hour24 !== 12) hour24Final = hour24 + 12
  if (timeString.includes('AM') && hour24 === 12) hour24Final = 0
  return hour24Final * 60 + min
}

// Checks if a given time slot has already passed for today
export function isPastTimeSlot(date, timeString) {
  if (!date || !timeString) return false
  const raw = String(date).trim()
  const dateKey = /^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : null
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  const todayKey = `${y}-${m}-${d}`
  if (!dateKey || dateKey !== todayKey) return false

  const slotMinutes = timeToMinutes(timeString)
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  return slotMinutes <= currentMinutes
}

// Group time slots by time of day (Morning, Afternoon, Evening)
export function groupTimeSlotsByPeriod(slots) {
  if (!slots || slots.length === 0) return []

  const byStart = (a, b) =>
    timeToMinutes(a.slotStart || a.time) - timeToMinutes(b.slotStart || b.time)

  const morning = [] // Before 12:00 PM (< 720 minutes)
  const afternoon = [] // 12:00 PM (720) through 5:00 PM (1020)
  const evening = [] // After 5:00 PM (> 1020)

  slots.forEach((slot) => {
    const startMinutes = timeToMinutes(slot.slotStart || slot.time)

    // Morning ends before noon; 12:00 pm belongs in Afternoon (BUG-037)
    if (startMinutes < 720) {
      morning.push(slot)
    } else if (startMinutes <= 1020) {
      afternoon.push(slot)
    } else {
      evening.push(slot)
    }
  })

  // Keep chronological order so 9:00 isn't buried under 11:00 from Map insert order
  morning.sort(byStart)
  afternoon.sort(byStart)
  evening.sort(byStart)

  const sections = []
  if (morning.length > 0) {
    sections.push({ title: 'Morning', data: morning })
  }
  if (afternoon.length > 0) {
    sections.push({ title: 'Afternoon', data: afternoon })
  }
  if (evening.length > 0) {
    sections.push({ title: 'Evening', data: evening })
  }

  return sections
}

function minutesToDisplay(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  const hour12 = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours
  const ampm = hours >= 12 ? 'PM' : 'AM'
  return `${hour12}:${String(minutes).padStart(2, '0')} ${ampm}`
}

function minutesToDb(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`
}

function buildSlotsInWindow(startMinutes, endMinutes, stepOrDuration) {
  const slots = []
  const step = Math.max(15, Number(stepOrDuration) || 30)
  for (let totalMinutes = startMinutes; totalMinutes + step <= endMinutes; totalMinutes += step) {
    const endTotal = totalMinutes + step
    const timeString = minutesToDisplay(totalMinutes)
    const endTimeString = minutesToDisplay(endTotal)
    slots.push({
      slot: `${timeString} - ${endTimeString}`,
      slotStart: timeString,
      slotEnd: endTimeString,
      time: minutesToDb(totalMinutes),
      endTime: minutesToDb(endTotal),
      available: true,
    })
  }
  return slots
}

// Default time slots fallback — prefer salon hours for the selected date (not hardcoded 9–5)
export function getDefaultTimeSlots({
  booking,
  activeSchedulingDay,
  parseDurationMinutes,
  serviceDayNumber,
  businessHours = null,
  date = null,
}) {
  const isMultiDay = booking.deal?.total_days > 1
  const servicesForSlots = isMultiDay
    ? (booking.services || []).filter((s) => serviceDayNumber(s) === Number(activeSchedulingDay))
    : booking.services || []

  const dateKey =
    date ||
    (isMultiDay
      ? booking.daySelections?.[Number(activeSchedulingDay) - 1]?.date
      : booking.date) ||
    null
  const window = getOpenCloseForDate(businessHours, dateKey || new Date())
  // If salon hours exist for that day, use them; otherwise fail closed (no fake 9–5 grid)
  if (!window) return []

  const startMinutes = window.openMin
  const endMinutes = window.closeMin

  if (servicesForSlots.length > 0) {
    const totalDuration = servicesForSlots.reduce(
      (sum, service) => sum + parseDurationMinutes(service),
      0,
    )
    const slots = []
    const step = Math.max(totalDuration, 15)
    for (
      let totalMinutes = startMinutes;
      totalMinutes + totalDuration <= endMinutes;
      totalMinutes += step
    ) {
      const endTotalMinutes = totalMinutes + totalDuration
      const timeString = minutesToDisplay(totalMinutes)
      const endTimeString = minutesToDisplay(endTotalMinutes)
      slots.push({
        slot: `${timeString} - ${endTimeString}`,
        slotStart: timeString,
        slotEnd: endTimeString,
        time: minutesToDb(totalMinutes),
        endTime: minutesToDb(endTotalMinutes),
        available: true,
      })
    }
    return slots
  }

  return buildSlotsInWindow(startMinutes, endMinutes, 30)
}
