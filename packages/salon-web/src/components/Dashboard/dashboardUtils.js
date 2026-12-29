// Helper to flatten all services from categories
import { buildOfferPolicyFields } from '../../utils/offerPackagePolicy'
import {
  getAppointmentVisitAmountUSD,
  pickServerVisitShareUsd,
} from '../../utils/visitShareAmount'

export const getAllServices = (categories) => {
  if (!categories || !Array.isArray(categories)) return []
  return categories.reduce((allServices, category) => {
    if (category.services && Array.isArray(category.services)) {
      return [...allServices, ...category.services]
    }
    return allServices
  }, [])
}

/**
 * Safely parse timestamps from backend or client into a Date object.
 * Defensively handles:
 * - MySQL / SQL datetime strings lacking 'Z' (e.g. "2026-10-21 08:20:15") by treating them as UTC
 * - ISO strings with or without 'Z' / offset
 * - Epoch milliseconds / numbers
 * - Date instances
 */
export const parseUtcTimestamp = (timestamp) => {
  if (!timestamp) return null
  if (timestamp instanceof Date) return isNaN(timestamp.getTime()) ? null : timestamp
  if (typeof timestamp === 'number') {
    const d = new Date(timestamp)
    return isNaN(d.getTime()) ? null : d
  }
  if (typeof timestamp === 'string') {
    let s = timestamp.trim()
    if (!s) return null
    // If it's a date-time string lacking timezone offset (Z or +HH:mm/-HH:mm)
    // e.g. '2026-10-21 08:20:15' or '2026-10-21T08:20:15' (with optional ms)
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
      s = s.replace(' ', 'T') + 'Z'
    }
    const d = new Date(s)
    if (!isNaN(d.getTime())) return d
    const fallback = new Date(timestamp)
    return isNaN(fallback.getTime()) ? null : fallback
  }
  return null
}

export const formatRelativeTime = (timestamp) => {
  if (!timestamp) return ''
  const date = parseUtcTimestamp(timestamp)
  if (!date) return ''
  const diffMs = Date.now() - date.getTime()
  if (diffMs < 0) return 'Just now'
  const diffMinutes = Math.floor(diffMs / (1000 * 60))
  if (diffMinutes < 1) return 'Just now'
  if (diffMinutes < 60) return `${diffMinutes}m ago`
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) return `${diffDays}d ago`
  return date.toLocaleDateString()
}

export const formatDateForDisplay = (date) => {
  if (!date) return ''
  const dateObj = new Date(date)
  if (isNaN(dateObj.getTime())) return date
  return dateObj.toISOString().split('T')[0]
}

/**
 * Cards / UI: always 12-hour ("12:00 AM", "9:30 PM").
 * Never return DB 24h ("00:00:00") and never convert 12h → 24h for display.
 */
export const formatTimeFromDB = (timeString) => {
  if (!timeString) return ''
  const raw = String(timeString).trim()
  if (!raw) return ''

  // Already 12-hour — normalize, do not convert to 24h
  const m12 = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)\b/i)
  if (m12) {
    let hour = parseInt(m12[1], 10)
    const minutes = m12[2]
    const period = m12[3].toUpperCase()
    if (!Number.isFinite(hour) || hour < 1 || hour > 12) hour = 12
    return `${hour}:${minutes} ${period}`
  }

  // Database 24-hour (HH:MM or HH:MM:SS), including midnight 00:00:00 → 12:00 AM
  const m24 = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?/)
  if (!m24) return raw
  const hour24 = parseInt(m24[1], 10)
  const minutes = m24[2]
  if (!Number.isFinite(hour24)) return raw
  const period = hour24 >= 12 ? 'PM' : 'AM'
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12
  return `${hour12}:${minutes} ${period}`
}

export const formatTimeForDisplay = (timeSlot) => {
  if (!timeSlot) return ''
  // Prefer an existing 12h label when the object has both slot (24h) and time (12h)
  let raw = ''
  if (typeof timeSlot === 'string') {
    raw = timeSlot
  } else if (timeSlot && typeof timeSlot === 'object') {
    const time = timeSlot.time != null ? String(timeSlot.time) : ''
    const slot = timeSlot.slot != null ? String(timeSlot.slot) : ''
    if (/am|pm/i.test(time)) raw = time
    else if (/am|pm/i.test(slot)) raw = slot
    else raw = time || slot || String(timeSlot.time ?? timeSlot.slot ?? '')
  } else {
    raw = String(timeSlot)
  }
  if (!raw) return ''
  const startPart = String(raw).split(' - ')[0].trim()
  return formatTimeFromDB(startPart)
}

/**
 * Duration (minutes) from a service row on a stored appointment (JSON).
 */
const parseServiceDurationMinutesForPricing = (s) => {
  if (typeof s?.duration_minutes === 'number' && s.duration_minutes > 0) {
    return Math.floor(s.duration_minutes)
  }
  const d = s?.duration
  if (typeof d === 'number' && d > 0) return Math.floor(d)
  if (typeof d === 'string') {
    const minM = d.match(/(\d+)\s*min/i)
    if (minM) return parseInt(minM[1], 10)
    const hrM = d.match(/(\d+(?:[.,]\d+)?)\s*hr/i)
    if (hrM) return Math.round(parseFloat(hrM[1].replace(',', '.')) * 60)
    const num = d.match(/(\d+)/)
    if (num) return parseInt(num[1], 10)
  }
  return 30
}

/**
 * When per-service USD is missing/zero (common after reschedule) but `total_amount` is set,
 * split the appointment total across services by duration weight so line items match the total.
 */
export const imputeServiceUsdPricesFromAppointmentTotal = (services, totalAmountUsd) => {
  if (!Array.isArray(services) || services.length === 0) return services
  const total = parseFloat(totalAmountUsd)
  if (!Number.isFinite(total) || total <= 0) return services

  const lineSum = services.reduce((sum, s) => {
    const raw = s?.price_from ?? s?.price
    let n = 0
    if (typeof raw === 'number' && !Number.isNaN(raw)) n = raw
    else if (typeof raw === 'string') {
      const p = parseFloat(String(raw).replace(/[^\d.-]/g, ''))
      n = Number.isNaN(p) ? 0 : p
    }
    return sum + n
  }, 0)

  if (lineSum >= 0.01) return services

  const weights = services.map((s) => Math.max(1, parseServiceDurationMinutesForPricing(s)))
  const wsum = weights.reduce((a, b) => a + b, 0)
  return services.map((s, i) => {
    const share = Math.round(((total * weights[i]) / wsum) * 100) / 100
    return {
      ...s,
      price: share,
      price_from: share,
    }
  })
}

/** Day index for a multi-day deal appointment (services / notes / explicit field). */
export const extractBookingDayNumber = (bookingOrAppointment) => {
  if (!bookingOrAppointment) return null
  const explicit = bookingOrAppointment.day_number
  if (explicit != null && !Number.isNaN(Number(explicit))) {
    return parseInt(explicit, 10)
  }
  const notes = bookingOrAppointment.notes
  if (typeof notes === 'string') {
    const match = notes.match(/\[Day\s+(\d+)\]/i)
    if (match) return parseInt(match[1], 10)
  }
  const services = Array.isArray(bookingOrAppointment.services)
    ? bookingOrAppointment.services
    : []
  const fromServices = services
    .map((s) => (s && s.day_number != null ? parseInt(s.day_number, 10) : null))
    .filter((n) => Number.isFinite(n) && n > 0)
  if (fromServices.length > 0) return Math.min(...fromServices)
  return null
}

/** Sort key for cancelled package visits within a reschedule wave (oldest → newest). */
const packageVisitClosedAtMs = (v) => {
  const raw =
    v?.cancelled_at ||
    v?.cancelledAt ||
    v?.originalData?.cancelled_at ||
    v?.updated_at ||
    v?.created_at ||
    v?.createdAt ||
    v?.originalData?.created_at ||
    0
  const t = new Date(raw).getTime()
  return Number.isFinite(t) ? t : 0
}

/**
 * Split same-group cancelled leftovers into one wave per reschedule.
 * Day1×2 + Day2×2 (after 2 reschedules) → two package cards, not four rows in one.
 */
export const splitPackageDaysIntoRescheduleWaves = (days = []) => {
  const list = Array.isArray(days) ? days.filter(Boolean) : []
  if (list.length === 0) return []

  const byDay = new Map()
  for (const day of list) {
    const n = Number(extractBookingDayNumber(day) || day.day_number) || 1
    if (!byDay.has(n)) byDay.set(n, [])
    byDay.get(n).push(day)
  }

  for (const [, visits] of byDay) {
    visits.sort((a, b) => {
      const ta = packageVisitClosedAtMs(a)
      const tb = packageVisitClosedAtMs(b)
      if (ta !== tb) return ta - tb
      return String(a?.id || '').localeCompare(String(b?.id || ''))
    })
  }

  const dayNums = [...byDay.keys()].sort((a, b) => a - b)
  const waveCount = Math.max(1, ...dayNums.map((n) => (byDay.get(n) || []).length))
  if (waveCount <= 1) return [list]

  const waves = []
  for (let w = 0; w < waveCount; w++) {
    const waveDays = []
    for (const n of dayNums) {
      const visit = (byDay.get(n) || [])[w]
      if (visit) waveDays.push({ ...visit, day_number: n })
    }
    if (waveDays.length > 0) waves.push(waveDays)
  }
  return waves
}

const getDayPricingQuote = (day) => {
  let pricing =
    day?.pricing ||
    day?.professionalData?.pricing ||
    day?.professional_data?.pricing ||
    day?.originalData?.pricing ||
    day?.originalData?.professional_data?.pricing ||
    null
  if (typeof pricing === 'string') {
    try {
      pricing = JSON.parse(pricing)
    } catch {
      pricing = null
    }
  }
  return pricing && typeof pricing === 'object' ? pricing : null
}

const getDayStoredTotalUsd = (day) => {
  // Prefer visit-share fields / formula so Day 2+ is never shown as $0 ledger.
  const share = getAppointmentVisitAmountUSD(day)
  if (share > 0.009) return share
  const candidates = [
    day?.totalAmount,
    day?.total_amount,
    day?.originalData?.total_amount,
    getDayPricingQuote(day)?.total,
  ]
  for (const value of candidates) {
    const n = Number(value)
    if (Number.isFinite(n) && n > 0) return Math.round(n * 100) / 100
  }
  return 0
}

/**
 * Full multi-day / package card total including tax.
 * Sums the same per-day totals shown on nested day cards (getDayScopedOfferPricing).
 */
