/**
 * Reschedule slot rules (match user-app SelectTime):
 * 1) Exclude ALL package visit IDs from busy so Day 2+ still loads free slots.
 * 2) Same date: gray ONLY that day's exact booked start (not overlapping neighbors).
 * 3) No +60 minute gap rule.
 * 4) New bookings → no change.
 */

export const parseSlotStartMinutes = (value) => {
  if (value == null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) return Math.floor(value)
  if (typeof value === 'object') {
    return parseSlotStartMinutes(
      value.start || value.slot || value.slotStart || value.time || value.start_time,
    )
  }
  let raw = String(value).trim()
  if (!raw) return null
  if (/\sat\s/i.test(raw)) {
    raw = raw.split(/\sat\s/i).slice(1).join(' at ').trim()
  }
  const startPart = raw.split(/\s*[-–—]\s*/)[0].trim()
  const m = startPart.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i)
  if (!m) return null
  let hours = Number(m[1])
  const minutes = Number(m[2])
  const ampm = m[3]?.toUpperCase()
  if (ampm === 'PM' && hours < 12) hours += 12
  if (ampm === 'AM' && hours === 12) hours = 0
  return hours * 60 + minutes
}

const toDateKey = (value) => {
  if (!value) return null
  const raw = String(value).trim()
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/)
  if (iso) return iso[1]
  if (raw.includes(' at ')) return toDateKey(raw.split(' at ')[0])
  const d = value instanceof Date ? value : new Date(raw)
  if (Number.isNaN(d.getTime())) return null
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export const getOriginalAppointmentStartMinutes = (appointment) => {
  if (!appointment) return null
  const nested = appointment.originalData || appointment.original_data || {}
  const candidates = [
    appointment.start_time,
    appointment.appointment_time,
    appointment.startTime,
    appointment.time,
    nested.start_time,
    nested.appointment_time,
    nested.time,
    appointment.date,
    nested.date,
  ]
  for (const c of candidates) {
    const mins = parseSlotStartMinutes(c)
    if (mins != null) return mins
  }
  const services = appointment.services || nested.services || []
  for (const s of services) {
    const mins = parseSlotStartMinutes(
      s?.scheduled_start_time || s?.scheduledStartTime || s?.start_time,
    )
    if (mins != null) return mins
  }
  return null
}

export const getOriginalAppointmentDateKey = (appointment) => {
  if (!appointment) return null
  return (
    toDateKey(appointment.appointment_date) ||
    toDateKey(appointment.date) ||
    toDateKey(appointment.originalData?.date) ||
    toDateKey(appointment.originalData?.appointment_date) ||
    null
  )
}

const getOriginalAppointmentEndMinutes = (appointment, startMins, durationMinutes) => {
  if (!appointment || startMins == null) return null
  const nested = appointment.originalData || appointment.original_data || {}
  const endCandidates = [
    appointment.end_time,
    appointment.appointment_end_time,
    appointment.endTime,
    nested.end_time,
    nested.appointment_end_time,
  ]
  for (const c of endCandidates) {
    const mins = parseSlotStartMinutes(c)
    if (mins != null && mins > startMins) return mins
  }
  const dur =
    (typeof appointment.duration_minutes === 'number' && appointment.duration_minutes > 0
      ? appointment.duration_minutes
      : null) ??
    (typeof nested.duration === 'number' && nested.duration > 0 ? nested.duration : null) ??
    (typeof nested.duration_minutes === 'number' && nested.duration_minutes > 0
      ? nested.duration_minutes
      : null) ??
    (Number(durationMinutes) > 0 ? Number(durationMinutes) : 30)
  return startMins + dur
}

const minutesToDisplay = (mins) => {
  const h24 = Math.floor(mins / 60) % 24
  const m = mins % 60
  const ap = h24 >= 12 ? 'PM' : 'AM'
  const h12 = ((h24 + 11) % 12) + 1
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`
}

const minutesToHHMMSS = (mins) => {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`
}

