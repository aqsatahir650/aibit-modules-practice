/**
 * SING / BUN parent booking display helpers.
 * Prefer server decoration — never invent SING/BUN/MAIN ids client-side.
 *
 * SING-… = single (1 visit)
 * BUN-…  = Multi-visit | Package bundle
 */

import {
  getAppointmentVisitAmountUSD,
  getUnifiedPackageStatus,
  getUnifiedPackageStatusLabel,
  sumVisitShareAmountsUsd,
} from './visitShareAmount'

export {
  getUnifiedPackageStatus,
  getUnifiedPackageStatusLabel,
  getAppointmentVisitAmountUSD,
  sumVisitShareAmountsUsd,
}

const normalizeParentRef = (ref) => {
  if (!ref) return null
  return String(ref)
}

export const getMainId = (apt) =>
  apt?.main_id || apt?.mainId || apt?.main_booking?.id || null

export const getMainReferenceId = (apt) => {
  const ref =
    apt?.main_reference_id ||
    apt?.mainReferenceId ||
    apt?.main_booking?.reference_id ||
    apt?.mainBooking?.reference_id ||
    null
  return normalizeParentRef(ref)
}

export const getMainBookingType = (apt) => {
  const fromServer =
    apt?.main_booking_type ||
    apt?.mainBookingType ||
    apt?.main_booking?.booking_type ||
    apt?.mainBooking?.booking_type ||
    null
  if (
    fromServer === 'package' ||
    fromServer === 'multi_visit' ||
    fromServer === 'single'
  ) {
    return fromServer
  }

  const ref = getMainReferenceId(apt) || ''
  if (ref.startsWith('SING-')) return 'single'
  if (ref.startsWith('BUN-') || ref.startsWith('MAIN-')) {
    const offerId = apt?.offer_id || apt?.offerId
    return offerId ? 'package' : 'multi_visit'
  }

  const offerId = apt?.offer_id || apt?.offerId
  const groupId = apt?.group_booking_id || apt?.groupBookingId
  if (offerId && groupId) return 'package'
  if (groupId && !offerId) return 'multi_visit'
  if (getMainId(apt) || getMainReferenceId(apt)) return 'single'
  return null
}

export const isBundleParent = (apt) => {
  const t = getMainBookingType(apt)
  return t === 'multi_visit' || t === 'package'
}

export const isSingleParent = (apt) => {
  const t = getMainBookingType(apt)
  if (t === 'single') return true
  const ref = getMainReferenceId(apt) || ''
  return ref.startsWith('SING-')
}

export const getMainBookingLabel = (aptOrType) => {
  const type =
    typeof aptOrType === 'string' ? aptOrType : getMainBookingType(aptOrType)
  if (type === 'package') return 'Package'
  if (type === 'multi_visit') return 'Multi-visit'
  if (type === 'single') return 'Single'
  const nested =
    aptOrType?.main_booking?.label || aptOrType?.mainBooking?.label || null
  return nested || null
}

/** Prefer SING-/BUN- parent id; APT-… for children when preferMain is false. */
export const getMainOrAppointmentDisplayId = (apt, { preferMain = true } = {}) => {
  if (preferMain) {
    const mainRef = getMainReferenceId(apt)
    if (mainRef) return mainRef
  }
  const ref = apt?.reference_id || apt?.referenceId
  if (ref) return String(ref)
  const id = String(apt?.id || '')
  return id.length >= 8 ? `#${id.slice(0, 8).toUpperCase()}` : '#----'
}

/**
 * Parent amount across visits: sum per-visit shares (never Day-1 dump alone).
 */
export const sumMainVisitAmountsUsd = (visits = []) => {
  const list = Array.isArray(visits) ? visits : []
  if (!list.length) return 0
  const shareSum = sumVisitShareAmountsUsd(list)
  if (shareSum > 0.009) return shareSum
  const amounts = list.map(
    (v) => Number(v?.total_amount ?? v?.totalAmount ?? v?.packageTotal ?? 0) || 0,
  )
  const sum = amounts.reduce((a, b) => a + b, 0)
  const max = Math.max(...amounts, 0)
  const hasZeroAndPaid =
    amounts.some((a) => a <= 0.009) && amounts.some((a) => a > 0.009)
  return Math.round((hasZeroAndPaid ? max : sum) * 100) / 100
}

