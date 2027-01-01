/**
 * Build backend cart item payloads from local booking UI state.
 * Cart drafts do NOT lock slots.
 */

const toTimeHm = (value) => {
  if (!value) return null
  if (typeof value === 'object') {
    // Prefer explicit start/time fields over display slot ranges ("9:00 am - 9:30 am").
    const raw =
      value.startTime ||
      value.start_time ||
      value.start ||
      value.time ||
      value.slotStart ||
      value.slot ||
      ''
    return toTimeHm(raw)
  }
  const s = String(value).trim()
  if (!s) return null
  // Range labels → first clock time
  const range = s.match(/(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i)
  const focus = range ? range[1] : s
  const m24 = focus.match(/^(\d{1,2}):(\d{2})/)
  if (m24 && !/[ap]m/i.test(focus)) {
    return `${String(m24[1]).padStart(2, '0')}:${m24[2]}`
  }
  const m12 = focus.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i)
  if (!m12) return null
  let h = parseInt(m12[1], 10)
  const min = m12[2]
  const period = m12[3].toUpperCase()
  if (period === 'PM' && h !== 12) h += 12
  if (period === 'AM' && h === 12) h = 0
  return `${String(h).padStart(2, '0')}:${min}`
}

const addMinutesHm = (hm, minutes) => {
  if (!hm) return null
  const [h, m] = hm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  const total = h * 60 + m + (Number(minutes) || 0)
  // Do not wrap past midnight — backend rejects end_time <= start_time.
  if (total >= 24 * 60) return '23:59'
  const hh = Math.floor(total / 60)
  const mm = total % 60
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

const parseDurationMinutes = (service) => {
  const n =
    Number(service?.duration_minutes) ||
    Number(service?.durationMinutes) ||
    parseInt(String(service?.duration || '').replace(/\D/g, ''), 10) ||
    0
  return n > 0 ? n : 60
}

/** Must match serviceScheduling.serviceScheduleKey */
const serviceKey = (service, index = 0) => {
  const id = service?.id ?? service?.serviceId ?? service?.name ?? 'svc'
  const day = Number(service?.day_number || service?.dayNumber) || 1
  return `${id}|d${day}|i${index}`
}

const isAllowAnyService = (service) =>
  service?.allowAnyProfessional === true ||
  service?.selectedProfessional?.id === 'any' ||
  service?.professional?.id === 'any'

/** Prefer auto-assigned pro when user chose Any / Auto-assign. */
const resolvePro = (service, fallbackPro) => {
  const allowAny = isAllowAnyService(service)
  const assigned =
    service?.assignedProfessional ||
    (service?.autoAssignedProfessionalId
      ? { id: service.autoAssignedProfessionalId, name: service.assignedProfessionalName }
      : null)
  if (allowAny && assigned?.id && assigned.id !== 'any') {
    return {
      id: String(assigned.id),
      name: assigned.name || assigned.full_name || null,
      allowAny: true,
    }
  }
  // Prefer the user's latest pick (selectedProfessional) over a hydrated
  // `professional` snapshot that can stay stale after Change pro.
  const pro =
    (!allowAny && (service?.selectedProfessional || service?.professional)) ||
    (!allowAny && fallbackPro) ||
    assigned ||
    null
  const id = pro?.id
  if (!id || id === 'any') {
    return { id: null, name: null, allowAny: true }
  }
  return {
    id: String(id),
    name: pro.name || pro.full_name || null,
    allowAny,
  }
}

const findDaySelection = (daySelections, dayNumber) => {
  if (!Array.isArray(daySelections) || !daySelections.length) return null
  const byNum = daySelections.find(
    (d) => Number(d?.dayNumber || d?.day_number) === dayNumber,
  )
  if (byNum) return byNum
  return daySelections[dayNumber - 1] || null
}

/**
 * @param {object} opts
 * @param {object[]} opts.services
 * @param {string} opts.salonId
 * @param {object|null} opts.deal
 * @param {string} [opts.date]
 * @param {any} [opts.time]
 * @param {object[]} [opts.daySelections]
 * @param {object} [opts.serviceTimeSelections]
 * @param {object|null} [opts.specialist]
 * @param {object|null} [opts.pricing]
 */
export function buildCartItemPayload({
  services = [],
  salonId,
  deal = null,
  date = '',
  time = null,
  daySelections = [],
  serviceTimeSelections = null,
  specialist = null,
  pricing = null,
}) {
  if (!salonId) throw new Error('salonId is required for cart items')
  if (!Array.isArray(services) || services.length === 0) {
    throw new Error('At least one service is required')
  }

  const isOffer = Boolean(deal?.id && !deal?.isDurationSplit)
  const isMultiDay =
    Boolean(deal?.isDurationSplit) ||
    Number(deal?.total_days) > 1 ||
    (Array.isArray(daySelections) && daySelections.length > 1)

  const bookingType = isOffer ? 'offer' : isMultiDay ? 'multi_day' : 'normal'
  const hasPerServiceTimes =
    serviceTimeSelections &&
    typeof serviceTimeSelections === 'object' &&
    Object.keys(serviceTimeSelections).length > 0
  const schedulingMode =
    deal?.schedulingMode ||
    (hasPerServiceTimes ||
    services.some((s) => s?.scheduled_date || s?.scheduled_start_time)
      ? 'per_service'
      : 'continuous')

  // Cascade continuous start times per day (same as confirm booking).
  const cursorByDay = new Map()

  const mappedServices = services.map((service, index) => {
    const durationMinutes = parseDurationMinutes(service)
    // IMPORTANT: missing day_number means day 1 — never use array index
    const dayNumber = Number(service?.day_number || service?.dayNumber) || 1
    const daySel = findDaySelection(daySelections, dayNumber)
    const key = serviceKey(service, index)
    const perSvcSel =
      (serviceTimeSelections &&
        (serviceTimeSelections[key] || serviceTimeSelections[String(service?.id)])) ||
      null

    // Prefer daySelections / top-level date over hydrated scheduled_* so cart
    // "Change time/date" actually overwrites the previous slot.
    const fromDaySel = toTimeHm(
      daySel?.time || daySel?.startTime || daySel?.start_time,
    )
    const fromScheduled = toTimeHm(
      service?.scheduled_start_time || service?.scheduledStartTime,
    )
    const svcDate =
      perSvcSel?.date ||
      daySel?.date ||
      service?.scheduled_date ||
      (isMultiDay ? null : date) ||
      date ||
      null

    let startTime =
      // Prefer explicit start/time over display slot ranges.
      toTimeHm(perSvcSel?.time || perSvcSel?.start || perSvcSel?.slotStart || perSvcSel?.slot || perSvcSel) ||
      fromDaySel ||
      fromScheduled ||
      toTimeHm(time) ||
      null

    // Continuous: stack services on the same day from the day start.
    // When daySel drives the day (Change time), always cascade after the first
    // service even if stale scheduled_start_time is still on the object.
    // Skip cascade when per-service stamped times are present (Fix issue preserve).
    if (!perSvcSel && startTime) {
      if (cursorByDay.has(dayNumber) && (fromDaySel || !fromScheduled)) {
        startTime = cursorByDay.get(dayNumber)
      }
    } else if (!startTime && cursorByDay.has(dayNumber)) {
      startTime = cursorByDay.get(dayNumber)
    }

    let endTime =
      toTimeHm(perSvcSel?.end || perSvcSel?.endTime || perSvcSel?.slotEnd) ||
      // Ignore stale scheduled/day ends when daySel provided a new start.
      (!fromDaySel
        ? toTimeHm(service?.scheduled_end_time || service?.scheduledEndTime)
        : null) ||
      (!fromDaySel ? toTimeHm(daySel?.endTime || daySel?.end_time) : null) ||
      addMinutesHm(startTime, durationMinutes)

    // Guarantee end_time > start_time (recompute if stamped/stale end is invalid).
    if (startTime && endTime) {
      const [sh, sm] = String(startTime).split(':').map(Number)
      const [eh, em] = String(endTime).split(':').map(Number)
      const startMin = sh * 60 + sm
      const endMin = eh * 60 + em
      if (
        Number.isFinite(startMin) &&
        Number.isFinite(endMin) &&
        endMin <= startMin
      ) {
        endTime = addMinutesHm(startTime, durationMinutes)
      }
    }

    if (startTime) {
      cursorByDay.set(dayNumber, addMinutesHm(startTime, durationMinutes))
    }

    if (!startTime || !endTime) {
      throw new Error(
        `Missing time for “${service?.name || 'service'}” (day ${dayNumber}). Select date & time for every visit day, then try again.`,
      )
    }

    const resolved = resolvePro(service, specialist)
    const priceSnapshot =
      Number(service?.price_from ?? service?.price ?? service?.priceValuePKR) || 0
    const serviceName =
      service?.name || service?.serviceName || service?.title || 'Service'

    return {
      serviceId: String(service.id),
      name: serviceName,
      serviceName,
      professionalId: resolved.id,
      professionalName: resolved.name,
      allowAnyProfessional: resolved.allowAny || !resolved.id,
      date: svcDate,
      startTime,
      endTime,
      dayNumber,
      durationMinutes,
      priceSnapshot,
    }
  })

  const dayNumsFromServices = [
    ...new Set(mappedServices.map((s) => Number(s.dayNumber) || 1)),
  ].sort((a, b) => a - b)

  const buildDaySelFromServices = (dayNumber) => {
    const daySvcs = mappedServices.filter((s) => (Number(s.dayNumber) || 1) === dayNumber)
    if (!daySvcs.length) return null
    const startTime = daySvcs.map((s) => s.startTime).find(Boolean) || null
    const endTime =
      [...daySvcs].reverse().map((s) => s.endTime).find(Boolean) ||
      addMinutesHm(
        startTime,
        daySvcs.reduce((sum, s) => sum + (s.durationMinutes || 0), 0),
      )
    const date = daySvcs.map((s) => s.date).find(Boolean) || null
    if (!date || !startTime || !endTime) return null
    return { dayNumber, date, startTime, endTime }
  }

  let normalizedDaySelections
  if (Array.isArray(daySelections) && daySelections.length > 0) {
    normalizedDaySelections = daySelections
      .map((sel, idx) => {
        const dayNumber = Number(sel?.dayNumber || sel?.day_number) || idx + 1
        const fromServices = buildDaySelFromServices(dayNumber)
        const startTime =
          toTimeHm(sel?.startTime || sel?.start_time) ||
          toTimeHm(sel?.time) ||
          fromServices?.startTime ||
          null
        const endTime =
          toTimeHm(sel?.endTime || sel?.end_time) ||
          toTimeHm(sel?.time?.end || sel?.time?.endTime) ||
          fromServices?.endTime ||
          addMinutesHm(
            startTime,
            mappedServices
              .filter((s) => s.dayNumber === dayNumber)
              .reduce((sum, s) => sum + (s.durationMinutes || 0), 0),
          )
        const date = sel?.date || fromServices?.date || null
        if (!date || !startTime || !endTime) return null
        return { dayNumber, date, startTime, endTime }
      })
      .filter(Boolean)
  } else if (dayNumsFromServices.length > 1) {
    normalizedDaySelections = dayNumsFromServices
      .map((dayNumber) => buildDaySelFromServices(dayNumber))
      .filter(Boolean)
  } else {
    normalizedDaySelections = undefined
  }
  if (normalizedDaySelections && !normalizedDaySelections.length) {
    normalizedDaySelections = undefined
  }

  const pricingSnapshot = pricing
    ? {
        currency: pricing.currency || 'USD',
        subtotal: Number(pricing.subtotal ?? pricing.original ?? 0) || 0,
        discount: Number(pricing.discount ?? pricing.discountAmount ?? 0) || 0,
        tax: Number(pricing.tax ?? pricing.taxAmount ?? 0) || 0,
        total: Number(pricing.total ?? pricing.discounted ?? 0) || 0,
      }
    : {
        currency: 'USD',
        subtotal: mappedServices.reduce((s, x) => s + (x.priceSnapshot || 0), 0),
        discount: 0,
        tax: 0,
        total: mappedServices.reduce((s, x) => s + (x.priceSnapshot || 0), 0),
      }

  const payload = {
    bookingType,
    salonId: String(salonId),
    schedulingMode,
    services: mappedServices,
    pricingSnapshot,
  }

  if (isOffer) {
    payload.offerId = String(deal.id)
    const offerTitle =
      deal.title || deal.name || deal.offer_title || deal.offerTitle || 'Package offer'
    payload.title = offerTitle
    payload.offerTitle = offerTitle
    payload.packageManageMode = deal.package_manage_mode || deal.packageManageMode || 'all'
    const startsAt =
      deal.starts_at ||
      deal.startsAt ||
      deal.parentStartsAt ||
      deal.parent_starts_at ||
      null
    const endsAt =
      deal.ends_at ||
      deal.endsAt ||
      deal.parentEndsAt ||
      deal.parent_ends_at ||
      null
    // Persist offer validity so cart "Change time" can block outside dates.
    if (startsAt) payload.starts_at = startsAt
    if (endsAt) payload.ends_at = endsAt
    payload.offerPolicySnapshot = {
      allowCancel: deal.allowCancel !== false && deal.allow_cancel !== false,
      allowReschedule: deal.allowReschedule !== false && deal.allow_reschedule !== false,
      paymentMethods: deal.paymentMethods || deal.payment_methods || ['cash', 'card'],
      starts_at: startsAt,
      ends_at: endsAt,
      startsAt,
      endsAt,
    }
  } else if (isMultiDay) {
    payload.packageManageMode = 'per_day'
  } else if (mappedServices.length === 1) {
    payload.title = mappedServices[0].name
  }

  if (normalizedDaySelections?.length) {
    payload.daySelections = normalizedDaySelections
  }

  return payload
}

export function cartErrorFieldToEditor(code, field) {
  const f = String(field || '').toLowerCase()
  const c = String(code || '').toUpperCase()
  if (c === 'PROFESSIONAL_INACTIVE' || f.includes('professional')) return 'professional'
  if (c === 'SERVICE_INACTIVE' || f.includes('service')) return 'service'
  // Offer date-window errors (field: date) → change date/time, not offer meta
  if (
    (c === 'OFFER_INACTIVE' || c === 'OFFER_EXPIRED') &&
    (f === 'date' || f.includes('date'))
  ) {
    return 'datetime'
  }
  if (
    c === 'SLOT_TAKEN' ||
    c === 'SLOT_OUTSIDE_HOURS' ||
    c === 'CART_INTERNAL_CONFLICT' ||
    f.includes('time') ||
    f.includes('date')
  ) {
    return 'datetime'
  }
  if (c === 'OFFER_EXPIRED' || c === 'OFFER_INACTIVE' || f.includes('offer')) return 'offer'
  if (c === 'PRICE_CHANGED') return 'price'
  return 'item'
}