/** Normalize a booking/day into the shape used for exclude + exact-slot gray. */
export const normalizeRescheduleGroupAppointment = (day) => {
  if (!day) return null
  const nested = day.originalData || day.original_data || {}
  return {
    ...day,
    id: day.id,
    day_number:
      Number(day.day_number) ||
      Number(nested.day_number) ||
      1,
    date: day.date || day.appointment_date || nested.date || '',
    appointment_date: day.appointment_date || day.date || nested.appointment_date || '',
    start_time:
      day.start_time ||
      day.appointment_time ||
      day.time?.slot ||
      day.time?.start ||
      day.time ||
      nested.start_time ||
      null,
    end_time: day.end_time || day.appointment_end_time || nested.end_time || null,
    duration_minutes:
      Number(day.duration_minutes) ||
      Number(nested.duration_minutes) ||
      Number(nested.duration) ||
      null,
    professional_id: day.professional_id || day.specialist?.id || nested.professional_id || null,
    specialist: day.specialist || null,
    services: day.services || nested.services || [],
  }
}

/**
 * All visit IDs in a package reschedule (every day), so Day 2+ is not left busy.
 */
export const getRescheduleExcludeAppointmentIds = (
  rescheduleMode,
  originalAppointment,
  rescheduleGroupAppointments = [],
) => {
  if (!rescheduleMode) return []
  const ids = new Set()
  if (originalAppointment?.id) ids.add(String(originalAppointment.id))
  ;(rescheduleGroupAppointments || []).forEach((apt) => {
    if (apt?.id) ids.add(String(apt.id))
  })
  return [...ids]
}

/**
 * First exclude id (API fallback). Prefer getRescheduleApiExcludeAppointmentId
 * (day-specific) when loading slots for a date / package day.
 */
export const getRescheduleExcludeAppointmentId = (
  rescheduleMode,
  originalAppointment,
  _selectedProfessional,
  _services,
  rescheduleGroupAppointments = [],
) => {
  const ids = getRescheduleExcludeAppointmentIds(
    rescheduleMode,
    originalAppointment,
    rescheduleGroupAppointments,
  )
  return ids[0] || null
}

/**
 * Singular API exclude = visit for THIS date / package day (Day 2 ≠ Day 1).
 * Keep full excludeAppointmentIds for client-side userBusy stripping.
 */
export const getRescheduleApiExcludeAppointmentId = (
  rescheduleMode,
  originalAppointment,
  rescheduleGroupAppointments = [],
  dateISO = null,
  activeSchedulingDay = null,
) => {
  const ids = getRescheduleExcludeAppointmentIds(
    rescheduleMode,
    originalAppointment,
    rescheduleGroupAppointments,
  )
  if (!ids.length) return null
  const dayVisit = resolveRescheduleAppointmentForDate(
    originalAppointment,
    rescheduleGroupAppointments,
    dateISO,
    activeSchedulingDay,
  )
  if (dayVisit?.id && ids.includes(String(dayVisit.id))) {
    return String(dayVisit.id)
  }
  return ids[0] || null
}

/**
 * Busy windows to drop from userBusy even when appointmentId is missing on rows.
 * Only visits that fall on dateISO.
 */
export const buildRescheduleIgnoreBusyWindows = (
  dateISO,
  originalAppointment,
  rescheduleGroupAppointments = [],
  excludeAppointmentIds = [],
  fallbackDurationMinutes = 60,
) => {
  if (!dateISO) return []
  const idSet = new Set((excludeAppointmentIds || []).map(String))
  const group = [
    ...(Array.isArray(rescheduleGroupAppointments) ? rescheduleGroupAppointments : []),
    ...(originalAppointment ? [originalAppointment] : []),
  ]
  const windows = []
  group.forEach((apt) => {
    // Prefer id match when we have excludes; still include dated visits so same-day
    // neighbor slots (9:15, 9:30, …) are not wiped by user-busy of the visit we replace.
    if (idSet.size > 0 && apt?.id && !idSet.has(String(apt.id))) return
    const aptDate = getOriginalAppointmentDateKey(apt)
    if (!aptDate || toDateKey(aptDate) !== toDateKey(dateISO)) return
    const startMin = getOriginalAppointmentStartMinutes(apt)
    if (startMin == null) return
    const nested = apt.originalData || apt.original_data || {}
    const dur =
      Number(apt.duration_minutes) ||
      Number(nested.duration) ||
      Number(nested.duration_minutes) ||
      Number(fallbackDurationMinutes) ||
      60
    windows.push({ start: startMin, end: startMin + dur })
  })
  return windows
}

