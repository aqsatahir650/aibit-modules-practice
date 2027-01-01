/**
 * Visit-share amounts + unified package status for offer / multi-day bookings.
 * Prefer server fields; never treat sibling total_amount === 0 as the visit price.
 */

const asArray = (value) => (Array.isArray(value) ? value : [])

const pickNumber = (...candidates) => {
  for (const value of candidates) {
    const n = Number(value)
    if (Number.isFinite(n) && n > 0.009) return Math.round(n * 100) / 100
  }
  return null
}

const normalizeVisitStatus = (status) => {
  let s = String(status || '').toLowerCase()
  if (s === 'canceled') s = 'cancelled'
  if (s === 'upcoming' || s === 'pending') s = 'confirmed'
  if (s === 'no_show') s = 'missed'
  return s || 'confirmed'
}

/** Server visit-share / fee-base fields when backend provides them. */
export const pickServerVisitShareUsd = (apt) => {
  if (!apt) return null
  const meta = apt.display_meta || apt.displayMeta || apt.originalData?.display_meta || null
  return pickNumber(
    apt.visit_share_usd,
    apt.visitShareUsd,
    meta?.visitShareUsd,
    meta?.visit_share_usd,
    apt.fee_base_usd,
    apt.feeBaseUsd,
    apt.originalData?.visit_share_usd,
    apt.originalData?.fee_base_usd,
  )
}

const getServiceLinePriceUSD = (service) =>
  pickNumber(
    service?.price,
    service?.service_price,
    service?.price_from,
    service?.price_final,
    service?.total,
    service?.total_price,
    service?.total_amount,
    service?.amount,
    service?.line_total,
    service?.line_total_amount,
  ) || 0

const readProfessionalData = (apt) => {
  let raw =
    apt?.professional_data ||
    apt?.professionalData ||
    apt?.originalData?.professional_data ||
    apt?.originalData?.professional ||
    null
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      raw = null
    }
  }
  return raw && typeof raw === 'object' ? raw : null
}

const resolveOfferDiscountPercent = (apt) => {
  const pricing =
    apt?.pricing ||
    readProfessionalData(apt)?.pricing ||
    apt?.originalData?.pricing ||
    null
  const candidates = [
    pricing?.discountPercent,
    pricing?.discount_percent,
    apt?.discount_percent,
    apt?.discountPercent,
    apt?.offer?.discount_percent,
  ]
  for (const value of candidates) {
    const n = Number(value)
    if (Number.isFinite(n) && n > 0 && n <= 100) return n
  }
  return 0
}

const resolveTaxPercent = (apt, servicesSubtotal) => {
  const taxInfo = readProfessionalData(apt)?.tax_info
  if (taxInfo?.taxEnabled && Number(taxInfo.taxPercentage) > 0) {
    return Number(taxInfo.taxPercentage)
  }
  const pricing =
    apt?.pricing ||
    readProfessionalData(apt)?.pricing ||
    apt?.originalData?.pricing ||
    null
  const candidates = [
    pricing?.taxPercent,
    pricing?.tax_percent,
    apt?.tax_percent,
    apt?.taxPercent,
  ]
  for (const value of candidates) {
    const n = Number(value)
    if (Number.isFinite(n) && n > 0 && n <= 40) return n
  }
  const storedTotal = Number(apt?.total_amount ?? apt?.totalAmount ?? 0) || 0
  if (servicesSubtotal > 0.009 && storedTotal > servicesSubtotal + 0.009) {
    const inferred = ((storedTotal - servicesSubtotal) / servicesSubtotal) * 100
    if (inferred > 0 && inferred <= 40) return inferred
  }
  return 0
}

/**
 * Per-visit amount: server visit share → services × (1 − offer%) + tax → stored total.
 * Never uses sibling ledger $0 as the visit price.
 */