const computePackageTotalFromDays = (labeledDays = []) => {
  const visitsByDayNumber = new Map()
  for (const day of labeledDays) {
    const dayNum = extractBookingDayNumber(day) || day.day_number || 1
    if (!visitsByDayNumber.has(dayNum)) {
      visitsByDayNumber.set(dayNum, [])
    }
    visitsByDayNumber.get(dayNum).push(day)
  }

  const finalVisitsPerDay = Array.from(visitsByDayNumber.values()).map((visits) => {
    const active = visits.find(
      (v) => !['cancelled', 'canceled'].includes(String(v?.status || '').toLowerCase()),
    )
    if (active) return active
    const nonSuperseded = visits.find((v) => !v.rescheduled_to_id && !v.rescheduledToId)
    if (nonSuperseded) return nonSuperseded
    return [...visits].sort((a, b) => {
      const tA = new Date(a.createdAt || a.created_at || a.date || 0).getTime()
      const tB = new Date(b.createdAt || b.created_at || b.date || 0).getTime()
      return tB - tA
    })[0]
  })

  if (!finalVisitsPerDay.length) return 0

  const primary =
    finalVisitsPerDay.find((d) => getDayStoredTotalUsd(d) > 0) || finalVisitsPerDay[0]

  // Same pricing path as nested BookingListCard (inDeal → day-scoped + tax).
  const scopedSum =
    Math.round(
      finalVisitsPerDay.reduce((sum, day) => {
        const priced = getDayScopedOfferPricing({
          ...day,
          primaryBooking: day?.primaryBooking || primary,
        })
        return sum + (Number(priced?.total) || 0)
      }, 0) * 100,
    ) / 100

  const serviceSubtotal =
    Math.round(
      finalVisitsPerDay.reduce((sum, day) => {
        const services = Array.isArray(day?.services) ? day.services : []
        return (
          sum +
          services.reduce(
            (sSum, s) => sSum + (Number(s?.price ?? s?.price_from ?? s?.price_final) || 0),
            0,
          )
        )
      }, 0) * 100,
    ) / 100

  const nonZeroAmounts = finalVisitsPerDay
    .map((d) => getDayStoredTotalUsd(d))
    .filter((amt) => amt > 0)

  let storedBilling = 0
  if (nonZeroAmounts.length === 1) {
    storedBilling = nonZeroAmounts[0]
  } else if (nonZeroAmounts.length > 1) {
    const allIdentical = nonZeroAmounts.every((amt) => Math.abs(amt - nonZeroAmounts[0]) < 0.01)
    const anyDayCoversAll =
      serviceSubtotal > 0 && nonZeroAmounts.some((amt) => amt >= serviceSubtotal * 0.9)
    if (allIdentical && (anyDayCoversAll || serviceSubtotal === 0)) {
      storedBilling = nonZeroAmounts[0]
    } else if (anyDayCoversAll) {
      storedBilling = Math.max(...nonZeroAmounts)
    } else {
      storedBilling = nonZeroAmounts.reduce((sum, amt) => sum + amt, 0)
    }
  }

  // Never prefer a pre-tax stored/subtotal amount over the taxed day-card sum.
  return Math.round(Math.max(scopedSum, storedBilling) * 100) / 100
}

const buildDealDisplayEntry = (
  groupBookingId,
  labeledDays,
  allBookings = [],
  { dealId = null, waveIndex = null } = {},
) => {
  const offerId = labeledDays.find((d) => d.offer_id)?.offer_id || null
  const mainSeed =
    labeledDays.find((d) => d.main_reference_id || d.main_id || d.main_booking) ||
    labeledDays[0] ||
    null
  const mainReferenceId =
    mainSeed?.main_reference_id ||
    mainSeed?.main_booking?.reference_id ||
    null
  const mainId = mainSeed?.main_id || mainSeed?.main_booking?.id || null
  const mainBookingType = (() => {
    const fromServer =
      mainSeed?.main_booking_type ||
      mainSeed?.main_booking?.booking_type ||
      null
    if (fromServer === 'single' || fromServer === 'multi_visit' || fromServer === 'package') {
      return fromServer
    }
    if (String(mainReferenceId || '').startsWith('SING-')) return 'single'
    if (offerId) return 'package'
    if (groupBookingId || labeledDays.length >= 2) return 'multi_visit'
    return mainId || mainReferenceId ? 'single' : 'multi_visit'
  })()
  const explicitMode =
    labeledDays.find((d) => d.package_manage_mode)?.package_manage_mode ||
    mainSeed?.main_booking?.manage_mode ||
    null
  const packageManageMode =
    explicitMode ||
    (mainBookingType === 'package' || offerId ? 'all' : 'per_day')
  const isPackageOffer = packageManageMode === 'all' || mainBookingType === 'package'
  const isSingleParent = mainBookingType === 'single'
  const offerTitle =
    labeledDays.find((d) => d.offer_title)?.offer_title ||
    (isPackageOffer
      ? 'Package deal'
      : isSingleParent
        ? 'Appointment'
        : 'Multi-visit booking')
  const mainLabel = isPackageOffer
    ? 'Package'
    : isSingleParent
      ? 'Single'
      : 'Multi-visit'

  const siblingsInAll =
    Array.isArray(allBookings) && allBookings.length > 0
      ? allBookings.filter((b) => getGroupBookingId(b) === groupBookingId)
      : []
  // Wave cards: size from this wave. Upcoming single card: may use full group meta.
  const sizeSource =
    waveIndex != null || siblingsInAll.length === 0 ? labeledDays : siblingsInAll

  const uniqueDays = new Set(
    sizeSource.map((d) => extractBookingDayNumber(d) || d.day_number).filter(Boolean),
  )
  const maxDayNum = Math.max(0, ...Array.from(uniqueDays))
  const totalDaysMeta =
    sizeSource.find((d) => d.offer_total_days)?.offer_total_days ||
    sizeSource.find((d) => d.total_days)?.total_days ||
    labeledDays.find((d) => d.offer_total_days)?.offer_total_days ||
    labeledDays.find((d) => d.total_days)?.total_days
  const totalDays = Math.max(
    Number(totalDaysMeta) || 0,
    maxDayNum,
    uniqueDays.size,
    1,
  )

  const createdAt =
    labeledDays
      .map(
        (d) =>
          d.cancelled_at ||
          d.cancelledAt ||
          d.created_at ||
          d.createdAt ||
          d.originalData?.cancelled_at ||
          d.originalData?.created_at ||
          null,
      )
      .filter(Boolean)
      .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || null

  return {
    kind: 'deal',
    id: dealId || mainId || groupBookingId,
    groupBookingId: groupBookingId || null,
    rescheduleWaveIndex: waveIndex,
    offerId,
    packageManageMode,
    isPackageOffer,
    isSingleParent,
    offerTitle,
    mainId,
    main_id: mainId,
    mainReferenceId,
    main_reference_id: mainReferenceId,
    mainBookingType,
    main_booking_type: mainBookingType,
    mainLabel,
    totalDays: isSingleParent ? Math.max(1, labeledDays.length) : totalDays,
    packageTotal: computePackageTotalFromDays(labeledDays),
    isRescheduled: labeledDays.some((d) => isRescheduledBooking(d)),
    created_at: createdAt,
    createdAt,
    days: labeledDays,
  }
}

const resolveBookingGroupKey = (booking) => {
  const mainId = booking?.main_id || booking?.mainId || booking?.main_booking?.id
  if (mainId) return `main:${mainId}`
  const mainRef =
    booking?.main_reference_id ||
    booking?.main_booking?.reference_id ||
    null
  if (mainRef) return `mainref:${mainRef}`
  const gid = booking?.group_booking_id || booking?.groupBookingId
  if (gid) return `group:${gid}`
  return null
}

export const groupBookingsForDisplay = (bookings = [], allBookings = []) => {
  const list = Array.isArray(bookings) ? bookings : []
  const groupMap = new Map()
  const order = []

  for (const booking of list) {
    const key = resolveBookingGroupKey(booking)
    if (!key) {
      order.push({ kind: 'single', id: booking.id, booking })
      continue
    }
    if (!groupMap.has(key)) {
      groupMap.set(key, [])
      order.push({ kind: 'deal', id: key })
    }
    groupMap.get(key).push(booking)
  }

  return order.flatMap((entry) => {
    if (entry.kind === 'single') {
      return [entry]
    }
    const days = [...(groupMap.get(entry.id) || [])].sort((a, b) => {
      const ta = parseAppointmentDateTime(a)?.getTime() || 0
      const tb = parseAppointmentDateTime(b)?.getTime() || 0
      if (ta !== tb) return ta - tb
      const da = extractBookingDayNumber(a)
      const db = extractBookingDayNumber(b)
      if (da != null && db != null && da !== db) return da - db
      return String(a.date || '').localeCompare(String(b.date || ''))
    })

    const statusOf = (d) => String(d?.status || '').toLowerCase()
    // Wave split is only for Cancelled/Missed history. Upcoming must stay one card
    // even when both visits extract as day_number 1 after a per-day reschedule.
    const isHistoryGroup = days.every((d) =>
      ['cancelled', 'canceled', 'missed', 'no_show'].includes(statusOf(d)),
    )
    const sharedGroupId =
      days.find((d) => d.group_booking_id || d.groupBookingId)?.group_booking_id ||
      days.find((d) => d.group_booking_id || d.groupBookingId)?.groupBookingId ||
      null

    const labeledDays = days.map((day, index) => ({
      ...day,
      // Live: chronological Day 1..N. History: keep stored slots for wave pairing.
      day_number: isHistoryGroup
        ? extractBookingDayNumber(day) || index + 1
        : index + 1,
      package_manage_mode: day.package_manage_mode || (day.offer_id ? 'all' : 'per_day'),
    }))

    // Cancelled list often has every replaced wave in one group — split into
    // one package card per reschedule (Day1+Day2 together per wave).
    // SING parents skip wave split (one live visit under the parent).
    const isSingleParentGroup = labeledDays.every((d) => {
      const t = d.main_booking_type || d.main_booking?.booking_type
      const ref = d.main_reference_id || d.main_booking?.reference_id || ''
      return t === 'single' || String(ref).startsWith('SING-')
    })
    const waves =
      isHistoryGroup && !isSingleParentGroup
        ? splitPackageDaysIntoRescheduleWaves(labeledDays)
        : [labeledDays]
    if (waves.length <= 1) {
      return [buildDealDisplayEntry(sharedGroupId, labeledDays, allBookings, {
        dealId: entry.id,
      })]
    }

    // Newest cancelled package first
    return waves
      .map((waveDays, waveIndex) => {
        const labeledWave = waveDays.map((day, index) => ({
          ...day,
          day_number: extractBookingDayNumber(day) || day.day_number || index + 1,
          package_manage_mode:
            day.package_manage_mode || (day.offer_id ? 'all' : 'per_day'),
        }))
        return buildDealDisplayEntry(sharedGroupId, labeledWave, allBookings, {
          dealId: `${entry.id}:wave:${waveIndex}`,
          waveIndex,
        })
      })
      .sort((a, b) => {
        const ta = new Date(a.created_at || 0).getTime()
        const tb = new Date(b.created_at || 0).getTime()
        return tb - ta
      })
  })
}