const shiftDateKey = (dateKey, days) => {
  const key = toDateKey(dateKey)
  if (!key) return null
  const [y, m, d] = key.split('-').map(Number)
  if (!y || !m || !d) return null
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + days)
  return toDateKey(dt)
}

/**
 * Prefill package-reschedule day tabs from sibling visits (Day 1 AND Day 2+).
 * Day 2+ must have a date so slots load immediately when that tab opens
 * (same as Day 1). Day 1 is not locked by later days — calendar maxDate is
 * offer-window only; moving Day 1 past Day 2 clears later days via
 * clearInvalidLaterDealDays.
 */
export const buildDaySelectionsFromRescheduleGroup = (
  totalDays,
  rescheduleGroupAppointments = [],
) => {
  const n = Math.max(1, Number(totalDays) || 1)
  const group = Array.isArray(rescheduleGroupAppointments) ? rescheduleGroupAppointments : []
  const selections = []
  for (let i = 0; i < n; i++) {
    const dayNum = i + 1
    const visit =
      group.find((apt) => Number(apt?.day_number) === dayNum) ||
      (dayNum === 1 ? group[0] : null) ||
      null
    let date = getOriginalAppointmentDateKey(visit) || ''
    const prevDate = i > 0 ? selections[i - 1]?.date : null
    if (prevDate) {
      const minAfterPrev = shiftDateKey(prevDate, 1)
      if (!date || (minAfterPrev && date < minAfterPrev)) {
        date = minAfterPrev || ''
      }
    }
    selections.push({ date: date || '', time: null })
  }
  return selections
}

/** Pick the package-day visit for the active Day tab / selected calendar date. */
export const resolveRescheduleAppointmentForDate = (
  originalAppointment,
  rescheduleGroupAppointments = [],
  dateISO = null,
  activeSchedulingDay = null,
) => {
  const group = [
    ...(Array.isArray(rescheduleGroupAppointments) ? rescheduleGroupAppointments : []),
    ...(originalAppointment ? [originalAppointment] : []),
  ]
  if (group.length === 0) return originalAppointment || null

  // Prefer day_number when the Day 1 / Day 2 tab is known (Day 2 ≠ Day 1).
  if (activeSchedulingDay != null) {
    const dayNum = Number(activeSchedulingDay) || 1
    const byDay = group.find((apt) => {
      const n =
        Number(apt?.day_number) ||
        Number(apt?.originalData?.day_number) ||
        null
      return n != null && Number(n) === dayNum
    })
    if (byDay) return byDay
  }

  if (dateISO) {
    const byDate = group.find((apt) => {
      const d = getOriginalAppointmentDateKey(apt)
      return d && toDateKey(d) === toDateKey(dateISO)
    })
    if (byDate) return byDate
  }

  return originalAppointment || group[0] || null
}

/**
 * Reschedule same-date: gray ONLY that day's exact booked start.
 * Neighbor starts stay selectable. Injects the slot if the API omitted it.
 *
 * Supports options object (preferred) or legacy positional args.
 */