export const summarizeMainVisitStatuses = (visits = []) => {
  const counts = {}
  for (const v of Array.isArray(visits) ? visits : []) {
    let status = String(v?.status || '').toLowerCase()
    if (status === 'canceled') status = 'cancelled'
    if (status === 'upcoming' || status === 'pending') status = 'confirmed'
    if (status === 'no_show') status = 'missed'
    if (!status) continue
    counts[status] = (counts[status] || 0) + 1
  }
  return counts
}

export const formatMainStatusSummary = (visits = []) => {
  const packageStatus = getUnifiedPackageStatus(visits)
  if (packageStatus === 'partially_completed') {
    return getUnifiedPackageStatusLabel(packageStatus)
  }
  const counts = summarizeMainVisitStatuses(visits)
  const order = ['confirmed', 'completed', 'cancelled', 'missed']
  const parts = order
    .filter((k) => counts[k] > 0)
    .map((k) => {
      const n = counts[k]
      const label =
        k === 'confirmed'
          ? 'confirmed'
          : k === 'completed'
            ? 'completed'
            : k === 'cancelled'
              ? 'cancelled'
              : 'missed'
      return `${n} ${label}`
    })
  return parts.join(' · ')
}

export const pickMainFieldsFromAppointment = (appointment = {}) => {
  const nested = appointment.main_booking || appointment.mainBooking || null
  const mainId = appointment.main_id || appointment.mainId || nested?.id || null
  const mainReferenceId =
    appointment.main_reference_id ||
    appointment.mainReferenceId ||
    nested?.reference_id ||
    null
  const mainBookingType =
    appointment.main_booking_type ||
    appointment.mainBookingType ||
    nested?.booking_type ||
    null
  const resolvedType =
    mainBookingType ||
    getMainBookingType({
      ...appointment,
      main_reference_id: mainReferenceId,
      main_booking: nested,
    })
  const mainBooking = nested
    ? {
        id: nested.id || mainId,
        reference_id: nested.reference_id || mainReferenceId,
        booking_type: nested.booking_type || resolvedType,
        manage_mode: nested.manage_mode || nested.manageMode || null,
        group_booking_id: nested.group_booking_id || nested.groupBookingId || null,
        offer_id: nested.offer_id || nested.offerId || null,
        label:
          nested.label ||
          getMainBookingLabel(nested.booking_type || resolvedType),
      }
    : mainId || mainReferenceId
      ? {
          id: mainId,
          reference_id: mainReferenceId,
          booking_type: resolvedType,
          manage_mode: appointment.package_manage_mode || null,
          group_booking_id: appointment.group_booking_id || null,
          offer_id: appointment.offer_id || null,
          label: getMainBookingLabel(resolvedType || appointment),
        }
      : null

  return {
    main_id: mainId,
    main_reference_id: mainReferenceId,
    main_booking_type: resolvedType,
    main_booking: mainBooking,
  }
}

/** Group key for collapsing list rows (prefer parent main_id). */
export const getMainGroupKey = (apt) => {
  const mainId = getMainId(apt)
  if (mainId) return `main:${mainId}`
  const mainRef = getMainReferenceId(apt)
  if (mainRef) return `mainref:${mainRef}`
  const gid = apt?.group_booking_id || apt?.groupBookingId
  if (gid) return `group:${gid}`
  return null
}

export const formatPartOfParentLine = (apt) => {
  const mainRef = getMainReferenceId(apt)
  if (!mainRef) return null
  const label = getMainBookingLabel(apt)
  return label ? `Part of ${mainRef} (${label})` : `Part of ${mainRef}`
}