export const getAppointmentVisitAmountBreakdown = (apt) => {
  const empty = {
    subtotalUSD: 0,
    discountUSD: 0,
    taxAmountUSD: 0,
    taxPercentage: 0,
    totalUSD: 0,
    taxEnabled: false,
    source: 'none',
  }
  if (!apt) return empty

  const serverShare = pickServerVisitShareUsd(apt)
  if (serverShare != null) {
    return {
      ...empty,
      totalUSD: serverShare,
      subtotalUSD: serverShare,
      source: 'server_visit_share',
    }
  }

  const servicesSum = asArray(apt.services || apt.originalData?.services).reduce(
    (sum, service) => sum + getServiceLinePriceUSD(service),
    0,
  )
  const discountPercent = resolveOfferDiscountPercent(apt)
  const discountUSD =
    servicesSum > 0.009 && discountPercent > 0
      ? Math.round(servicesSum * (discountPercent / 100) * 100) / 100
      : 0
  const afterDiscount = Math.max(0, Math.round((servicesSum - discountUSD) * 100) / 100)
  const taxPercentage = resolveTaxPercent(apt, afterDiscount || servicesSum)
  const taxAmountUSD =
    afterDiscount > 0.009 && taxPercentage > 0
      ? Math.round(afterDiscount * (taxPercentage / 100) * 100) / 100
      : 0
  const computedTotal = Math.round((afterDiscount + taxAmountUSD) * 100) / 100

  const totalAmount = Number(apt.total_amount ?? apt.totalAmount ?? apt.originalData?.total_amount ?? 0) || 0
  const isGroup = Boolean(
    apt.group_booking_id ||
      apt.groupBookingId ||
      apt.originalData?.group_booking_id ||
      apt.offer_id ||
      apt.offerId,
  )

  if ((isGroup || totalAmount <= 0.009) && computedTotal > 0.009) {
    return {
      subtotalUSD: Math.round(servicesSum * 100) / 100,
      discountUSD,
      taxAmountUSD,
      taxPercentage,
      totalUSD: computedTotal,
      taxEnabled: taxAmountUSD > 0.009,
      source: 'visit_share_formula',
    }
  }

  if (totalAmount > 0.009) {
    return {
      subtotalUSD: servicesSum > 0.009 ? Math.round(servicesSum * 100) / 100 : totalAmount,
      discountUSD,
      taxAmountUSD,
      taxPercentage,
      totalUSD: totalAmount,
      taxEnabled: taxAmountUSD > 0.009,
      source: 'stored_total',
    }
  }

  if (computedTotal > 0.009) {
    return {
      subtotalUSD: Math.round(servicesSum * 100) / 100,
      discountUSD,
      taxAmountUSD,
      taxPercentage,
      totalUSD: computedTotal,
      taxEnabled: taxAmountUSD > 0.009,
      source: 'visit_share_formula',
    }
  }

  return empty
}

export const getAppointmentVisitAmountUSD = (apt) =>
  getAppointmentVisitAmountBreakdown(apt).totalUSD

/** Sum of per-visit shares (never collapse to Day-1 package dump alone). */
export const sumVisitShareAmountsUsd = (visits = []) => {
  const list = Array.isArray(visits) ? visits : []
  if (!list.length) return 0
  const sum = list.reduce((acc, visit) => acc + getAppointmentVisitAmountUSD(visit), 0)
  return Math.round(sum * 100) / 100
}

/**
 * Unified package parent status.
 * partially_completed = ≥1 completed AND ≥1 cancelled/missed AND no open visits.
 */
export const getUnifiedPackageStatus = (appointments = []) => {
  const list = Array.isArray(appointments) ? appointments.filter(Boolean) : []
  if (!list.length) return 'confirmed'
  const statuses = list.map((a) => normalizeVisitStatus(a.status))
  if (statuses.every((s) => s === statuses[0])) return statuses[0]

  const hasOpen = statuses.some((s) => s === 'confirmed')
  const hasCompleted = statuses.some((s) => s === 'completed')
  const hasCancelledOrMissed = statuses.some((s) => s === 'cancelled' || s === 'missed')

  if (hasCompleted && hasCancelledOrMissed && !hasOpen) {
    return 'partially_completed'
  }
  if (hasOpen) return 'confirmed'
  if (hasCompleted) return 'completed'
  if (hasCancelledOrMissed) {
    return statuses.includes('cancelled') ? 'cancelled' : 'missed'
  }
  return statuses[0]
}

export const getUnifiedPackageStatusLabel = (status) => {
  const s = String(status || '').toLowerCase()
  if (s === 'partially_completed') return 'Partially Completed'
  if (s === 'no_show' || s === 'missed') return 'Missed'
  if (s === 'cancelled' || s === 'canceled') return 'Cancelled'
  if (s === 'completed') return 'Completed'
  if (s === 'confirmed' || s === 'pending' || s === 'upcoming') return 'Confirmed'
  return (status || '').replace(/_/g, ' ')
}

/** Settlement copy from preview collectionMode (fallback: payment method). */
export const resolveCollectionMode = (previewOrFeeInfo, { isCardPaid } = {}) => {
  const mode = String(
    previewOrFeeInfo?.collectionMode ||
      previewOrFeeInfo?.collection_mode ||
      '',
  ).toLowerCase()
  if (mode === 'card_retention' || mode === 'outstanding') return mode
  return isCardPaid ? 'card_retention' : 'outstanding'
}