/** Shared group id on booking/appointment objects */
export const getGroupBookingId = (bookingOrAppointment) =>
  bookingOrAppointment?.group_booking_id ||
  bookingOrAppointment?.groupBookingId ||
  bookingOrAppointment?.originalData?.group_booking_id ||
  null

export const getBookingNotesText = (booking) =>
  String(booking?.notes || booking?.originalData?.notes || '')

export const isRescheduledBooking = (booking) => {
  if (!booking) return false
  if (booking.rescheduled_from_id || booking.rescheduled_to_id) return true
  if (Number(booking.reschedule_count) > 0) return true
  if (booking.rescheduleTag) return true
  const reason = String(
    booking.cancellation_reason || booking.cancellationReason || '',
  ).toLowerCase()
  if (reason === 'rescheduled') return true
  const notes = getBookingNotesText(booking)
  return (
    notes.includes('[RESCHEDULED_FROM:') ||
    notes.includes('[RESCHEDULED_TO:') ||
    notes.includes('[RESCHEDULED_FROM_GROUP:') ||
    notes.includes('[RESCHEDULED_TO_GROUP:') ||
    notes.includes('[RESCHEDULE_COUNT:')
  )
}

/**
 * Old slot closed by the system during a reschedule (not a customer cancel).
 * These should not appear in the Cancelled tab or show a cancellation fee.
 */
export const isRescheduleSupersededBooking = (booking) => {
  if (!booking) return false
  const reason = String(
    booking.cancellation_reason || booking.cancellationReason || '',
  ).toLowerCase()
  if (reason === 'rescheduled') return true
  if (booking.rescheduled_to_id || booking.rescheduledToId) return true
  const notes = getBookingNotesText(booking)
  return (
    notes.includes('[RESCHEDULED_TO:') ||
    notes.includes('[RESCHEDULED_TO_GROUP:') ||
    notes.includes('[CLOSED_FOR_RESCHEDULE]')
  )
}

/**
 * True when this row was closed only to make room for a reschedule replacement.
 * Matches mobile `isClosedForReschedule`.
 */
export const isClosedForReschedule = (appointment) => {
  if (!appointment) return false
  const reason = String(
    appointment.cancellation_reason ||
      appointment.cancellationReason ||
      appointment.originalData?.cancellation_reason ||
      '',
  ).toLowerCase()
  if (reason === 'rescheduled' || reason.includes('closed_for_reschedule')) {
    return true
  }
  const notes = getBookingNotesText(appointment)
  if (/CLOSED_FOR_RESCHEDULE/i.test(notes)) return true
  const toId =
    appointment.rescheduled_to_id ||
    appointment.rescheduledToId ||
    appointment.originalData?.rescheduled_to_id ||
    appointment.originalData?.rescheduledToId
  const status = String(
    appointment.status || appointment.originalData?.status || '',
  ).toLowerCase()
  if (toId && (status === 'cancelled' || status === 'canceled')) return true
  return isRescheduleSupersededBooking(appointment)
}

const getCancellationReasonRaw = (appointment) =>
  String(
    appointment?.cancellation_reason ||
      appointment?.cancellationReason ||
      appointment?.originalData?.cancellation_reason ||
      '',
  )
    .trim()
    .toLowerCase()

const getAdminCancellationNote = (appointment) =>
  String(
    appointment?.admin_cancellation_reason ||
      appointment?.adminCancellationReason ||
      appointment?.originalData?.admin_cancellation_reason ||
      '',
  ).trim()

const isCustomerCancellationReason = (raw) =>
  raw === 'customer' ||
  raw === 'user' ||
  raw === 'user_cancelled' ||
  raw === 'customer_cancelled' ||
  raw === 'cancelled_by_customer' ||
  raw === 'canceled_by_customer' ||
  raw === 'requested_by_customer' ||
  raw.includes('by_customer') ||
  raw.includes('by_user')

const isAdminCancellationReason = (raw) =>
  raw === 'admin' ||
  raw === 'salon' ||
  raw === 'branch' ||
  raw.includes('by_admin') ||
  raw.includes('by_salon') ||
  raw.includes('by_branch') ||
  (raw.includes('admin') && !raw.includes('admin_change_declined'))

/**
 * Who cancelled: 'user' | 'admin' | 'system' | null
 * Admin cancel sets admin_cancellation_reason; customer cancel uses reason codes like requested_by_customer.
 */
export const getCancellationActor = (appointment) => {
  if (!appointment) return null
  if (isClosedForReschedule(appointment)) return 'system'

  const adminNote = getAdminCancellationNote(appointment)
  if (adminNote) return 'admin'

  const raw = getCancellationReasonRaw(appointment)
  if (!raw) {
    const status = String(
      appointment.status || appointment.originalData?.status || '',
    ).toLowerCase()
    if (status === 'cancelled' || status === 'canceled') return 'user'
    return null
  }

  if (
    raw === 'rescheduled' ||
    raw.includes('closed_for_reschedule') ||
    raw === 'payment_abandoned' ||
    raw === 'hold_expired' ||
    raw === 'no_show' ||
    raw === 'missed'
  ) {
    return 'system'
  }
  if (isCustomerCancellationReason(raw) || raw === 'admin_change_declined') {
    return 'user'
  }
  if (isAdminCancellationReason(raw)) return 'admin'

  // Free-text without admin_cancellation_reason → treat as branch/admin message stored only on cancellation_reason
  if (raw.includes('reschedule')) return 'system'
  return 'admin'
}

/** Resolve branch/salon display name for cancel tags. */
export const resolveAppointmentBranchName = (appointment, fallbackName = null) => {
  const name =
    appointment?.salon_name ||
    appointment?.salonName ||
    appointment?.salon?.name ||
    appointment?.branch_name ||
    appointment?.branchName ||
    appointment?.originalData?.salon_name ||
    appointment?.originalData?.salon?.name ||
    fallbackName ||
    null
  const trimmed = String(name || '').trim()
  return trimmed || null
}

/** Short cancelled-by tag: "Cancelled by you" | "Cancelled by {branch name}" */
export const getCancellationByTag = (appointment, { branchName } = {}) => {
  const actor = getCancellationActor(appointment)
  if (actor === 'user') return 'Cancelled by you'
  if (actor === 'admin') {
    const name = resolveAppointmentBranchName(appointment, branchName)
    return name ? `Cancelled by ${name}` : 'Cancelled by branch'
  }
  return 'Cancelled'
}

/**
 * User-facing cancel reason for Cancelled list cards and details.
 * When includeAdminNote is true (main cards + details), prefer admin/salon free-text.
 * Otherwise fall back to one-word system labels (Rescheduled, Salon, etc.).
 */
export const getAppointmentCancellationReasonLabel = (
  appointment,
  { includeAdminNote = false } = {},
) => {
  if (!appointment) return null

  const adminNote = getAdminCancellationNote(appointment)

  if (adminNote && includeAdminNote) {
    return adminNote
  }
  // Without includeAdminNote, skip free-text and use system labels below
  if (adminNote && !includeAdminNote) {
    // Still show a short system tag when salon cancelled with a note
    return 'Salon'
  }

  const raw = getCancellationReasonRaw(appointment)

  if (!raw) {
    if (isClosedForReschedule(appointment)) return 'Rescheduled'
    return null
  }

  if (
    raw === 'rescheduled' ||
    raw.includes('closed_for_reschedule') ||
    raw.includes('reschedule')
  ) {
    return 'Rescheduled'
  }
  if (isCustomerCancellationReason(raw) || raw === 'admin_change_declined') {
    // Actor tag covers "by you" — avoid redundant Reason: Cancelled / Requested
    return null
  }
  if (isAdminCancellationReason(raw)) {
    // Code only — not the free-text message
    return 'Salon'
  }
  if (raw === 'payment_abandoned' || raw === 'hold_expired') {
    return 'Expired'
  }
  if (raw === 'no_show' || raw === 'missed') {
    return 'Missed'
  }

  const token = raw.split(/[\s_-]+/).filter(Boolean)[0] || ''
  if (!token) return null
  return token.charAt(0).toUpperCase() + token.slice(1)
}

/**
 * After loading appointments: mark old slots that were replaced by a reschedule,
 * and keep their card payment as Paid (cancel-during-reschedule must not look Unpaid).
 */
export const normalizeRescheduleClosedBookings = (bookings = []) => {
  const list = Array.isArray(bookings) ? bookings : []
  const sourceIds = new Set()
  for (const b of list) {
    const notes = getBookingNotesText(b)
    const fromMatch = notes.match(/\[RESCHEDULED_FROM:([0-9a-f-]{36})\]/i)
    if (fromMatch?.[1]) sourceIds.add(fromMatch[1])
  }

  return list.map((b) => {
    if (!b?.id) return b
    const closed =
      sourceIds.has(String(b.id)) || isRescheduleSupersededBooking(b)
    if (!closed) return b

    const method = String(b.payment_method || b.paymentMethod || '').toLowerCase()
    const raw = String(b.payment_status || b.paymentStatus || '').toLowerCase()
    const keepPaid =
      method === 'card' && raw !== 'refunded'
        ? 'paid'
        : b.payment_status || b.paymentStatus

    const status = String(b.status || '').toLowerCase()
    const alreadyTerminal = [
      'cancelled',
      'canceled',
      'completed',
      'missed',
      'no_show',
    ].includes(status)

    return {
      ...b,
      // Force cancelled so live-day pickers never count replaced leftovers
      status: alreadyTerminal ? b.status : 'cancelled',
      rescheduleTag: true,
      cancellation_reason: b.cancellation_reason || 'rescheduled',
      payment_status: keepPaid,
      paymentStatus: keepPaid,
    }
  })
}

/** Hero/package offer booking (not a plain multi-day duration split). */
export const isOfferDealBooking = (booking) => {
  if (!booking) return false
  const mainType =
    booking.main_booking_type ||
    booking.main_booking?.booking_type ||
    null
  if (mainType === 'package') return true
  if (mainType === 'multi_visit' || mainType === 'single') return false
  const offerId =
    booking.offer_id ||
    booking.offerId ||
    booking.originalData?.offer_id ||
    null
  if (offerId) return true
  const title = booking.offer_title || booking.offerTitle || null
  return !!(title && getGroupBookingId(booking))
}

