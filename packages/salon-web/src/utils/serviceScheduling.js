/**
 * Per-service time selection (gaps allowed on a chosen date).
 * Excludes real deals/offers.
 * Multi-day duration splits use Together (Day 1…N) only — By service would let
 * the user put every service on one date and undo the overflow split.
 */

export const SCHEDULING_MODE_CONTINUOUS = 'continuous'
export const SCHEDULING_MODE_PER_SERVICE = 'per_service'

/** Real package / offer deals — do not offer service-wise times. */
export function isOfferOrPackageDeal(deal) {
  if (!deal) return false
  if (deal.isDurationSplit) return false
  if (deal.isPackageOffer) return true
  if (deal.id) return true
  if (Number(deal.total_days) > 1 && !deal.isDurationSplit) return true
  return false
}

/** Already forced across Day 1…N by salon-hours overflow. */
export function isMultiDayDurationSplit(deal) {
  return !!(deal?.isDurationSplit && Number(deal.total_days) > 1)
}

export function canUsePerServiceScheduling(deal, services = []) {
  if (isOfferOrPackageDeal(deal)) return false
  // Keep Day 1 / Day 2 tabs (Together); do not offer By service.
  if (isMultiDayDurationSplit(deal)) return false
  return (Array.isArray(services) ? services : []).length >= 2
}

/**
 * Infer whether an existing booking was scheduled By service (gaps) or Together.
 * Used on reschedule to lock Select Time to the original mode (no toggle).
 */
export function inferOriginalSchedulingMode(bookingOrAppointment) {
  if (!bookingOrAppointment) return SCHEDULING_MODE_CONTINUOUS

  const explicit = String(
    bookingOrAppointment.scheduling_mode ||
      bookingOrAppointment.schedulingMode ||
      bookingOrAppointment.originalData?.scheduling_mode ||
      bookingOrAppointment.originalData?.schedulingMode ||
      '',
  )
    .trim()
    .toLowerCase()
  if (explicit === SCHEDULING_MODE_CONTINUOUS || explicit === 'together') {
    return SCHEDULING_MODE_CONTINUOUS
  }
  if (explicit === SCHEDULING_MODE_PER_SERVICE || explicit === 'by_service') {
    return SCHEDULING_MODE_PER_SERVICE
  }

  const services = Array.isArray(bookingOrAppointment.services)
    ? bookingOrAppointment.services
    : Array.isArray(bookingOrAppointment.originalData?.services)
      ? bookingOrAppointment.originalData.services
      : []
  if (services.length < 2) return SCHEDULING_MODE_CONTINUOUS

  const timed = services
    .map((s) => {
      const start = toHHMM(
        s?.scheduled_start_time || s?.scheduledStartTime || s?.start_time,
      )
      let end = toHHMM(
        s?.scheduled_end_time || s?.scheduledEndTime || s?.end_time,
      )
      const dur = parseDurationMinutes(s)
      if (!end && start && dur > 0) end = addMinutesHHMM(start, dur)
      return { start, end }
    })
    .filter((x) => x.start)
    .sort((a, b) => (timeToMinutes(a.start) || 0) - (timeToMinutes(b.start) || 0))

  if (timed.length >= 2) {
    for (let i = 0; i < timed.length - 1; i++) {
      const endMin = timeToMinutes(timed[i].end)
      const nextStart = timeToMinutes(timed[i + 1].start)
      // Gap > 1 minute between one service's end and the next start → by-service
      if (endMin != null && nextStart != null && nextStart - endMin > 1) {
        return SCHEDULING_MODE_PER_SERVICE
      }
    }
  }

  // Fallback: appointment window longer than sum of service durations by > ~5 min
  const windowStart = toHHMM(
    bookingOrAppointment.start_time ||
      bookingOrAppointment.startTime ||
      bookingOrAppointment.originalData?.start_time ||
      (typeof bookingOrAppointment.time === 'object'
        ? bookingOrAppointment.time?.time || bookingOrAppointment.time?.slot
        : bookingOrAppointment.time),
  )
  const windowEnd = toHHMM(
    bookingOrAppointment.end_time ||
      bookingOrAppointment.endTime ||
      bookingOrAppointment.originalData?.end_time,
  )
  const startMin = timeToMinutes(windowStart)
  const endMin = timeToMinutes(windowEnd)
  if (startMin != null && endMin != null && endMin > startMin) {
    const windowMins = endMin - startMin
    const sumDur = services.reduce((sum, s) => sum + parseDurationMinutes(s), 0)
    if (sumDur > 0 && windowMins - sumDur > 5) {
      return SCHEDULING_MODE_PER_SERVICE
    }
  }

  return SCHEDULING_MODE_CONTINUOUS
}

