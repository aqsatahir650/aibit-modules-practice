/** Helpers for cart UI: per-service rows + matching validate errors. */

import { reorderDurationSplitByDate } from './cartEditSave'

function toDisplayTime(value) {
  if (value == null || value === '') return ''
  if (typeof value === 'object') {
    return toDisplayTime(
      value.slotStart ||
        value.slot ||
        value.start ||
        value.startTime ||
        value.start_time ||
        value.time ||
        '',
    )
  }
  const s = String(value).trim()
  if (!s) return ''
  // "10:00:00" / "10:00" → HH:mm
  const m24 = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)
  if (m24) return `${String(m24[1]).padStart(2, '0')}:${m24[2]}`
  // ISO datetime → local HH:mm when possible
  if (s.includes('T')) {
    const m = s.match(/T(\d{2}):(\d{2})/)
    if (m) return `${m[1]}:${m[2]}`
  }
  return s
}

function resolveDayNumber(svc, index = 0) {
  const n = Number(svc?.dayNumber ?? svc?.day_number)
  if (Number.isFinite(n) && n > 0) return n
  return 1
}

function findDaySelection(daySelections, dayNumber) {
  if (!Array.isArray(daySelections) || !daySelections.length) return null
  const byNum = daySelections.find(
    (d) => Number(d?.dayNumber ?? d?.day_number) === dayNumber,
  )
  if (byNum) return byNum
  return daySelections[dayNumber - 1] || null
}

function resolveServiceDate(svc, daySel = null) {
  return (
    svc?.date ||
    svc?.scheduled_date ||
    svc?.scheduledDate ||
    svc?.appointment_date ||
    svc?.appointmentDate ||
    daySel?.date ||
    daySel?.scheduled_date ||
    null
  )
}

function resolveServiceStart(svc, daySel = null) {
  return (
    toDisplayTime(svc?.startTime) ||
    toDisplayTime(svc?.start_time) ||
    toDisplayTime(svc?.scheduled_start_time) ||
    toDisplayTime(svc?.scheduledStartTime) ||
    toDisplayTime(svc?.appointment_time) ||
    toDisplayTime(svc?.appointmentTime) ||
    toDisplayTime(daySel?.startTime) ||
    toDisplayTime(daySel?.start_time) ||
    toDisplayTime(daySel?.time) ||
    ''
  )
}

export function getCartItemDaySelections(item) {
  const raw = item?.daySelections || item?.day_selections
  return Array.isArray(raw) ? raw : []
}

export function getCartItemServices(item) {
  const raw = Array.isArray(item?.services)
    ? item.services
    : Array.isArray(item?.payload?.services)
      ? item.payload.services
      : []
  return raw
}

/** Max day number across services + daySelections (for Day N labels). */
export function getCartItemDayCount(item) {
  const services = getCartItemServices(item)
  const days = getCartItemDaySelections(item)
  let max = 1
  services.forEach((s, i) => {
    max = Math.max(max, resolveDayNumber(s, i))
  })
  days.forEach((d, i) => {
    const n = Number(d?.dayNumber ?? d?.day_number)
    max = Math.max(max, Number.isFinite(n) && n > 0 ? n : i + 1)
  })
  return max
}

export function getCartItemTitle(item) {
  const type = String(item?.bookingType || item?.booking_type || 'normal')
  if (type === 'offer' || item?.offerId || item?.offer_id) {
    return (
      item?.title ||
      item?.offerTitle ||
      item?.offer_title ||
      item?.name ||
      item?.offerName ||
      item?.offer_name ||
      item?.packageTitle ||
      item?.package_title ||
      'Package offer'
    )
  }
  if (type === 'multi_day') return 'Multi-day booking'
  const services = getCartItemServices(item)
  if (services.length === 1) {
    return (
      services[0]?.name ||
      services[0]?.serviceName ||
      services[0]?.service_name ||
      'Booking'
    )
  }
  return 'Booking'
}

function resolveServiceName(svc) {
  return (
    svc?.name ||
    svc?.serviceName ||
    svc?.service_name ||
    svc?.title ||
    null
  )
}

function resolveProfessionalName(svc) {
  return (
    svc?.professionalName ||
    svc?.professional_name ||
    svc?.assignedProfessionalName ||
    svc?.assigned_professional_name ||
    null
  )
}