/**
 * One visit per package day_number (optional status filter).
 * Keeps Cancelled wave cards at Day 1 + Day 2 even if a wave somehow has dupes.
 */
export const pickOneVisitPerPackageDay = (siblings = [], { statuses = null } = {}) => {
  const list = Array.isArray(siblings) ? siblings.filter(Boolean) : []
  if (list.length === 0) return []

  const statusSet =
    Array.isArray(statuses) && statuses.length > 0
      ? new Set(statuses.map((s) => String(s).toLowerCase()))
      : null
  const filtered = statusSet
    ? list.filter((b) => statusSet.has(String(b?.status || '').toLowerCase()))
    : list

  const byDay = new Map()
  for (const day of filtered) {
    const dayNum = Number(extractBookingDayNumber(day) || day.day_number) || 1
    if (!byDay.has(dayNum)) byDay.set(dayNum, [])
    byDay.get(dayNum).push(day)
  }

  // One visit per stored day_number, then chronological by date so labels stay
  // Day 1 = earliest … Day N = latest (even after a mid-package reschedule).
  return Array.from(byDay.entries())
    .map(([, visits]) => {
      const sorted = [...visits].sort(
        (a, b) => packageVisitClosedAtMs(b) - packageVisitClosedAtMs(a),
      )
      return sorted[0] || null
    })
    .filter(Boolean)
    .sort((a, b) => {
      const ta = parseAppointmentDateTime(a)?.getTime() || 0
      const tb = parseAppointmentDateTime(b)?.getTime() || 0
      if (ta !== tb) return ta - tb
      const da = Number(extractBookingDayNumber(a) || a.day_number) || 0
      const db = Number(extractBookingDayNumber(b) || b.day_number) || 0
      return da - db
    })
    .map((day, index) => ({ ...day, day_number: index + 1 }))
}

/**
 * True when this row is no longer a live package visit (customer cancel or
 * closed because a reschedule replaced it). Status alone is not enough —
 * superseded rows can still read as confirmed until refresh.
 */
export const isInactivePackageVisit = (booking) => {
  if (!booking) return true
  const status = String(booking?.status || booking?.originalData?.status || '').toLowerCase()
  if (
    ['cancelled', 'canceled', 'completed', 'missed', 'no_show', 'rejected'].includes(
      status,
    )
  ) {
    return true
  }
  return isClosedForReschedule(booking) || isRescheduleSupersededBooking(booking)
}

/**
 * One live visit per package day. After in-group reschedule, cancelled leftovers
 * stay in the same group — never count those as extra days (2-day ≠ 4 tabs).
 * Never invent days from cancelled-only leftovers (that made Reschedule-all show
 * Day 1–4 after Day 2 was rescheduled twice).
 */
export const pickActivePackageDayVisits = (siblings = []) => {
  const list = Array.isArray(siblings) ? siblings.filter(Boolean) : []
  if (list.length === 0) return []

  const live = list.filter((b) => !isInactivePackageVisit(b))
  if (live.length === 0) return []

  // Same collapse as Upcoming deal cards — one row per day_number among live visits only
  return pickOneVisitPerPackageDay(live)
}

export const resolvePackageDealForReschedule = (booking, allBookings = []) => {
  if (!booking) {
    return { isDealGroup: false, siblings: [], deal: null, totalDays: 1, offerId: null, groupId: null }
  }

  const groupId = getGroupBookingId(booking)
  const list = Array.isArray(allBookings) ? allBookings : []
  const allInGroup = groupId
    ? list.filter((b) => getGroupBookingId(b) === groupId)
    : []
  // Active visits only — cancelled replaced days must not inflate day count
  const siblingDays = pickActivePackageDayVisits(
    allInGroup.length > 0 ? allInGroup : [booking],
  )
  const effectiveDays = siblingDays.length > 0 ? siblingDays : [booking]

  const offerId =
    booking.offer_id ||
    booking.offerId ||
    effectiveDays.find((d) => d.offer_id)?.offer_id ||
    null
  const offerTitle =
    booking.offer_title ||
    effectiveDays.find((d) => d.offer_title)?.offer_title ||
    null

  // Live unique days only. Do NOT inflate from offer/total_days meta or max day_number
  // (leftover rows / remapped day_numbers after per-day reschedule used to make a
  // 2-day booking open Reschedule-all as 4 tabs).
  const liveDayCount = Math.max(1, effectiveDays.length)

  const isDealGroup =
    effectiveDays.length > 1 ||
    liveDayCount > 1 ||
    !!(groupId && (offerId || offerTitle))

  // Chronological date order, then sequential day_number 1..N (gaps / crossed
  // dates after reschedule still read as earliest = Day 1).
  const normalizedDays = [...effectiveDays]
    .sort((a, b) => {
      const ta = parseAppointmentDateTime(a)?.getTime() || 0
      const tb = parseAppointmentDateTime(b)?.getTime() || 0
      if (ta !== tb) return ta - tb
      const da = Number(extractBookingDayNumber(a) || a.day_number) || 0
      const db = Number(extractBookingDayNumber(b) || b.day_number) || 0
      return da - db
    })
    .map((day, index) => ({
      ...day,
      day_number: index + 1,
    }))

  const totalDays = isDealGroup ? Math.max(liveDayCount, normalizedDays.length, 1) : 1

  const deal = isDealGroup
    ? {
        id: offerId,
        title: offerTitle || (offerId ? 'Package deal' : 'Multi-day booking'),
        total_days: totalDays,
        isDurationSplit: !offerId,
        isPackageOffer: !!offerId,
      }
    : null

  return {
    isDealGroup,
    siblings: normalizedDays,
    deal,
    totalDays: deal?.total_days || 1,
    offerId,
    groupId,
  }
}

/** All active (or all) rows in the same multi-day deal group */
export const findDealSiblingBookings = (booking, allBookings = [], { includeCancelled = false } = {}) => {
  if (!booking) return []
  const gid = getGroupBookingId(booking)
  const list = Array.isArray(allBookings) ? allBookings : []
  if (!gid) return [booking]
  const siblings = list.filter((b) => {
    if (getGroupBookingId(b) !== gid) return false
    if (includeCancelled) return true
    // Drop cancelled + reschedule-replaced leftovers (status may still look "confirmed")
    return !isInactivePackageVisit(b)
  })
  return siblings.length > 0 ? siblings : [booking]
}

/** Prefer the day that holds package payment / Day 1 */
export const getDealPrimaryBooking = (siblings = []) => {
  const list = Array.isArray(siblings) ? siblings.filter(Boolean) : []
  if (list.length === 0) return null
  const withTotal = [...list].sort(
    (a, b) =>
      (Number(b.totalAmount ?? b.total_amount) || 0) -
      (Number(a.totalAmount ?? a.total_amount) || 0)
  )
  if ((Number(withTotal[0]?.totalAmount ?? withTotal[0]?.total_amount) || 0) > 0) {
    return withTotal[0]
  }
  const byDay = [...list].sort((a, b) => {
    const da = extractBookingDayNumber(a) || 99
    const db = extractBookingDayNumber(b) || 99
    return da - db
  })
  return byDay[0]
}

/** Live upcoming package days sorted earliest date → latest (for Reschedule-all policy checks). */
export const sortPackageDaysForPolicy = (days = []) =>
  [...(Array.isArray(days) ? days : [])]
    .filter(Boolean)
    .filter((d) => !isInactivePackageVisit(d))
    .sort((a, b) => {
      const ta = parseAppointmentDateTime(a)?.getTime() || 0
      const tb = parseAppointmentDateTime(b)?.getTime() || 0
      if (ta !== tb) return ta - tb
      const da = Number(extractBookingDayNumber(a) || a.day_number) || 0
      const db = Number(extractBookingDayNumber(b) || b.day_number) || 0
      return da - db
    })
    .map((day, index) => ({ ...day, day_number: index + 1 }))

/**
 * First package day that blocks Reschedule-all (Day 1, then Day 2, …).
 * getBlockReason(day) should return 'none' | 'maxReschedules' | 'cutoff' | 'past' | …
 */
export const findPackageRescheduleAllBlocker = (days = [], getBlockReason) => {
  if (typeof getBlockReason !== 'function') return null
  const sorted = sortPackageDaysForPolicy(days)
  for (let i = 0; i < sorted.length; i++) {
    const day = sorted[i]
    const reason = getBlockReason(day)
    if (reason && reason !== 'none') {
      const dayNumber =
        Number(extractBookingDayNumber(day) || day.day_number) || i + 1
      return { day, dayNumber, reason: String(reason) }
    }
  }
  return null
}

/** Card notice / alert copy when Reschedule-all is blocked by a specific day. */
export const getPackageRescheduleAllBlockMessage = (
  blocker,
  { forCard = false } = {},
) => {
  if (!blocker) return null
  const dayLabel = blocker.dayNumber ? `Day ${blocker.dayNumber}` : 'One day'
  const reason = String(blocker.reason || '')

  if (reason === 'maxReschedules') {
    return forCard
      ? `Can't reschedule all days — ${dayLabel} used all allowed reschedules.`
      : `You can't reschedule all days because ${dayLabel} has used all allowed reschedules. Open the day details to manage other days individually if they still allow a reschedule.`
  }
  if (reason === 'cutoff') {
    return forCard
      ? `Can't reschedule all days — ${dayLabel} is too close to the visit time.`
      : `You can't reschedule all days because ${dayLabel} is too close to the appointment time. Open the day details to manage other days individually if they still allow a reschedule.`
  }
  if (reason === 'past') {
    return forCard
      ? `Can't reschedule all days — ${dayLabel} can no longer be rescheduled.`
      : `You can't reschedule all days because ${dayLabel} can no longer be rescheduled. Open the day details to manage other days individually if they still allow a reschedule.`
  }
  if (reason === 'offerBlocked') {
    return forCard
      ? 'Rescheduling is turned off for this offer.'
      : 'Rescheduling is turned off for this package offer.'
  }
  return forCard
    ? `Can't reschedule all days — ${dayLabel} cannot be rescheduled.`
    : `You can't reschedule all days because ${dayLabel} cannot be rescheduled. Open the day details to manage other days individually if they still allow a reschedule.`
}