/** True when reschedule should open Select Time in locked By-service mode. */
export function shouldRescheduleInPerServiceMode(bookingOrAppointment, deal = null) {
  const services = Array.isArray(bookingOrAppointment?.services)
    ? bookingOrAppointment.services
    : []
  if (!canUsePerServiceScheduling(deal, services)) return false
  return (
    inferOriginalSchedulingMode(bookingOrAppointment) === SCHEDULING_MODE_PER_SERVICE
  )
}

export function serviceScheduleKey(service, index = 0) {
  const id = service?.id ?? service?.name ?? 'svc'
  const day = Number(service?.day_number) || 1
  return `${id}|d${day}|i${index}`
}

export function parseDurationMinutes(service) {
  if (!service) return 0
  if (typeof service.duration_minutes === 'number' && service.duration_minutes > 0) {
    return Math.floor(service.duration_minutes)
  }
  const d = service.duration
  if (typeof d === 'number' && d > 0) return Math.floor(d)
  if (typeof d === 'string') {
    let minutes = 0
    const hr = d.match(/(\d+(?:[.,]\d+)?)\s*hr/i)
    const min = d.match(/(\d+)\s*min/i)
    if (hr) minutes += Math.round(parseFloat(hr[1].replace(',', '.')) * 60)
    if (min) minutes += parseInt(min[1], 10)
    if (!hr && !min) {
      const num = d.match(/(\d+)/)
      if (num) minutes += parseInt(num[1], 10)
    }
    return minutes
  }
  return 0
}

/** Normalize UI time object / string → { startHHMM, endHHMM, slot } */
export function normalizeTimeSelection(timeVal, durationMinutes = 0) {
  if (!timeVal) return null
  const dur = Math.max(0, Number(durationMinutes) || 0)
  if (typeof timeVal === 'object' && (timeVal.start || timeVal.slot || timeVal.slotStart || timeVal.time)) {
    const start = toHHMM(
      timeVal.start ||
        timeVal.slotStart ||
        timeVal.time ||
        extractStartFromSlot(timeVal.slot),
    )
    // Prefer start + service duration over slot window end (API slots often span the
    // full cart / availability window, which must not paint onto every service).
    const end =
      (start && dur > 0 ? addMinutesHHMM(start, dur) : null) ||
      toHHMM(timeVal.end) ||
      toHHMM(timeVal.slotEnd) ||
      toHHMM(timeVal.endTime) ||
      null
    return {
      start,
      end,
      slot: timeVal.slot || (start && end ? `${start}-${end}` : start),
    }
  }
  const raw = String(timeVal)
  const start = toHHMM(extractStartFromSlot(raw) || raw)
  if (!start) return null
  const end = dur > 0 ? addMinutesHHMM(start, dur) : null
  return { start, end, slot: raw }
}

export function toHHMM(timeStr) {
  if (!timeStr) return null
  const s = String(timeStr).trim()
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
    const [h, m] = s.split(':')
    return `${String(parseInt(h, 10)).padStart(2, '0')}:${m}`
  }
  const match = s.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
  if (!match) return null
  let hour = parseInt(match[1], 10)
  const minutes = match[2]
  const period = (match[3] || '').toUpperCase()
  if (period === 'PM' && hour < 12) hour += 12
  if (period === 'AM' && hour === 12) hour = 0
  return `${String(hour).padStart(2, '0')}:${minutes}`
}