function isAllowAny(svc) {
  return (
    svc?.allowAnyProfessional === true ||
    svc?.allow_any_professional === true
  )
}

/**
 * Format one cart service line for UI.
 * Shows Day N when the cart item spans multiple days (offer / multi-day).
 */
export function formatCartServiceLine(svc, { showDay = null } = {}) {
  const name = resolveServiceName(svc) || 'Service'
  const dayNumber = resolveDayNumber(svc)
  const date = resolveServiceDate(svc) || '—'
  const start = resolveServiceStart(svc)
  const allowAny = isAllowAny(svc)
  const proName = resolveProfessionalName(svc)
  let pro
  if (proName) {
    pro = proName
  } else if (svc?.professionalId || svc?.professional_id) {
    pro = 'Professional'
  } else {
    pro = 'Any professional'
  }
  const includeDay =
    showDay === true ||
    (showDay == null &&
      (dayNumber > 1 || svc?._showDay === true || Number(svc?._dayCount) > 1))
  const dayBit = includeDay ? `Day ${dayNumber} · ` : ''
  const timeBit = start ? ` · ${start}` : ''
  return {
    name,
    date,
    start,
    pro,
    dayNumber,
    subtitle: `${dayBit}${date}${timeBit} · ${pro}`,
    allowAny,
  }
}

/** Date is outside offer starts_at / ends_at — user should change date (backend field: date). */
export function isOfferDateWindowError(err) {
  const code = String(err?.code || '').toUpperCase()
  const field = String(err?.field || '').toLowerCase()
  const msg = String(err?.message || '').toLowerCase()
  const isOfferCode =
    code === 'OFFER_INACTIVE' ||
    code === 'OFFER_EXPIRED' ||
    code === 'OFFER_NOT_ACTIVE' ||
    code === 'OFFER_NOT_STARTED'
  if (!isOfferCode && !msg.includes('offer')) return false
  if (field === 'date' || field.includes('date')) return true
  return (
    msg.includes('before this offer starts') ||
    msg.includes('after this offer ends') ||
    msg.includes('selected date is before') ||
    msg.includes('selected date is after')
  )
}

/** Hard campaign block (inactive listing / not bookable) — not a date pick issue. */
export function isOfferCampaignError(err) {
  if (isOfferDateWindowError(err)) return false
  const code = String(err?.code || '').toUpperCase()
  const msg = String(err?.message || '').toLowerCase()
  return (
    code === 'OFFER_INACTIVE' ||
    code === 'OFFER_NOT_ACTIVE' ||
    code === 'OFFER_NOT_STARTED' ||
    code === 'OFFER_EXPIRED' ||
    msg.includes('not active yet') ||
    msg.includes('offer is not active') ||
    msg.includes('offer has expired') ||
    msg.includes('offer has ended')
  )
}

/** Package-level offer errors (exclude per-date window issues shown on service rows). */
export function getOfferCampaignErrors(errors = []) {
  return (Array.isArray(errors) ? errors : []).filter((err) => isOfferCampaignError(err))
}

/** Validate row can go to review/checkout — any failed validate is a hard block. */
export function isCartItemCheckoutable(row) {
  if (!row) return false
  if (row.ok === true) return true
  return false
}

/** Map validate errors onto services inside one cart item. */
export function matchErrorsToServices(services = [], errors = []) {
  const list = Array.isArray(services) ? services : []
  // Hard campaign errors stay at package level; date-window + slot errors go on rows
  const errs = (Array.isArray(errors) ? errors : []).filter((err) => !isOfferCampaignError(err))
  return list.map((svc, index) => {
    const sid = String(svc.serviceId || svc.service_id || '')
    const day = resolveDayNumber(svc, index)
    const matched = errs.filter((err) => {
      const esid = err?.serviceId != null ? String(err.serviceId) : ''
      const eday = err?.dayNumber != null ? Number(err.dayNumber) : null
      if (esid && sid && esid === sid) return true
      if (eday != null && eday === day && !esid) return true
      // Date-window offer errors without serviceId → first service (or matching day)
      if (isOfferDateWindowError(err) && !esid) {
        if (eday != null) return eday === day
        return index === 0
      }
      return false
    })
    return { service: svc, index, errors: matched }
  })
}