export const markExactBookedRescheduleSlot = (slots, arg2, arg3, arg4, arg5) => {
  const opts =
    arg2 && typeof arg2 === 'object' && !Array.isArray(arg2) && ('rescheduleMode' in arg2 || 'originalAppointment' in arg2 || 'dateISO' in arg2)
      ? arg2
      : {
          rescheduleMode: arg2,
          originalAppointment: arg3,
          dateISO: arg4,
          durationMinutes: arg5,
        }

  const {
    rescheduleMode = false,
    originalAppointment = null,
    rescheduleGroupAppointments = [],
    dateISO = null,
    activeSchedulingDay = null,
    durationMinutes = 30,
  } = opts

  if (!rescheduleMode) {
    return Array.isArray(slots) ? slots : []
  }

  const dayAppointment = resolveRescheduleAppointmentForDate(
    originalAppointment,
    rescheduleGroupAppointments,
    dateISO,
    activeSchedulingDay,
  )
  if (!dayAppointment) {
    return Array.isArray(slots) ? slots : []
  }

  const originalDateKey = getOriginalAppointmentDateKey(dayAppointment)
  const selectedKey = toDateKey(dateISO)
  if (!originalDateKey || !selectedKey || originalDateKey !== selectedKey) {
    return Array.isArray(slots) ? slots : []
  }

  const originalStart = getOriginalAppointmentStartMinutes(dayAppointment)
  if (originalStart == null) return Array.isArray(slots) ? slots : []

  const endMins =
    getOriginalAppointmentEndMinutes(dayAppointment, originalStart, durationMinutes) ??
    originalStart + 30
  const startLabel = minutesToDisplay(originalStart)
  const endLabel = minutesToDisplay(endMins)

  let list = (Array.isArray(slots) ? slots : []).map((slot) => {
    const start =
      parseSlotStartMinutes(slot.time) ??
      parseSlotStartMinutes(slot.slotStart) ??
      parseSlotStartMinutes(slot.displayStart) ??
      parseSlotStartMinutes(slot.slot) ??
      parseSlotStartMinutes(slot.start)
    // Exact current booking start is locked — same pro + same time is not a reschedule.
    if (start === originalStart) {
      return { ...slot, available: false, disabled: true, booked: true }
    }
    // Neighbor starts that only overlapped the visit being replaced (e.g. 9:15 / 9:30
    // inside a 9:00–12:00 window) must stay selectable — match mobile.
    // Only clear flags inside that window so other real conflicts stay blocked.
    // Starts after the current booking time but still inside its window (9:15, 9:30, …)
    const insideReplacedWindow =
      start != null && start > originalStart && start < endMins
    if (insideReplacedWindow) {
      const { disabled: _d, booked: _b, ...rest } = slot
      return { ...rest, available: true, disabled: false, booked: false }
    }
    if (slot?.booked || slot?.disabled) {
      const { disabled: _d, booked: _b, ...rest } = slot
      return { ...rest, available: rest.available !== false }
    }
    return slot
  })

  const hasBooked = list.some((slot) => {
    const start =
      parseSlotStartMinutes(slot.time) ??
      parseSlotStartMinutes(slot.slotStart) ??
      parseSlotStartMinutes(slot.start)
    return start === originalStart
  })
  if (!hasBooked) {
    list = [
      ...list,
      {
        slot: `${startLabel} - ${endLabel}`,
        slotStart: startLabel,
        slotEnd: endLabel,
        time: minutesToHHMMSS(originalStart),
        endTime: minutesToHHMMSS(endMins),
        available: false,
        disabled: true,
        booked: true,
        availableProfessionals: [],
        availableCount: 0,
      },
    ]
  }

  return list.sort((a, b) => {
    const am =
      parseSlotStartMinutes(a.time) ??
      parseSlotStartMinutes(a.slotStart) ??
      parseSlotStartMinutes(a.start) ??
      0
    const bm =
      parseSlotStartMinutes(b.time) ??
      parseSlotStartMinutes(b.slotStart) ??
      parseSlotStartMinutes(b.start) ??
      0
    return am - bm
  })
}

/** @deprecated alias — exact booked slot only (no +1h gap) */
export const filterSlotsByRescheduleMinStart = (slots, rescheduleMode, originalAppointment, selectedDate, durationMinutes) =>
  markExactBookedRescheduleSlot(slots, {
    rescheduleMode,
    originalAppointment,
    dateISO: selectedDate,
    durationMinutes,
  })

/**
 * Drop per-service scheduled_* so create/book packs from the new startTime.
 * Needed on reschedule: old visit services still carry previous clock times and
 * the API would otherwise ignore the newly selected slot.
 */
export const stripServiceScheduleTimes = (services = []) =>
  (Array.isArray(services) ? services : []).map((s) => {
    if (!s || typeof s !== 'object') return s
    const next = { ...s }
    delete next.scheduled_start_time
    delete next.scheduledStartTime
    delete next.scheduled_end_time
    delete next.scheduledEndTime
    delete next.scheduled_date
    delete next.scheduledDate
    return next
  })
