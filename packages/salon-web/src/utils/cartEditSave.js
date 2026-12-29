/**
 * Patch one cart line from booking UI state, then caller returns to cart.
 */
import { getSelectedSalonId } from './salonScope'
import { buildCartItemPayload } from './cartPayload'
import { updateCartItem } from '../services/cartService'

function hmToMinutes(hhmm) {
  const start = toHm(hhmm)
  if (!start) return null
  const [h, m] = start.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

function toHm(value) {
  if (value == null || value === '') return null
  if (typeof value === 'object') {
    // Prefer explicit start/time — never a display range in `slot` ("2:00 PM - 4:00 PM").
    return toHm(
      value.startTime ||
        value.start_time ||
        value.start ||
        value.time ||
        value.slotStart ||
        value.slot ||
        '',
    )
  }
  const s = String(value).trim()
  if (!s) return null
  // Range labels → first clock ("2:00 PM - 4:00 PM" → "2:00 PM")
  const range = s.match(/(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i)
  const focus = range ? range[1] : s
  const m12 = focus.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i)
  if (m12) {
    let h = parseInt(m12[1], 10)
    const min = m12[2]
    const period = m12[3].toUpperCase()
    if (period === 'PM' && h !== 12) h += 12
    if (period === 'AM' && h === 12) h = 0
    return `${String(h).padStart(2, '0')}:${min}`
  }
  const m24 = focus.match(/^(\d{1,2}):(\d{2})/)
  if (m24) return `${String(m24[1]).padStart(2, '0')}:${m24[2]}`
  return null
}

function addMinutesHm(hhmm, add) {
  const start = toHm(hhmm)
  if (!start) return null
  const [h, m] = start.split(':').map(Number)
  const total = h * 60 + m + Math.max(0, Number(add) || 0)
  // Do not wrap past midnight — backend rejects end_time <= start_time on the same date.
  if (total >= 24 * 60) {
    return '23:59'
  }
  const nh = Math.floor(total / 60)
  const nm = total % 60
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`
}

function serviceDurationMinutes(service) {
  return (
    Number(service?.duration_minutes) ||
    Number(service?.durationMinutes) ||
    parseInt(String(service?.duration || '').replace(/\D/g, ''), 10) ||
    60
  )
}

function serviceDayNumber(service) {
  return Number(service?.day_number ?? service?.dayNumber) || 1
}

/** Ensure daySelections carry HH:mm strings (backend rejects null). */
function coerceDaySelections(daySelections = [], services = []) {
  const list = Array.isArray(daySelections) ? daySelections : []
  if (!list.length) return []
  return list
    .map((sel, idx) => {
      const dayNumber = Number(sel?.dayNumber ?? sel?.day_number) || idx + 1
      const daySvcs = (services || []).filter(
        (s) => Number(s?.day_number ?? s?.dayNumber) === dayNumber,
      )
      const start =
        sel?.startTime ||
        sel?.start_time ||
        (typeof sel?.time === 'string' ? sel.time : null) ||
        sel?.time?.start ||
        sel?.time?.time ||
        sel?.time?.startTime ||
        daySvcs[0]?.scheduled_start_time ||
        daySvcs[0]?.startTime ||
        daySvcs[0]?.start_time ||
        null
      const end =
        sel?.endTime ||
        sel?.end_time ||
        sel?.time?.end ||
        sel?.time?.endTime ||
        daySvcs[daySvcs.length - 1]?.scheduled_end_time ||
        daySvcs[daySvcs.length - 1]?.endTime ||
        daySvcs[daySvcs.length - 1]?.end_time ||
        null
      const date =
        sel?.date ||
        daySvcs[0]?.scheduled_date ||
        daySvcs[0]?.date ||
        null
      return {
        dayNumber,
        date,
        startTime: start,
        endTime: end,
        time: start
          ? { slot: start, time: start, start, ...(end ? { end, endTime: end } : {}) }
          : sel?.time || null,
      }
    })
    .filter((d) => d.date)
}

/**
 * Duration-split "Day 1 / Day 2" labels follow visit order by date.
 * If Day 1 is later than Day 2, renumber so earlier date = Day 1.
 */
export function reorderDurationSplitByDate(services = [], daySelections = []) {
  const sels = Array.isArray(daySelections) ? daySelections.filter((d) => d?.date) : []
  if (sels.length < 2) {
    return { services, daySelections: sels }
  }

  const dateKey = (value) => String(value || '').slice(0, 10)
  const buckets = sels.map((sel, idx) => {
    const oldDay = Number(sel?.dayNumber ?? sel?.day_number) || idx + 1
    return {
      oldDay,
      date: dateKey(sel?.date),
      sel,
    }
  })

  let needsReorder = false
  for (let i = 1; i < buckets.length; i += 1) {
    if (buckets[i].date && buckets[i - 1].date && buckets[i].date < buckets[i - 1].date) {
      needsReorder = true
      break
    }
  }
  if (!needsReorder) {
    return { services, daySelections: sels }
  }

  buckets.sort((a, b) => {
    if (a.date === b.date) return a.oldDay - b.oldDay
    return a.date < b.date ? -1 : 1
  })

  const oldToNew = new Map()
  buckets.forEach((bucket, index) => {
    oldToNew.set(bucket.oldDay, index + 1)
  })

  const nextSelections = buckets.map((bucket, index) => ({
    ...bucket.sel,
    dayNumber: index + 1,
    day_number: index + 1,
  }))

  const nextServices = (services || []).map((service) => {
    if (!service) return service
    const oldDay = Number(service?.day_number ?? service?.dayNumber) || 1
    const nextDay = oldToNew.get(oldDay) || oldDay
    return {
      ...service,
      day_number: nextDay,
      dayNumber: nextDay,
    }
  })

  return { services: nextServices, daySelections: nextSelections }
}

/**
 * Write daySelections onto services.
 * When preserveEarlierSameDay + focus index: keep earlier same-day services,
 * apply the selected time from focus onward (Fix issue / Change time on one row).
 */
function stampServicesFromDaySelections(
  services = [],
  daySelections = [],
  fallbackDate = '',
  fallbackTime = null,
  {
    preserveEarlierSameDay = false,
    focusServiceIndex = null,
    focusServiceId = null,
    focusDayNumber = null,
  } = {},
) {
  const byDay = new Map()
  ;(daySelections || []).forEach((sel, idx) => {
    const dayNumber = Number(sel?.dayNumber ?? sel?.day_number) || idx + 1
    byDay.set(dayNumber, sel)
  })

  let focusIndex = Number(focusServiceIndex)
  if (
    (!Number.isFinite(focusIndex) || focusIndex < 0) &&
    focusServiceId != null &&
    focusServiceId !== ''
  ) {
    focusIndex = (services || []).findIndex(
      (s) => String(s?.id || s?.serviceId || s?.service_id) === String(focusServiceId),
    )
  }
  const focusDay =
    Number(focusDayNumber) ||
    (Number.isFinite(focusIndex) && focusIndex >= 0
      ? serviceDayNumber(services[focusIndex])
      : null)
  const preserve =
    preserveEarlierSameDay &&
    Number.isFinite(focusIndex) &&
    focusIndex >= 0 &&
    Number.isFinite(focusDay) &&
    focusDay > 0

  const focusSel = preserve ? byDay.get(focusDay) || null : null
  const selectedFocusStart =
    (preserve &&
      (toHm(focusSel?.startTime || focusSel?.start_time) ||
        toHm(typeof focusSel?.time === 'string' ? focusSel.time : null) ||
        toHm(focusSel?.time?.start || focusSel?.time?.time || focusSel?.time?.startTime) ||
        toHm(fallbackTime))) ||
    null
  const selectedFocusDate =
    (preserve &&
      String(focusSel?.date || fallbackDate || '').slice(0, 10)) ||
    ''

  // When Fix issue picks a start that cannot follow the previous service on the
  // same calendar day (overfull Day 2 → keratin at 17:00), keep earlier rows
  // untouched and move focus+later to the chosen date/time — do NOT clamp back
  // to previous.end (that recreates "outside working hours").
  let splitFocusToOwnVisit = false
  if (preserve && selectedFocusStart && Number.isFinite(focusIndex) && focusIndex > 0) {
    const prev = services[focusIndex - 1]
    if (prev && serviceDayNumber(prev) === focusDay) {
      const prevDate = String(prev.scheduled_date || prev.date || '').slice(0, 10)
      const prevStart = toHm(prev.scheduled_start_time || prev.startTime || prev.start_time)
      const prevEnd =
        toHm(prev.scheduled_end_time || prev.endTime || prev.end_time) ||
        (prevStart ? addMinutesHm(prevStart, serviceDurationMinutes(prev)) : null)
      const selMin = hmToMinutes(selectedFocusStart)
      const prevMin = hmToMinutes(prevEnd)
      const dateChanged =
        Boolean(selectedFocusDate) &&
        Boolean(prevDate) &&
        selectedFocusDate !== prevDate
      const startsBeforePrev =
        Number.isFinite(selMin) && Number.isFinite(prevMin) && selMin < prevMin
      splitFocusToOwnVisit = dateChanged || startsBeforePrev
    }
  }

  const cursorByDay = new Map()
  let splitDayNumber = null
  if (splitFocusToOwnVisit) {
    const maxDay = (services || []).reduce(
      (max, s) => Math.max(max, serviceDayNumber(s)),
      0,
    )
    splitDayNumber = maxDay + 1
  }

  return (services || []).map((service, index) => {
    if (!service) return service
    const dayNumber = serviceDayNumber(service)
    const sel = byDay.get(dayNumber) || null
    const nextDate = sel?.date || fallbackDate || service.scheduled_date || service.date || null
    const duration = serviceDurationMinutes(service)
    const sameFocusDay = preserve && dayNumber === focusDay

    // Keep earlier same-day services completely unchanged (date + time).
    if (sameFocusDay && index < focusIndex) {
      const start =
        toHm(service.scheduled_start_time || service.startTime || service.start_time) || null
      const end =
        (start ? addMinutesHm(start, duration) : null) ||
        toHm(service.scheduled_end_time || service.endTime || service.end_time)
      if (end && !splitFocusToOwnVisit) cursorByDay.set(dayNumber, end)
      return {
        ...service,
        scheduled_start_time: start,
        startTime: start,
        scheduled_end_time: end,
        endTime: end,
      }
    }

    let start = null
    let stampedDay = dayNumber
    let stampedDate = nextDate

    if (sameFocusDay && index === focusIndex) {
      start = selectedFocusStart ||
        toHm(service.scheduled_start_time || service.startTime) ||
        null
      if (splitFocusToOwnVisit) {
        stampedDay = splitDayNumber
        stampedDate = selectedFocusDate || nextDate
      } else {
        // Same visit continuum: start at max(selected, previous end).
        const prevEnd = cursorByDay.get(dayNumber)
        const startMin = hmToMinutes(start)
        const prevMin = hmToMinutes(prevEnd)
        if (
          start &&
          prevEnd &&
          Number.isFinite(startMin) &&
          Number.isFinite(prevMin) &&
          startMin < prevMin
        ) {
          start = prevEnd
        }
      }
    } else if (sameFocusDay && index > focusIndex) {
      if (splitFocusToOwnVisit) {
        stampedDay = splitDayNumber
        stampedDate = selectedFocusDate || nextDate
        start = cursorByDay.get(splitDayNumber) || selectedFocusStart
      } else {
        start = cursorByDay.get(dayNumber) || null
      }
    } else {
      start =
        toHm(sel?.startTime || sel?.start_time) ||
        toHm(typeof sel?.time === 'string' ? sel.time : null) ||
        toHm(sel?.time?.start || sel?.time?.time || sel?.time?.startTime) ||
        null
      if (!start && fallbackTime && dayNumber === 1) {
        start = toHm(fallbackTime)
      }
      if (!start) {
        start = toHm(service.scheduled_start_time || service.startTime || service.start_time)
      }
      if (start && cursorByDay.has(dayNumber)) {
        start = cursorByDay.get(dayNumber)
      }
    }

    let end = null
    if (start) {
      end = addMinutesHm(start, duration)
      const startMin = hmToMinutes(start)
      const endMin = hmToMinutes(end)
      if (
        Number.isFinite(startMin) &&
        Number.isFinite(endMin) &&
        endMin <= startMin
      ) {
        end = '23:59'
        if (hmToMinutes(end) <= startMin) {
          start = '23:00'
          end = '23:59'
        }
      }
      const cursorKey = splitFocusToOwnVisit && index >= focusIndex ? splitDayNumber : stampedDay
      cursorByDay.set(cursorKey, end || start)
    }

    return {
      ...service,
      day_number: stampedDay,
      dayNumber: stampedDay,
      scheduled_date: stampedDate,
      date: stampedDate,
      scheduled_start_time: start,
      startTime: start,
      scheduled_end_time: end,
      endTime: end,
    }
  })
}

function buildServiceTimeSelectionsFromServices(services = []) {
  const out = {}
  ;(services || []).forEach((service, index) => {
    const id = service?.id || service?.serviceId || service?.service_id
    if (!id) return
    const start = toHm(service?.scheduled_start_time || service?.startTime)
    if (!start) return
    const end = toHm(service?.scheduled_end_time || service?.endTime)
    const date = service?.scheduled_date || service?.date || null
    const key = `${id}|d${serviceDayNumber(service)}|i${index}`
    const payload = {
      date,
      start,
      time: start,
      slot: start,
      ...(end ? { end, endTime: end } : {}),
    }
    out[key] = payload
    out[String(id)] = payload
  })
  return out
}

function rebuildDaySelectionsFromServices(services = [], previous = []) {
  const byDay = new Map()
  ;(services || []).forEach((service) => {
    const dayNumber = serviceDayNumber(service)
    if (!byDay.has(dayNumber)) byDay.set(dayNumber, [])
    byDay.get(dayNumber).push(service)
  })
  const days = [...byDay.keys()].sort((a, b) => a - b)
  if (!days.length) return previous || []
  return days.map((dayNumber) => {
    const list = byDay.get(dayNumber) || []
    const prev = (previous || []).find(
      (d) => Number(d?.dayNumber ?? d?.day_number) === dayNumber,
    )
    const start = toHm(list[0]?.scheduled_start_time || list[0]?.startTime)
    const end = toHm(
      list[list.length - 1]?.scheduled_end_time || list[list.length - 1]?.endTime,
    )
    const date = list[0]?.scheduled_date || list[0]?.date || prev?.date || null
    return {
      dayNumber,
      date,
      startTime: start,
      endTime: end,
      time: start
        ? { slot: start, time: start, start, ...(end ? { end, endTime: end } : {}) }
        : prev?.time || null,
    }
  })
}

export async function saveCartItemEdit({
  editingCartItemId,
  services = [],
  deal = null,
  daySelections = [],
  serviceTimeSelections = null,
  date = '',
  time = null,
  specialist = null,
  salonId = null,
  preserveEarlierSameDay = false,
  focusServiceIndex = null,
  focusServiceId = null,
  focusDayNumber = null,
} = {}) {
  if (!editingCartItemId) {
    throw new Error('Missing cart item to update')
  }
  const sid = salonId || getSelectedSalonId()
  if (!sid) throw new Error('Salon is required')

  let safeDaySelections = coerceDaySelections(daySelections, services)
  let workingServices = services

  // Stamp before day reorder so focus index/id still match the UI selection.
  const stampedServices = stampServicesFromDaySelections(
    workingServices,
    safeDaySelections,
    date || '',
    time,
    {
      preserveEarlierSameDay,
      focusServiceIndex,
      focusServiceId,
      focusDayNumber,
    },
  )
  workingServices = stampedServices
  safeDaySelections = rebuildDaySelectionsFromServices(workingServices, safeDaySelections)

  // Fix issue may split focus+later onto a new calendar visit — bump total_days.
  const maxDayNumber = workingServices.reduce(
    (max, s) => Math.max(max, Number(s?.day_number || s?.dayNumber) || 1),
    1,
  )
  let workingDeal = deal
  if (
    deal?.isDurationSplit &&
    maxDayNumber > (Number(deal?.total_days) || 1)
  ) {
    workingDeal = { ...deal, total_days: maxDayNumber }
  }

  if (workingDeal?.isDurationSplit) {
    // Keep Day 1 = earlier calendar visit after independent day edits.
    const reordered = reorderDurationSplitByDate(workingServices, safeDaySelections)
    workingServices = reordered.services
    safeDaySelections = reordered.daySelections
    const daysAfter = workingServices.reduce(
      (max, s) => Math.max(max, Number(s?.day_number || s?.dayNumber) || 1),
      1,
    )
    if (daysAfter > (Number(workingDeal?.total_days) || 1)) {
      workingDeal = { ...workingDeal, total_days: daysAfter }
    }
  } else {
    for (let i = 1; i < safeDaySelections.length; i += 1) {
      const prev = String(safeDaySelections[i - 1]?.date || '').slice(0, 10)
      const curr = String(safeDaySelections[i]?.date || '').slice(0, 10)
      if (prev && curr && curr <= prev) {
        throw new Error(
          `Day ${i + 1} must be after Day ${i}. Choose an earlier date for Day ${i} or a later date for Day ${i + 1}.`,
        )
      }
    }
  }

  const fallbackDate =
    date ||
    safeDaySelections[0]?.date ||
    workingServices.find((s) => s?.scheduled_date || s?.date)?.scheduled_date ||
    workingServices.find((s) => s?.date)?.date ||
    ''
  const fallbackTime =
    time ||
    safeDaySelections[0]?.startTime ||
    workingServices.find((s) => s?.scheduled_start_time || s?.startTime)?.scheduled_start_time ||
    workingServices.find((s) => s?.startTime)?.startTime ||
    null

  // Always rebuild from stamped services. An empty `{}` from the booking UI is truthy
  // and would skip this, letting cartPayload re-cascade the whole day from daySel
  // (and overflow past midnight → "end_time must be after start_time").
  // Stamped services are source of truth after preserve/clamp.
  const stampedSelections = buildServiceTimeSelectionsFromServices(workingServices)

  const payload = buildCartItemPayload({
    services: workingServices,
    salonId: sid,
    deal: workingDeal,
    date: fallbackDate,
    time: fallbackTime,
    daySelections: safeDaySelections,
    serviceTimeSelections: stampedSelections,
    specialist,
  })
  await updateCartItem(editingCartItemId, payload, sid)
  return payload
}