const toIsoDateKeySafe = (value) => {
  if (!value) return null
  if (typeof value === 'string') {
    const iso = value.match(/^(\d{4}-\d{2}-\d{2})/)
    if (iso) return iso[1]
    // "YYYY-MM-DD at HH:MM" or locale strings
    const atSplit = value.split(' at ')[0]
    const iso2 = String(atSplit).match(/^(\d{4}-\d{2}-\d{2})/)
    if (iso2) return iso2[1]
  }
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return null
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const shiftIsoDateKey = (iso, deltaDays) => {
  const key = toIsoDateKeySafe(iso)
  if (!key) return null
  const d = new Date(`${key}T12:00:00`)
  if (Number.isNaN(d.getTime())) return null
  d.setDate(d.getDate() + deltaDays)
  return toIsoDateKeySafe(d)
}

const todayIsoDateKey = () => toIsoDateKeySafe(new Date())

/**
 * When rescheduling one day of a multi-day deal, keep days in sequence:
 * Day N must be after Day N-1 and before Day N+1.
 */
export const getDealRescheduleDateConstraints = (currentBooking, allBookings = []) => {
  if (!currentBooking) return null
  const groupId = currentBooking.group_booking_id
  if (!groupId) return null

  const statusOk = (b) => {
    const s = String(b?.status || '').toLowerCase()
    if (!s || s === 'upcoming' || s === 'confirmed' || s === 'pending' || s === 'completed') {
      return true
    }
    return false
  }

  const groupMembers = (Array.isArray(allBookings) ? allBookings : [])
    .filter((b) => b && b.group_booking_id === groupId && statusOk(b))
    .map((b, index) => ({
      id: b.id,
      dateKey: toIsoDateKeySafe(b.date || b.appointment_date || b.originalData?.date),
      dayNumber: extractBookingDayNumber(b) || null,
      raw: b,
      _idx: index,
    }))
    .filter((m) => m.dateKey)

  if (groupMembers.length < 2) return null

  groupMembers.sort((a, b) => {
    if (a.dayNumber != null && b.dayNumber != null && a.dayNumber !== b.dayNumber) {
      return a.dayNumber - b.dayNumber
    }
    return String(a.dateKey).localeCompare(String(b.dateKey))
  })

  // Fill missing day numbers by sorted order
  groupMembers.forEach((m, i) => {
    if (m.dayNumber == null) m.dayNumber = i + 1
  })

  const current = groupMembers.find((m) => m.id === currentBooking.id)
  if (!current) return null

  const prev = groupMembers
    .filter((m) => m.id !== current.id && m.dayNumber < current.dayNumber)
    .sort((a, b) => b.dayNumber - a.dayNumber)[0]
  const next = groupMembers
    .filter((m) => m.id !== current.id && m.dayNumber > current.dayNumber)
    .sort((a, b) => a.dayNumber - b.dayNumber)[0]

  let minDate = todayIsoDateKey()
  if (prev?.dateKey) {
    const afterPrev = shiftIsoDateKey(prev.dateKey, 1)
    if (afterPrev && afterPrev > minDate) minDate = afterPrev
  }

  // No hard max from the next sibling — consecutive days left Day 1/2 with no free date.
  // Sibling dates stay disabled so visits do not collide; later days can be moved separately.
  const maxDate = null

  const disabledDates = groupMembers
    .filter((m) => m.id !== current.id && m.dateKey)
    .map((m) => m.dateKey)

  return {
    minDate,
    maxDate,
    disabledDates,
    dayNumber: current.dayNumber,
    totalDays: Math.max(...groupMembers.map((m) => m.dayNumber)),
    previousDate: prev?.dateKey || null,
    nextDate: next?.dateKey || null,
  }
}

// Combine database appointments with local bookings
// Convert database appointments to booking format for display
export const convertAppointmentToBooking = (appointment) => {
  let professionalData = appointment.professional_data || null
  if (typeof professionalData === 'string') {
    try {
      professionalData = JSON.parse(professionalData)
    } catch {
      professionalData = null
    }
  }
  let pricing =
    professionalData?.pricing ||
    appointment.pricing ||
    appointment.quote ||
    null
  if (typeof pricing === 'string') {
    try {
      pricing = JSON.parse(pricing)
    } catch {
      pricing = null
    }
  }

  const notes = typeof appointment?.notes === 'string' ? appointment.notes : ''
  const rescheduleTag =
    notes.includes('[RESCHEDULED_FROM:') ||
    notes.includes('[RESCHEDULED_TO:') ||
    notes.includes('[RESCHEDULED_FROM_GROUP:') ||
    notes.includes('[RESCHEDULED_TO_GROUP:') ||
    notes.includes('[CLOSED_FOR_RESCHEDULE]') ||
    notes.includes('[RESCHEDULE_COUNT:') ||
    String(appointment.cancellation_reason || '').toLowerCase() === 'rescheduled' ||
    Boolean(appointment.rescheduled_to_id) ||
    Boolean(appointment.rescheduled_from_id) ||
    Number(appointment.reschedule_count) > 0

  const segments = Array.isArray(appointment.segments)
    ? appointment.segments
    : Array.isArray(appointment.appointment_segments)
    ? appointment.appointment_segments
    : typeof appointment.appointment_segments === 'string'
    ? (() => { try { return JSON.parse(appointment.appointment_segments) } catch { return [] } })()
    : []

  let rawServices = appointment.services
  if (typeof rawServices === 'string') {
    try {
      rawServices = JSON.parse(rawServices)
    } catch {
      rawServices = []
    }
  }

  // Build services array and preserve per-service professionals and schedule times
  let services = Array.isArray(rawServices)
    ? rawServices.map((s, index) => {
        // Service should be an object with id, name, price, duration
        // Extract duration from service object
        let serviceDuration = null

        if (typeof s === 'object' && s !== null) {
          serviceDuration = parseServiceDurationMinutesForPricing(s)
        }

        // Keep a readable duration label; prefer original string when present
        const durationStr =
          typeof s?.duration === 'string' && s.duration.trim()
            ? s.duration
            : serviceDuration
              ? `${serviceDuration} min`
              : `${appointment.duration_minutes || 60} min`

        const rawPrice = (typeof s === 'object' && s !== null)
          ? (s.price_from ?? s.price)
          : (typeof s === 'number' ? s : 0)

        const parsedPrice = (() => {
          if (typeof rawPrice === 'number' && !Number.isNaN(rawPrice)) return rawPrice
          if (typeof rawPrice === 'string') {
            const n = parseFloat(rawPrice.replace(/[^\d.-]/g, ''))
            return Number.isNaN(n) ? 0 : n
          }
          return 0
        })()

        const seg = segments[index] || null

        const baseService = {
          id: s.id || (typeof s === 'object' ? s.id : s),
          name: s.name || (typeof s === 'object' ? s.name : s),
          price: parsedPrice,
          duration: durationStr,
          duration_minutes: serviceDuration || appointment.duration_minutes || 60,
          scheduled_start_time:
            (typeof s === 'object' && (s?.scheduled_start_time || s?.scheduledStartTime || s?.start_time)) ||
            seg?.start_time ||
            null,
          scheduled_end_time:
            (typeof s === 'object' && (s?.scheduled_end_time || s?.scheduledEndTime || s?.end_time)) ||
            seg?.end_time ||
            null,
        }

        // Preserve professional and category info from database service object
        if (typeof s === 'object' && s !== null) {
          baseService.professional = s.professional || null
          baseService.professional_id =
            s.professional_id || (s.professional && s.professional.id) || null
          baseService.price_from = typeof s.price_from === 'number' ? s.price_from : null
          baseService.category_id =
            s.category_id || (s.category && s.category.id) || null
          baseService.category_name =
            s.category_name || (s.category && s.category.name) || null
          if (s.day_number != null) {
            baseService.day_number = s.day_number
          }
        }

        return baseService
      })
    : []

  services = appointment.offer_id || appointment.group_booking_id
    ? services
    : imputeServiceUsdPricesFromAppointmentTotal(services, appointment.total_amount)

  // Derive a primary specialist for simple display (fall back to professional_data.primary)
  const primaryProfessional =
    appointment.professional ||
    professionalData?.primary ||
    (Array.isArray(professionalData?.professionals) &&
      professionalData.professionals.length > 0
      ? professionalData.professionals[0]
      : null)

  return {
    id: appointment.id,
    date: appointment.appointment_date,
    time: { slot: formatTimeFromDB(appointment.start_time) },
    services,
    specialist: primaryProfessional
      ? {
          id: primaryProfessional.id,
          name: primaryProfessional.name,
          specialty: primaryProfessional.role || primaryProfessional.specialty
        }
      : null,
    professionalData: professionalData || null,
    pricing: pricing || null,
    rescheduleTag,
    status:
      appointment.status === 'confirmed'
        ? 'upcoming'
        : appointment.status === 'no_show'
        ? 'missed'
        : appointment.status === 'cancelled'
        ? 'cancelled'
        : appointment.status,
    // Preserve notes so reschedule-count and other tags are available in the web UI
    notes: appointment.notes || '',
    duration: appointment.duration_minutes ? `${appointment.duration_minutes} min` : undefined,
    duration_minutes: appointment.duration_minutes || null,
    // Normalize payment fields so refund logic can detect card-paid appointments
    payment_method: appointment.payment_method || 'cash',
    payment_status: appointment.payment_status || 'unpaid',
    paymentMethod: appointment.payment_method || 'cash',
    paymentStatus: appointment.payment_status || 'unpaid',
    payment_intent_id: appointment.payment_intent_id || null,
    // Support / reference identifiers
    reference_id: appointment.reference_id || null,
    payment_reference_id: appointment.payment_reference_id || null,
    totalAmount: appointment.total_amount,
    total_amount: appointment.total_amount,
    tax_percent:
      appointment.tax_percent ??
      appointment.taxPercent ??
      pricing?.taxPercent ??
      pricing?.tax_percent ??
      null,
    taxPercent:
      appointment.tax_percent ??
      appointment.taxPercent ??
      pricing?.taxPercent ??
      pricing?.tax_percent ??
      null,
    tax_amount:
      appointment.tax_amount ??
      appointment.taxAmount ??
      pricing?.taxAmount ??
      null,
    createdAt: appointment.created_at,
    statusUpdatedAt: appointment.updated_at,
    review: appointment.review || null, // Preserve review data if exists
    reviews: Array.isArray(appointment.reviews) ? appointment.reviews : [],
    admin_cancellation_reason: appointment.admin_cancellation_reason || null,
    cancellation_reason: appointment.cancellation_reason || null,
    rescheduled_to_id: appointment.rescheduled_to_id || null,
    rescheduled_from_id: appointment.rescheduled_from_id || null,
    salon_id: appointment.salon_id || appointment.salonId || null,
    salonId: appointment.salon_id || appointment.salonId || null,
    salon_name:
      appointment.salon_name ||
      appointment.salonName ||
      appointment.salon?.name ||
      null,
    salonName:
      appointment.salon_name ||
      appointment.salonName ||
      appointment.salon?.name ||
      null,
    offer_id: appointment.offer_id || null,
    group_booking_id: appointment.group_booking_id || null,
    package_manage_mode:
      appointment.package_manage_mode ||
      appointment.main_booking?.manage_mode ||
      (appointment.offer_id || appointment.main_booking_type === 'package'
        ? 'all'
        : (appointment.group_booking_id ? 'per_day' : null)),
    main_id: appointment.main_id || appointment.main_booking?.id || null,
    main_reference_id:
      appointment.main_reference_id ||
      appointment.main_booking?.reference_id ||
      null,
    main_booking_type:
      appointment.main_booking_type ||
      appointment.main_booking?.booking_type ||
      null,
    main_booking: appointment.main_booking
      ? {
          id: appointment.main_booking.id || appointment.main_id || null,
          reference_id:
            appointment.main_booking.reference_id ||
            appointment.main_reference_id ||
            null,
          booking_type:
            appointment.main_booking.booking_type ||
            appointment.main_booking_type ||
            null,
          manage_mode: appointment.main_booking.manage_mode || null,
          group_booking_id:
            appointment.main_booking.group_booking_id ||
            appointment.group_booking_id ||
            null,
          offer_id:
            appointment.main_booking.offer_id || appointment.offer_id || null,
          label:
            appointment.main_booking.label ||
            (appointment.main_booking.booking_type === 'package'
              ? 'Package'
              : appointment.main_booking.booking_type === 'multi_visit'
                ? 'Multi-visit'
                : appointment.main_booking.booking_type === 'single'
                  ? 'Single'
                  : null),
        }
      : null,
    offer_title:
      appointment.offer_title ||
      appointment.offer?.title ||
      appointment.hero_offers?.title ||
      null,
    offer_total_days:
      appointment.offer_total_days ||
      appointment.offer?.total_days ||
      appointment.hero_offers?.total_days ||
      null,
    starts_at: appointment.hero_offers?.starts_at || appointment.starts_at || null,
    ends_at: appointment.hero_offers?.ends_at || appointment.ends_at || null,
    ...buildOfferPolicyFields({
      ...(appointment.hero_offers || {}),
      ...(appointment.offer || {}),
      starts_at: appointment.hero_offers?.starts_at || appointment.starts_at || null,
      ends_at: appointment.hero_offers?.ends_at || appointment.ends_at || null,
      allowed_payment_methods:
        appointment.hero_offers?.allowed_payment_methods ||
        appointment.allowed_payment_methods ||
        appointment.offer?.allowed_payment_methods,
      payment_methods:
        appointment.hero_offers?.payment_methods ||
        appointment.payment_methods ||
        appointment.offer?.payment_methods,
      cancel_allowed:
        appointment.hero_offers?.cancel_allowed ??
        appointment.cancel_allowed ??
        appointment.offer?.cancel_allowed,
      reschedule_allowed:
        appointment.hero_offers?.reschedule_allowed ??
        appointment.reschedule_allowed ??
        appointment.offer?.reschedule_allowed,
      cancel_policy_override:
        appointment.hero_offers?.cancel_policy_override ??
        appointment.cancel_policy_override ??
        appointment.offer?.cancel_policy_override,
      reschedule_policy_override:
        appointment.hero_offers?.reschedule_policy_override ??
        appointment.reschedule_policy_override ??
        appointment.offer?.reschedule_policy_override,
      allow_cancel: appointment.hero_offers?.allow_cancel ?? appointment.allow_cancel,
      allow_reschedule: appointment.hero_offers?.allow_reschedule ?? appointment.allow_reschedule,
      override_cancel_policy:
        appointment.hero_offers?.override_cancel_policy ?? appointment.override_cancel_policy,
      override_reschedule_policy:
        appointment.hero_offers?.override_reschedule_policy ?? appointment.override_reschedule_policy,
    }),
    day_number: extractBookingDayNumber(appointment),
    segments,
  }
}

// Helper to parse time string to Date object
export const parseAppointmentDateTime = (booking) => {
  if (!booking.date) return null
  
  const appointmentDate = new Date(booking.date)
  if (isNaN(appointmentDate.getTime())) return null
  
  if (booking.time) {
    const timeStr = booking.time.slot || booking.time || ''
    if (timeStr) {
      const [time, period] = timeStr.split(' ')
      const [hours, minutes] = time.split(':')
      let hour24 = parseInt(hours) || 0
      if (period === 'PM' && hour24 !== 12) hour24 += 12
      if (period === 'AM' && hour24 === 12) hour24 = 0
      
      appointmentDate.setHours(hour24, parseInt(minutes) || 0, 0, 0)
    }
  }
  
  return appointmentDate
}

/**
 * Unique professionals on a booking who should receive separate reviews.
 * Merges per-service assignments and professionalData (needed for offers/packages).
 */
export const getBookingProfessionalsForReview = (booking) => {
  if (!booking) return []

  const byId = new Map()
  const addProfessional = (prof, appointmentId = null) => {
    if (!prof) return
    const id = prof.id != null ? String(prof.id) : ''
    if (!id || id === 'any' || id === 'null' || id === 'undefined') return
    const existing = byId.get(id)
    if (existing) {
      if (appointmentId && !existing.appointmentIds.includes(appointmentId)) {
        existing.appointmentIds.push(appointmentId)
      }
      if ((!existing.name || existing.name === 'Professional') && (prof.name || prof.full_name)) {
        existing.name = prof.name || prof.full_name
      }
      return
    }
    byId.set(id, {
      id,
      name: prof.name || prof.full_name || 'Professional',
      appointmentIds: appointmentId ? [appointmentId] : [],
    })
  }

  const appointmentId = booking.id || null
  const services = Array.isArray(booking.services) ? booking.services : []
  services.forEach((service) => {
    if (service?.professional) {
      addProfessional(service.professional, appointmentId)
    }
    if (service?.professional_id) {
      addProfessional(
        {
          id: service.professional_id,
          name: service.professional?.name || service.professional_name || service.professionalName || 'Professional',
        },
        appointmentId
      )
    }
  })

  const list = Array.isArray(booking.professionalData?.professionals)
    ? booking.professionalData.professionals
    : Array.isArray(booking.professional_data?.professionals)
      ? booking.professional_data.professionals
      : []
  list.forEach((p) => addProfessional(p, appointmentId))

  const ids = Array.isArray(booking.professionalData?.professionalIds)
    ? booking.professionalData.professionalIds
    : Array.isArray(booking.professional_data?.professionalIds)
      ? booking.professional_data.professionalIds
      : []
  ids.forEach((id) => addProfessional({ id, name: 'Professional' }, appointmentId))

  addProfessional(booking.professionalData?.primary || booking.professional_data?.primary, appointmentId)
  addProfessional(booking.specialist, appointmentId)
  addProfessional(booking.professional, appointmentId)

  if (booking.professional_id) {
    addProfessional(
      {
        id: booking.professional_id,
        name: booking.specialist?.name || booking.professional?.name || 'Professional',
      },
      appointmentId
    )
  }

  return Array.from(byId.values())
}

/**
 * Unique professionals across all days of a package/offer booking.
 */
const isCancelledLikeStatus = (status) => {
  const s = String(status || '').toLowerCase()
  return ['cancelled', 'canceled', 'no_show', 'missed'].includes(s)
}

/**
 * Unique professionals across package days that can be reviewed.
 * Skip cancelled/no-show leftovers — those appointment IDs fail API review create.
 */
export const getDealProfessionalsForReview = (days = []) => {
  const byId = new Map()
  const actionable = (days || []).filter((day) => !isCancelledLikeStatus(day?.status))
  const ordered = [...actionable].sort((a, b) => {
    const ac = String(a?.status || '').toLowerCase() === 'completed' ? 0 : 1
    const bc = String(b?.status || '').toLowerCase() === 'completed' ? 0 : 1
    return ac - bc
  })
  ordered.forEach((day) => {
    getBookingProfessionalsForReview(day).forEach((prof) => {
      const existing = byId.get(prof.id)
      if (!existing) {
        byId.set(prof.id, {
          id: prof.id,
          name: prof.name,
          appointmentIds: [...(prof.appointmentIds || (day.id ? [day.id] : []))],
        })
        return
      }
      ;(prof.appointmentIds || (day.id ? [day.id] : [])).forEach((aid) => {
        if (aid && !existing.appointmentIds.includes(aid)) {
          existing.appointmentIds.push(aid)
        }
      })
      if ((!existing.name || existing.name === 'Professional') && prof.name) {
        existing.name = prof.name
      }
    })
  })
  return Array.from(byId.values())
}

export const getDealReviewKey = (groupBookingId) =>
  groupBookingId ? `deal:${groupBookingId}` : null

/**
 * Package/offer reviews only after every active visit day is completed.
 * Pass the FULL group (siblings from allBookings), not only completed-tab days.
 *
 * Do NOT use raw `days.length` for expected size — reschedule leftovers (cancelled
 * prior visits) inflate the group and wrongly keep "Leave a review" locked when
 * both package days are already completed.
 */
export const areAllPackageVisitsCompleted = (groupDays = [], { totalDays = null } = {}) => {
  const days = Array.isArray(groupDays) ? groupDays.filter(Boolean) : []
  if (days.length === 0) return false

  const dayNumOf = (d) => Number(extractBookingDayNumber(d) || d.day_number) || 0
  const maxDayNum = Math.max(0, ...days.map(dayNumOf))
  // Declared package size / max day_number only — never row count
  const expected = Math.max(
    Number(totalDays) || 0,
    ...days.map((d) => Number(d.offer_total_days || d.offerTotalDays || d.total_days) || 0),
    maxDayNum,
  )

  // One live visit per package day (drop cancelled/no-show leftovers)
  const actionable = pickOneVisitPerPackageDay(
    days.filter((d) => !isCancelledLikeStatus(d?.status)),
  )
  if (actionable.length === 0) return false

  const statusOf = (d) => String(d?.status || '').toLowerCase()
  if (!actionable.every((d) => statusOf(d) === 'completed')) return false

  if (expected >= 2) {
    // Cancelled slots still resolve that day (customer cannot complete it)
    const cancelledUnique = pickOneVisitPerPackageDay(
      days.filter((d) => isCancelledLikeStatus(d?.status)),
    )
    const resolved = new Set()
    for (const d of actionable) {
      const n = dayNumOf(d)
      resolved.add(n > 0 ? `d:${n}` : `id:${d.id}`)
    }
    for (const d of cancelledUnique) {
      const n = dayNumOf(d)
      resolved.add(n > 0 ? `d:${n}` : `id:${d.id}`)
    }
    if (resolved.size < expected && actionable.length < expected) return false
  }

  return true
}

// Helper to get display string for professionals (supports multi-professional bookings)
export const getBookingProfessionalDisplay = (booking) => {
  if (!booking) return 'N/A'

  const professionalsList = Array.isArray(booking.professionalData?.professionals)
    ? booking.professionalData.professionals
    : []

  // If admin reassigns a single-service appointment, the canonical assignment is the primary professional.
  // Services payload may still contain the old professional (stale), so prefer primary in that case.
  const isSingleService = Array.isArray(booking.services) && booking.services.length === 1
  if (isSingleService && booking.professionalData?.primary?.name) {
    return booking.professionalData.primary.name
  }

  // Collect names from BOTH:
  // - professionalData.professionals (DB-level mapping)
  // - booking.services[].professional (service-level mapping; may include "Any Specialist")
  const serviceProfessionals = Array.isArray(booking.services)
    ? booking.services
        .map(s => s && (s.professional?.name || s.professional_name))
        .filter(Boolean)
    : []

  // IMPORTANT: If we can derive professionals from the services list, treat that as the source of truth.
  // This prevents showing stale/previous professionals that might still exist in professionalData
  // after an admin changes professional assignment.
  const hasServiceProfessionals = serviceProfessionals.length > 0

  const names = hasServiceProfessionals
    ? Array.from(new Set(serviceProfessionals))
    : Array.from(new Set(professionalsList.map(p => p && p.name).filter(Boolean)))

  if (names.length > 0) {
    return names.join(', ')
  }

  return (
    booking.professionalData?.primary?.name ||
    (professionalsList[0] && professionalsList[0].name) ||
    booking.specialist?.name ||
    'N/A'
  )
}

// Helper to check if appointment is expired (past date/time)
export const isAppointmentExpired = (booking) => {
  const appointmentDateTime = parseAppointmentDateTime(booking)
  if (!appointmentDateTime) return false
  
  const now = new Date()
  return appointmentDateTime < now
}

// Helper to check if appointment is available for rescheduling/cancellation
// Note: Hardcoded time restrictions have been removed - now only checks if appointment is in the future
export const isAppointmentAtLeastOneHourAway = (booking) => {
  const appointmentDateTime = parseAppointmentDateTime(booking)
  if (!appointmentDateTime) return false
  
  const now = new Date()
  // Allow rescheduling/cancellation if appointment is in the future
  return appointmentDateTime > now
}

/**
 * Whether this appointment is a visit/day of a multi-day offer/package booking
 * that must be priced with its own day services (mirroring mobile app).
 */
export const shouldPriceOfferDaySeparately = (booking, inDeal = false) => {
  if (!booking) return false
  if (inDeal) return true
  const hasGroup = Boolean(
    booking.group_booking_id ||
      booking.groupBookingId ||
      booking.originalData?.group_booking_id
  )
  const isOffer = Boolean(
    booking.offer_id ||
      booking.offerId ||
      booking.isPackageOffer ||
      booking.package_manage_mode === 'all' ||
      isOfferDealBooking(booking)
  )
  return hasGroup && isOffer
}

/**
 * Calculates that day's own scoped amounts (subtotal, discount, tax, total)
 * using only that day's services and applying the offer discount % and tax %.
 */
export const getDayScopedOfferPricing = (booking) => {
  const services = Array.isArray(booking?.services) ? booking.services : []
  const daySubtotal =
    Math.round(
      services.reduce(
        (sum, s) =>
          sum + (parseFloat(s?.price ?? s?.price_from ?? s?.price_final ?? 0) || 0),
        0
      ) * 100
    ) / 100

  let pricing =
    booking?.pricing ||
    booking?.professionalData?.pricing ||
    booking?.professional_data?.pricing ||
    booking?.originalData?.pricing ||
    null
  if (typeof pricing === 'string') {
    try {
      pricing = JSON.parse(pricing)
    } catch {
      pricing = null
    }
  }
  const primary = booking?.primaryBooking || booking?.packagePrimary || null
  let primaryPricing =
    primary?.pricing ||
    primary?.professionalData?.pricing ||
    primary?.professional_data?.pricing ||
    null
  if (typeof primaryPricing === 'string') {
    try {
      primaryPricing = JSON.parse(primaryPricing)
    } catch {
      primaryPricing = null
    }
  }

  const effectivePricing =
    pricing && (Number(pricing.subtotal || 0) > 0 || Number(pricing.total || 0) > 0)
      ? pricing
      : primaryPricing

  // 1. Discount percentage (from quote / appointment / offer / derived from package amounts)
  let discountPct = null
  const candidatePercents = [
    effectivePricing?.discountPercent,
    booking?.discount_percent,
    booking?.discountPercent,
    booking?.offer?.discount_percent,
    booking?.deal?.discountPercent,
    primary?.discount_percent,
    primary?.discountPercent,
    primary?.offer?.discount_percent,
  ]
  for (const val of candidatePercents) {
    if (val != null && Number.isFinite(Number(val)) && Number(val) > 0) {
      discountPct = Number(val)
      break
    }
  }

  // If % is missing but package has discountAmount + subtotal, derive:
  // discountPct = (packageDiscountAmount / packageSubtotal) * 100
  if (discountPct == null) {
    const pSub = Number(effectivePricing?.subtotal || 0)
    const pDisc = Number(
      effectivePricing?.discountAmount ?? effectivePricing?.discount ?? 0
    )
    if (pSub > 0 && pDisc > 0) {
      discountPct = Math.round(((pDisc / pSub) * 100) * 100) / 100
    } else {
      discountPct = 0
    }
  }

  const dayDiscount = Math.round(daySubtotal * (discountPct / 100) * 100) / 100
  const afterDiscount = Math.max(0, Math.round((daySubtotal - dayDiscount) * 100) / 100)

  // 2. Tax percentage (from quote / appointment / derived)
  let taxPct = null
  const candidateTaxPercents = [
    effectivePricing?.taxPercent,
    booking?.tax_percent,
    booking?.taxPercent,
    primary?.tax_percent,
    primary?.taxPercent,
  ]
  for (const val of candidateTaxPercents) {
    if (val != null && Number.isFinite(Number(val)) && Number(val) > 0) {
      taxPct = Number(val)
      break
    }
  }

  if (taxPct == null) {
    const pSub = Number(effectivePricing?.subtotal || 0)
    const pDisc = Number(
      effectivePricing?.discountAmount ?? effectivePricing?.discount ?? 0
    )
    const pTax = Number(effectivePricing?.taxAmount ?? 0)
    const pTaxable = Math.max(0, pSub - pDisc)
    if (pTaxable > 0 && pTax > 0) {
      taxPct = Math.round(((pTax / pTaxable) * 100) * 100) / 100
    } else {
      taxPct = 0
    }
  }

  const dayTax = Math.round(afterDiscount * (taxPct / 100) * 100) / 100
  const dayTotal = Math.round((afterDiscount + dayTax) * 100) / 100

  return {
    subtotal: daySubtotal,
    discount: dayDiscount,
    discountPercent: discountPct,
    tax: dayTax,
    taxPercent: taxPct,
    total: dayTotal,
    afterDiscount,
  }
}

export const calculateBookingTotal = (booking) => {
  const visitShare = getAppointmentVisitAmountUSD(booking)
  if (visitShare > 0.009) return visitShare
  if (shouldPriceOfferDaySeparately(booking)) {
    return getDayScopedOfferPricing(booking).total
  }
  // Use totalAmount from database if available, otherwise calculate from services
  if (booking.totalAmount) {
    return parseFloat(booking.totalAmount)
  }
  return (booking.services || []).reduce((sum, service) => sum + parseFloat(service.price || 0), 0)
}

/** Subtotal / tax / total for appointment details (tax is baked into total_amount). */
export const getBookingTaxBreakdown = (booking, totalOverride = null) => {
  if (shouldPriceOfferDaySeparately(booking)) {
    const scoped = getDayScopedOfferPricing(booking)
    const serverShare = pickServerVisitShareUsd(booking)
    if (serverShare != null) {
      return { ...scoped, total: serverShare }
    }
    const visitShare = getAppointmentVisitAmountUSD(booking)
    if (visitShare > 0.009) {
      return { ...scoped, total: visitShare }
    }
    return scoped
  }
  let pricing =
    booking?.pricing ||
    booking?.professionalData?.pricing ||
    booking?.professional_data?.pricing ||
    booking?.originalData?.pricing ||
    booking?.originalData?.professional_data?.pricing ||
    null

  if (typeof pricing === 'string') {
    try {
      pricing = JSON.parse(pricing)
    } catch {
      pricing = null
    }
  }

  const isOfferPackage =
    booking?.package_manage_mode === 'all' ||
    Boolean(booking?.offer_id || booking?.offerId) ||
    Boolean(booking?.isPackageOffer)

  // Offer package (manageMode: all): Day 1 often holds the full package charge; Day 2+ may be $0.
  // Prefer package quote from Day 1 / primary's professional_data.pricing for the package total breakdown
  if (
    isOfferPackage &&
    (!pricing || (Number(pricing.total || 0) === 0 && Number(pricing.subtotal || 0) === 0))
  ) {
    const primary = booking?.primaryBooking || booking?.packagePrimary || null
    let primaryPricing =
      primary?.pricing ||
      primary?.professionalData?.pricing ||
      primary?.professional_data?.pricing ||
      null
    if (typeof primaryPricing === 'string') {
      try {
        primaryPricing = JSON.parse(primaryPricing)
      } catch {
        primaryPricing = null
      }
    }
    if (primaryPricing) {
      pricing = primaryPricing
    }
  }

  const services = Array.isArray(booking?.services) ? booking.services : []
  const servicesSum = Math.round(
    services.reduce((sum, service) => sum + (parseFloat(service.price || service.price_from || 0) || 0), 0) * 100,
  ) / 100

  let subtotal = 0
  let discount = 0
  let discountPercent = 0
  let tax = 0
  let taxPercent = 0
  let total = 0

  if (pricing && (Number.isFinite(Number(pricing.subtotal)) || Number.isFinite(Number(pricing.total)))) {
    subtotal =
      Number(pricing.subtotal) != null && Number.isFinite(Number(pricing.subtotal)) && Number(pricing.subtotal) > 0
        ? Math.round(Number(pricing.subtotal) * 100) / 100
        : servicesSum

    const offerDiscount = Number(pricing.discountAmount) || 0
    const promoDiscount = Number(pricing.promoDiscount) || 0
    discount = Math.round(Math.max(0, offerDiscount + promoDiscount) * 100) / 100
    discountPercent = Number(pricing.discountPercent) || 0

    tax =
      Number(pricing.taxAmount) != null && Number.isFinite(Number(pricing.taxAmount))
        ? Math.round(Math.max(0, Number(pricing.taxAmount)) * 100) / 100
        : 0
    taxPercent = Number(pricing.taxPercent) || 0

    if (Number(pricing.total) != null && Number.isFinite(Number(pricing.total)) && Number(pricing.total) > 0) {
      total = Math.round(Number(pricing.total) * 100) / 100
    } else if (totalOverride != null && Number.isFinite(Number(totalOverride))) {
      total = Math.round(Math.max(0, Number(totalOverride)) * 100) / 100
    } else {
      total = Math.round(Math.max(0, Number(calculateBookingTotal(booking)) || 0) * 100) / 100
    }
  } else {
    // Fallback if pricing missing:
    // Subtotal = sum of services
    // Discount = discount / discount_amount if present
    // Tax = total_amount − (subtotal − discount) when that is > 0
    // Total = total_amount
    subtotal = servicesSum
    discount = Math.round(
      Math.max(
        0,
        Number(booking?.discount || booking?.discount_amount || booking?.discountAmount || 0) || 0,
      ) * 100,
    ) / 100
    discountPercent = Number(booking?.discount_percent || booking?.discountPercent || 0)

    const totalRaw =
      totalOverride != null && Number.isFinite(Number(totalOverride))
        ? Number(totalOverride)
        : calculateBookingTotal(booking)
    total = Math.round(Math.max(0, Number(totalRaw) || 0) * 100) / 100

    const afterDiscountFallback = Math.max(0, subtotal - discount)
    tax = Math.round((total - afterDiscountFallback) * 100) / 100
    if (tax < 0.01) tax = 0
    if (tax > total) tax = 0
    taxPercent = Number(booking?.tax_percent || booking?.taxPercent || 0)
  }

  const afterDiscount = Math.round(Math.max(0, subtotal - discount) * 100) / 100
  if (tax < 0.01) tax = 0
  if (tax > total) tax = 0

  return { subtotal, discount, discountPercent, tax, taxPercent, total, afterDiscount }
}

export const calculateBookingDuration = (booking) => {
  const totalMinutes = (booking.services || []).reduce((sum, service) => {
    const minutes =
      (typeof service.duration_minutes === 'number' && service.duration_minutes > 0
        ? service.duration_minutes
        : parseServiceDuration(service.duration || service)) || 0
    return sum + minutes
  }, 0)
  return totalMinutes
}

// Helper to parse service duration (handles "50 min", "2 hr", "1 hr 30 mins", numbers)
export const parseServiceDuration = (duration) => {
  if (!duration && duration !== 0) return 0
  if (typeof duration === 'number') return Math.max(0, Math.floor(duration))
  if (typeof duration === 'object') {
    return parseServiceDurationMinutesForPricing(duration)
  }
  if (typeof duration === 'string') {
    const first = duration.split('-')[0].trim()
    let minutes = 0
    const hrMatch = first.match(/(\d+(?:[.,]\d+)?)\s*hr/i)
    const minMatch = first.match(/(\d+)\s*min/i)
    if (hrMatch) minutes += Math.round(parseFloat(hrMatch[1].replace(',', '.')) * 60)
    if (minMatch) minutes += parseInt(minMatch[1], 10)
    if (!hrMatch && !minMatch) {
      const match = first.match(/(\d+)/)
      if (match) minutes += parseInt(match[1], 10)
    }
    return minutes
  }
  return 0
}

// Helper to extract start time from booking time (handles both slot format and plain time)
export const extractStartTime = (bookingTime) => {
  if (!bookingTime) return null
  const timeStr = bookingTime.slot || bookingTime || ''
  if (!timeStr) return null
  
  // Handle slot format like "9:00 AM - 9:45 AM"
  if (timeStr.includes(' - ')) {
    return timeStr.split(' - ')[0].trim()
  }
  
  // Handle plain time format like "9:00 AM"
  return timeStr.trim()
}

// Helper to convert time string to minutes from midnight
export const timeToMinutes = (timeStr) => {
  if (!timeStr) return 0
  const [time, period] = timeStr.split(' ')
  const [hours, minutes] = time.split(':')
  let hour24 = parseInt(hours) || 0
  if (period === 'PM' && hour24 !== 12) hour24 += 12
  if (period === 'AM' && hour24 === 12) hour24 = 0
  
  return hour24 * 60 + (parseInt(minutes) || 0)
}

// Helper to convert minutes from midnight to time string
export const minutesToTime = (minutes) => {
  const totalMinutes = minutes % (24 * 60)
  const hour24 = Math.floor(totalMinutes / 60)
  const min = totalMinutes % 60
  
  const period = hour24 >= 12 ? 'PM' : 'AM'
  const displayHour = hour24 > 12 ? hour24 - 12 : (hour24 === 0 ? 12 : hour24)
  
  return `${displayHour}:${min.toString().padStart(2, '0')} ${period}`
}

// Calculate service start and end times based on cumulative duration
export const calculateServiceTimeRange = (bookingTime, cumulativeDuration, serviceDuration) => {
  if (!bookingTime || !serviceDuration) return { start: '', end: '' }
  
  // Extract the base start time from booking
  const baseStartTimeStr = extractStartTime(bookingTime)
  if (!baseStartTimeStr) return { start: '', end: '' }
  
  // Convert base start time to minutes
  const baseStartMinutes = timeToMinutes(baseStartTimeStr)
  
  // Calculate this service's start time (base + cumulative duration)
  const serviceStartMinutes = baseStartMinutes + cumulativeDuration
  const serviceStartTime = minutesToTime(serviceStartMinutes)
  
  // Calculate this service's end time (start + service duration)
  const serviceEndMinutes = serviceStartMinutes + serviceDuration
  const serviceEndTime = minutesToTime(serviceEndMinutes)
  
  return { start: serviceStartTime, end: serviceEndTime }
}

/**
 * Effective payment_status for display (API contract — keep web/app aligned):
 * - paid     → Paid (Card/Cash)
 * - unpaid   → Unpaid (Card/Cash)
 * - refunded → Refunded (full refund, no fee kept)
 * - partial  → Partially refunded (refund after cancellation fee)
 * Slots closed by reschedule keep "paid" for card bookings (system close must not look unpaid/partial).
 */
export const resolveEffectivePaymentStatus = (booking) => {
  const raw = String(booking?.paymentStatus || booking?.payment_status || '').toLowerCase()
  if (raw === 'refunded') return 'refunded'
  if (raw === 'paid') return 'paid'

  const method = String(booking?.paymentMethod || booking?.payment_method || '').toLowerCase()
  const hasCardProof = Boolean(
    booking?.payment_intent_id ||
      booking?.paymentIntentId ||
      booking?.payment_reference_id ||
      booking?.paymentReferenceId,
  )
  const status = String(booking?.status || '').toLowerCase()
  const isCancelled = status === 'cancelled' || status === 'canceled'
  const notes = getBookingNotesText(booking)
  // Only slots closed *for* a reschedule — not appointments that were later cancelled
  // after a prior reschedule (those keep payment_status partial / Partially refunded).
  const closedByReschedule =
    isClosedForReschedule(booking) ||
    isRescheduleSupersededBooking(booking) ||
    (isCancelled &&
      (notes.includes('[CLOSED_FOR_RESCHEDULE]') || notes.includes('[RESCHEDULED_TO:')))

  // Card booking closed by reschedule must still read as Paid (system close must not look unpaid/partial)
  if (closedByReschedule && method === 'card' && (hasCardProof || raw === 'partial' || raw === 'unpaid')) {
    return 'paid'
  }

  // Multi-day package child visit: mirror primary package payment outcome
  if (
    raw !== 'paid' &&
    raw !== 'refunded' &&
    raw !== 'partial' &&
    (booking?.primaryBooking || booking?.packagePrimary)
  ) {
    const primary = booking.primaryBooking || booking.packagePrimary
    const primaryStatus = String(primary?.paymentStatus || primary?.payment_status || '').toLowerCase()
    if (primaryStatus === 'paid' || primaryStatus === 'partial' || primaryStatus === 'refunded') {
      return primaryStatus
    }
  }

  if (raw === 'partial') return 'partial'
  return raw || 'unpaid'
}

export const getPaymentStatus = (booking) => {
  const status = resolveEffectivePaymentStatus(booking)
  const paymentMethod = booking?.paymentMethod || booking?.payment_method || 'cash'
  
  if (status === 'refunded') {
    return 'Refunded'
  }

  if (status === 'partial') {
    return 'Partially refunded'
  }
  
  if (status === 'paid') {
    return `Paid (${paymentMethod === 'card' ? 'Card' : 'Cash'})`
  }
  
  return `Unpaid (${paymentMethod === 'card' ? 'Card' : 'Cash'})`
}

/** Tailwind classes for payment badge — aligns with mobile (emerald paid, red unpaid, amber refunded/partial). */
export const getPaymentStatusBadgeClass = (booking) => {
  const status = resolveEffectivePaymentStatus(booking)
  if (status === 'refunded' || status === 'partial') {
    return 'text-amber-800 bg-amber-50 border border-amber-200'
  }
  if (status === 'paid') {
    return 'text-emerald-800 bg-emerald-100'
  }
  return 'text-red-800 bg-red-50'
}

export const buildNotificationFromBooking = (booking) => {
  if (!booking) return null
  const services = Array.isArray(booking.services) ? booking.services : []
  const primaryService = services[0]?.name || services[0] || 'Selected service'
  const extraCount = services.length > 1 ? ` +${services.length - 1} more` : ''
  const specialistName = getBookingProfessionalDisplay(booking) || 'our specialist'
  const dateLabel = formatDateForDisplay(booking.date)
  const timeSlot = booking.time?.slot || booking.time || ''
  const baseDescription = `${primaryService}${extraCount} with ${specialistName}`
  const timestamp = booking.statusUpdatedAt || booking.updatedAt || booking.createdAt || booking.date || new Date().toISOString()

  let type = 'appointment_booked'
  let title = 'Appointment Booked'
  let message = `Your appointment for ${baseDescription} is confirmed for ${dateLabel}${timeSlot ? ` at ${timeSlot}` : ''}.`

  if (booking.status === 'cancelled') {
    type = 'appointment_cancelled'
    title = 'Appointment Cancelled'
    message = `${baseDescription} on ${dateLabel}${timeSlot ? ` at ${timeSlot}` : ''} was cancelled.`
    const acr =
      typeof booking.admin_cancellation_reason === 'string'
        ? booking.admin_cancellation_reason.trim()
        : ''
    if (acr) {
      message += `\n\nReason: ${acr}`
    }
  } else if (booking.status === 'completed') {
    type = 'appointment_completed'
    title = 'Appointment Completed'
    message = `You completed ${baseDescription} on ${dateLabel}${timeSlot ? ` at ${timeSlot}` : ''}.`
  }

  return {
    id: `${booking.id}-${booking.status}`,
    bookingId: booking.id,
    relatedId: booking.id,
    type,
    rawType: type,
    title,
    message,
    timestamp,
  }
}