export function editorForServiceError(err) {
  const code = String(err?.code || '').toUpperCase()
  const field = String(err?.field || '').toLowerCase()
  if (code === 'PROFESSIONAL_INACTIVE' || field.includes('professional')) return 'professional'
  if (code === 'SERVICE_INACTIVE' || field.includes('service')) return 'service'
  if (isOfferDateWindowError(err)) return 'datetime'
  if (
    code === 'SLOT_TAKEN' ||
    code === 'SLOT_OUTSIDE_HOURS' ||
    code === 'CART_INTERNAL_CONFLICT' ||
    field.includes('time') ||
    field.includes('date')
  ) {
    return 'datetime'
  }
  if (code.startsWith('OFFER_')) return 'offer'
  return 'datetime'
}

/**
 * Customer-facing cart validate messages.
 * Pass context so we name the exact service / package instead of generic copy.
 * @param {object} err
 * @param {{ serviceName?: string, offerTitle?: string, itemTitle?: string }} [context]
 */
export function friendlyCartErrorMessage(err, context = {}) {
  const code = String(err?.code || '').toUpperCase()
  const raw = String(err?.message || '').trim()
  const lower = raw.toLowerCase()
  const serviceName =
    context.serviceName ||
    err?.serviceName ||
    err?.service_name ||
    null
  const offerTitle =
    context.offerTitle ||
    context.itemTitle ||
    err?.offerTitle ||
    err?.offer_title ||
    null
  const named = (label) => (label ? `“${label}”` : null)
  const svc = named(serviceName)
  const pkg = named(offerTitle)

  if (isOfferDateWindowError(err)) {
    const subject = svc || pkg || 'This package'
    if (lower.includes('before this offer starts') || lower.includes('selected date is before')) {
      const dateMatch = raw.match(/\((\d{4}-\d{2}-\d{2})\)/)
      const when = dateMatch ? ` (starts ${dateMatch[1]})` : ''
      return `${subject}: date is before this offer starts${when}. Choose a later date.`
    }
    if (lower.includes('after this offer ends') || lower.includes('selected date is after')) {
      const dateMatch = raw.match(/\((\d{4}-\d{2}-\d{2})\)/)
      const when = dateMatch ? ` (ends ${dateMatch[1]})` : ''
      return `${subject}: date is after this offer ends${when}. Choose an earlier date.`
    }
    if (code === 'OFFER_EXPIRED') {
      return `${subject}: date is after this offer ends. Choose an earlier date.`
    }
    return `${subject}: date is outside this offer’s dates. Choose another date.`
  }
  if (isOfferCampaignError(err)) {
    const subject = pkg || 'This package'
    if (code === 'OFFER_EXPIRED' || lower.includes('expired') || lower.includes('ended')) {
      return `${subject} has ended.`
    }
    return `${subject} isn’t available right now.`
  }
  if (
    code === 'SLOT_TAKEN' ||
    lower.includes('already has an overlapping appointment') ||
    lower.includes('overlapping appointment') ||
    lower.includes('no longer available') ||
    (lower.includes('slot') && lower.includes('taken'))
  ) {
    // Own booking conflict (multi-day checkout blocked by existing APT-…).
    if (
      lower.includes('already has an overlapping') ||
      lower.includes('overlapping appointment') ||
      /APT-\d+/i.test(raw)
    ) {
      const aptMatch = raw.match(/APT-[\w-]+/i)
      const apt = aptMatch ? aptMatch[0] : null
      const dateMatch = raw.match(/(\d{4}-\d{2}-\d{2})/)
      const when = dateMatch ? ` on ${dateMatch[1]}` : ''
      return apt
        ? `You already have an overlapping appointment${when} (${apt}). Cancel or reschedule that booking, or pick times that don’t overlap, then try again.`
        : `You already have an overlapping appointment${when}. Cancel or reschedule that booking, or pick times that don’t overlap, then try again.`
    }
    return svc
      ? `${svc}: this time is no longer available. Choose another time.`
      : 'That time is no longer available. Choose another time.'
  }
  if (code === 'PROFESSIONAL_INACTIVE' || (lower.includes('professional') && lower.includes('inactive'))) {
    return svc
      ? `${svc}: that professional isn’t available. Choose another professional.`
      : 'That professional isn’t available. Choose another professional.'
  }
  if (code === 'SERVICE_INACTIVE') {
    return svc
      ? `${svc} isn’t available right now.`
      : 'That service isn’t available right now.'
  }
  if (code === 'CART_INTERNAL_CONFLICT') {
    return svc
      ? `${svc}: this time overlaps another item in your cart. Change one of them.`
      : 'These times overlap with another item in your cart. Change one of them.'
  }
  if (svc && raw) return `${svc}: ${raw}`
  if (pkg && raw) return `${pkg}: ${raw}`
  return raw || 'Something needs to be updated before booking.'
}