function extractStartFromSlot(slot) {
  if (!slot) return null
  const part = String(slot).split(/\s*[-–—]\s*/)[0]?.trim()
  return part || null
}

export function addMinutesHHMM(hhmm, add) {
  const [h, m] = String(hhmm).split(':').map(Number)
  const total = (h || 0) * 60 + (m || 0) + Math.max(0, add || 0)
  const nh = Math.floor(total / 60) % 24
  const nm = total % 60
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`
}

export function timeToMinutes(hhmm) {
  const t = toHHMM(hhmm)
  if (!t) return null
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function rangesOverlap(startA, endA, startB, endB) {
  const a0 = timeToMinutes(startA)
  const a1 = timeToMinutes(endA)
  const b0 = timeToMinutes(startB)
  const b1 = timeToMinutes(endB)
  if ([a0, a1, b0, b1].some((v) => v == null)) return false
  return a0 < b1 && b0 < a1
}

/**
 * Build segment schedule for services.
 * continuous → chain from startTime
 * per_service → use serviceTimeSelections[key]
 */
export function buildServiceSegmentSchedule({
  services = [],
  schedulingMode = SCHEDULING_MODE_CONTINUOUS,
  startTime = null,
  serviceTimeSelections = {},
  appointmentDate = null,
}) {
  const list = Array.isArray(services) ? services : []
  const perService = schedulingMode === SCHEDULING_MODE_PER_SERVICE
  let cursor = null
  if (!perService) {
    const norm = normalizeTimeSelection(startTime)
    cursor = norm?.start || toHHMM(startTime)
  }

  const segments = []
  for (let index = 0; index < list.length; index++) {
    const service = list[index]
    const key = serviceScheduleKey(service, index)
    const duration = parseDurationMinutes(service)
    let start = null
    let end = null
    let date = appointmentDate || null

    if (perService) {
      const sel = serviceTimeSelections?.[key] || serviceTimeSelections?.[service.id]
      const norm = normalizeTimeSelection(sel, duration)
      start = norm?.start || null
      end = norm?.end || (start ? addMinutesHHMM(start, duration) : null)
      date = sel?.date || service.scheduled_date || appointmentDate || null
    } else {
      start = cursor
      end = start ? addMinutesHHMM(start, duration) : null
      if (end) cursor = end
    }

    segments.push({
      key,
      index,
      service,
      date,
      start_time: start,
      end_time: end,
      duration_minutes: duration,
    })
  }
  return segments
}

export function validatePerServiceSelections({
  services = [],
  serviceTimeSelections = {},
  appointmentDate = null,
  dayNumber = null,
  requireAll = true,
  requireSameDate = false,
}) {
  const list = (Array.isArray(services) ? services : []).filter((s) => {
    if (dayNumber == null) return true
    return (Number(s.day_number) || 1) === Number(dayNumber)
  })

  if (list.length === 0) {
    return { ok: false, error: 'No services to schedule.' }
  }

  const segments = []
  for (let i = 0; i < services.length; i++) {
    const service = services[i]
    if (dayNumber != null && (Number(service.day_number) || 1) !== Number(dayNumber)) continue
    const key = serviceScheduleKey(service, i)
    const duration = parseDurationMinutes(service)
    const sel = serviceTimeSelections?.[key]
    const norm = normalizeTimeSelection(sel, duration)
    if (!norm?.start) {
      // While picking times one-by-one, only validate overlaps among already-chosen slots
      if (requireAll) {
        return {
          ok: false,
          error: `Please select a time for "${service.name || 'service'}".`,
        }
      }
      continue
    }
    const date = sel?.date || appointmentDate
    if (requireAll && !date) {
      return {
        ok: false,
        error: `Please select a date for "${service.name || 'service'}".`,
      }
    }
    segments.push({
      key,
      service,
      professionalId:
        service.professional?.id ||
        service.selectedProfessional?.id ||
        service.assignedProfessional?.id ||
        service.professional_id ||
        null,
      date,
      start: norm.start,
      end: norm.end || addMinutesHHMM(norm.start, duration),
    })
  }

  if (requireAll && segments.length === 0) {
    return { ok: false, error: 'Please select a time for each service.' }
  }

  // Reschedule by-service: all services must stay on one calendar date (gaps OK)
  if (requireSameDate && segments.length > 1) {
    const dates = [
      ...new Set(
        segments
          .map((s) => (s.date ? String(s.date).slice(0, 10) : ''))
          .filter(Boolean),
      ),
    ]
    if (dates.length > 1) {
      return {
        ok: false,
        error: 'All services must be on the same date. Pick times on one day only.',
      }
    }
  }

  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      const a = segments[i]
      const b = segments[j]
      if (a.date && b.date && String(a.date).slice(0, 10) !== String(b.date).slice(0, 10)) {
        const bothIso =
          /^\d{4}-\d{2}-\d{2}/.test(String(a.date)) &&
          /^\d{4}-\d{2}-\d{2}/.test(String(b.date))
        // Different dates: skip overlap check unless same-date is required
        if (bothIso && !requireSameDate) continue
        if (bothIso && requireSameDate) {
          return {
            ok: false,
            error: 'All services must be on the same date. Pick times on one day only.',
          }
        }
      }
      // Customer cannot be in two services at once (any professionals)
      if (rangesOverlap(a.start, a.end, b.start, b.end)) {
        return {
          ok: false,
          error: `Times for "${a.service.name}" and "${b.service.name}" overlap. Choose different times.`,
        }
      }
    }
  }

  return { ok: true, segments }
}

export function areAllServicesTimed(services = [], serviceTimeSelections = {}, dayNumber = null) {
  const list = Array.isArray(services) ? services : []
  for (let i = 0; i < list.length; i++) {
    const service = list[i]
    if (dayNumber != null && (Number(service.day_number) || 1) !== Number(dayNumber)) continue
    const key = serviceScheduleKey(service, i)
    const norm = normalizeTimeSelection(serviceTimeSelections?.[key], parseDurationMinutes(service))
    if (!norm?.start) return false
  }
  return list.length > 0
}

/** Earliest start among selections (for parent appointment start_time). */
export function earliestSelectionStart(serviceTimeSelections = {}) {
  let best = null
  let bestMin = Infinity
  Object.values(serviceTimeSelections || {}).forEach((sel) => {
    const norm = normalizeTimeSelection(sel)
    const mins = timeToMinutes(norm?.start)
    if (mins != null && mins < bestMin) {
      bestMin = mins
      best = norm.start
    }
  })
  return best
}

export function latestSelectionEnd(serviceTimeSelections = {}, services = []) {
  let best = null
  let bestMin = -1
  const list = Array.isArray(services) ? services : []
  list.forEach((service, index) => {
    const key = serviceScheduleKey(service, index)
    const sel = serviceTimeSelections?.[key]
    const duration = parseDurationMinutes(service)
    const norm = normalizeTimeSelection(sel, duration)
    const end = norm?.end || (norm?.start ? addMinutesHHMM(norm.start, duration) : null)
    const mins = timeToMinutes(end)
    if (mins != null && mins > bestMin) {
      bestMin = mins
      best = end
    }
  })
  return best
}

/** Stamp scheduled_* onto services for createAppointment. */
export function applyScheduleToServices(services = [], serviceTimeSelections = {}, appointmentDate = null) {
  return (Array.isArray(services) ? services : []).map((service, index) => {
    const key = serviceScheduleKey(service, index)
    const duration = parseDurationMinutes(service)
    const sel = serviceTimeSelections?.[key]
    const norm = normalizeTimeSelection(sel, duration)
    if (!norm?.start) return { ...service }
    return {
      ...service,
      scheduled_date: sel?.date || appointmentDate || service.scheduled_date || null,
      scheduled_start_time: norm.start,
      scheduled_end_time: norm.end || addMinutesHHMM(norm.start, duration),
    }
  })
}