/**
 * Fill missing service/professional/offer display names from salon catalogs.
 */
export function enrichCartItems(
  items = [],
  { services = [], professionals = [], offers = [] } = {},
) {
  const svcById = new Map(
    (services || [])
      .filter((s) => s?.id != null)
      .map((s) => [String(s.id), s]),
  )
  const proById = new Map(
    (professionals || [])
      .filter((p) => p?.id != null && p.id !== 'any')
      .map((p) => [String(p.id), p]),
  )
  const offerById = new Map()
  ;(offers || []).forEach((o) => {
    if (o?.id == null) return
    offerById.set(String(o.id), o)
    // Also index child packages nested under parent campaigns
    const children = o.children || o.packages || o.hero_offers || []
    if (Array.isArray(children)) {
      children.forEach((child) => {
        if (child?.id != null) offerById.set(String(child.id), child)
      })
    }
  })

  return (items || []).map((item) => {
    const daySelections = getCartItemDaySelections(item)
    const dayCount = getCartItemDayCount(item)
    const showDay =
      dayCount > 1 ||
      String(item.bookingType || item.booking_type) === 'multi_day' ||
      String(item.bookingType || item.booking_type) === 'offer' ||
      Boolean(item.offerId || item.offer_id)

    const list = getCartItemServices(item).map((row, index) => {
      const sid = String(row.serviceId || row.service_id || '')
      const catalog = sid ? svcById.get(sid) : null
      const pid = row.professionalId || row.professional_id
      const pro = pid ? proById.get(String(pid)) : null
      const name =
        resolveServiceName(row) ||
        catalog?.name ||
        catalog?.title ||
        null
      const professionalName =
        resolveProfessionalName(row) ||
        pro?.name ||
        pro?.full_name ||
        null
      const dayNumber = resolveDayNumber(row, index)
      const daySel = findDaySelection(daySelections, dayNumber)
      const date = resolveServiceDate(row, daySel)
      const startTime = resolveServiceStart(row, daySel)
      const endTime =
        toDisplayTime(row?.endTime) ||
        toDisplayTime(row?.end_time) ||
        toDisplayTime(daySel?.endTime) ||
        toDisplayTime(daySel?.end_time) ||
        row?.endTime ||
        row?.end_time ||
        null
      return {
        ...row,
        name: name || row.name || 'Service',
        serviceName: name || row.serviceName,
        professionalName: professionalName || row.professionalName || null,
        dayNumber,
        day_number: dayNumber,
        date: date || null,
        startTime: startTime || null,
        start_time: startTime || null,
        endTime,
        _showDay: showDay,
        _dayCount: dayCount,
      }
    })
    const offerId = item.offerId || item.offer_id || null
    const offerCatalog = offerId ? offerById.get(String(offerId)) : null
    const policy = item.offerPolicySnapshot || item.offer_policy_snapshot || {}
    const parentOffer =
      offerCatalog?.parent ||
      (offerCatalog?.parent_id || offerCatalog?.parentId
        ? offerById.get(String(offerCatalog.parent_id || offerCatalog.parentId))
        : null)
    const startsAt =
      item.starts_at ||
      item.startsAt ||
      policy.starts_at ||
      policy.startsAt ||
      offerCatalog?.starts_at ||
      offerCatalog?.startsAt ||
      parentOffer?.starts_at ||
      parentOffer?.startsAt ||
      null
    const endsAt =
      item.ends_at ||
      item.endsAt ||
      policy.ends_at ||
      policy.endsAt ||
      offerCatalog?.ends_at ||
      offerCatalog?.endsAt ||
      parentOffer?.ends_at ||
      parentOffer?.endsAt ||
      null
    const offerName =
      item.title ||
      item.offerTitle ||
      item.offer_title ||
      item.name ||
      item.offerName ||
      item.offer_name ||
      offerCatalog?.title ||
      offerCatalog?.name ||
      offerCatalog?.offer_title ||
      null
    const title =
      offerName ||
      (String(item.bookingType || item.booking_type) === 'offer'
        ? null
        : list.length === 1
          ? list[0].name
          : null)

    const bookingType = String(item.bookingType || item.booking_type || '')
    const isDurationSplitMultiDay =
      bookingType === 'multi_day' ||
      (Boolean(item.isDurationSplit || item.is_duration_split) && dayCount > 1)

    let nextServices = list
    let nextDaySelections = daySelections.length ? daySelections : item.daySelections
    if (isDurationSplitMultiDay && Array.isArray(nextDaySelections) && nextDaySelections.length > 1) {
      const reordered = reorderDurationSplitByDate(list, nextDaySelections)
      nextServices = reordered.services
      nextDaySelections = reordered.daySelections
    }

    return {
      ...item,
      title: title || item.title || null,
      offerTitle: offerName || item.offerTitle || item.offer_title || null,
      starts_at: startsAt,
      startsAt,
      ends_at: endsAt,
      endsAt,
      offerPolicySnapshot: {
        ...policy,
        starts_at: startsAt || policy.starts_at || null,
        ends_at: endsAt || policy.ends_at || null,
      },
      daySelections: nextDaySelections,
      services: nextServices,
    }
  })
}

/** Compact preview line for collapsed cart card. */
export function getCartItemPreview(item) {
  const services = getCartItemServices(item)
  if (!services.length) return 'No services'
  const names = services
    .map((s) => resolveServiceName(s) || 'Service')
    .slice(0, 3)
  const extra = services.length > 3 ? ` +${services.length - 3} more` : ''
  return names.join(', ') + extra
}

/**
 * Normalize POST /cart/checkout payload shapes from the API.
 * `data.ok === true` is NOT the same as envelope `{ success: true }`.
 * Never invent booked ids from envelope success alone.
 *
 * Accepts either checkout `data`, or `{ data, envelope }` from
 * checkoutCart({ includeEnvelope: true }).
 */
export function normalizeCartCheckoutResult(result) {
  const hasEnvelopeWrapper =
    result &&
    typeof result === 'object' &&
    Object.prototype.hasOwnProperty.call(result, 'envelope')
  const envelope = hasEnvelopeWrapper ? result.envelope : null
  const data = hasEnvelopeWrapper ? result.data : result

  const bookedRaw =
    data?.booked ||
    data?.bookedItems ||
    data?.booked_items ||
    data?.appointments ||
    data?.created ||
    []
  const failedRaw =
    data?.failed ||
    data?.failedItems ||
    data?.failed_items ||
    data?.errors ||
    data?.failures ||
    []
  const booked = Array.isArray(bookedRaw) ? bookedRaw : []
  const failed = Array.isArray(failedRaw) ? failedRaw : []
  const bookedIds = booked
    .map((row) => row?.cartItemId || row?.cart_item_id || row?.id)
    .filter(Boolean)
    .map(String)
  const failedIds = failed
    .map((row) => row?.cartItemId || row?.cart_item_id || row?.id)
    .filter(Boolean)
    .map(String)
  const rawEnvelope =
    envelope ||
    (data != null ? { success: true, data } : null)
  return {
    booked,
    failed,
    bookedIds,
    failedIds,
    bookedCount: booked.length,
    failedCount: failed.length,
    // Only trust checkout data.ok — never HTTP/envelope success.
    ok: data?.ok === true,
    message: data?.message || null,
    envelope: rawEnvelope,
    rawData: data,
  }
}

/** User-facing message when checkout creates zero bookings. */
export function formatCartCheckoutEmptyMessage(normalized, { isMultiDay = false } = {}) {
  const failed = normalized?.failed || []
  const parts = []
  failed.forEach((row) => {
    const errs = Array.isArray(row?.errors)
      ? row.errors
      : row?.error
        ? [row.error]
        : row?.message
          ? [{ message: row.message, code: row.code }]
          : []
    errs.forEach((err) => {
      const msg = friendlyCartErrorMessage(err, {})
      if (msg) parts.push(msg)
    })
    if (!errs.length && row?.message) parts.push(String(row.message))
  })
  if (parts.length) {
    return parts.slice(0, 3).join(' ')
  }
  if (normalized?.message) return String(normalized.message)
  if (isMultiDay) {
    return 'Multi-day checkout did not create any bookings. Check availability for each day, fix flagged services, then try again.'
  }
  return 'Checkout did not create any bookings. Check availability, fix issues, then try again.'
}
