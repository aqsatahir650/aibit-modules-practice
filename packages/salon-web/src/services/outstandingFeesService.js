import { api } from './apiClient'
import { isDemoMode } from '../utils/demoMode'

export const OUTSTANDING_FEES_BLOCK_CODE = 'OUTSTANDING_FEES_BLOCK'
export const OUTSTANDING_SOFT_LIMIT_DEFAULT = 3
const CACHE_TTL_MS = 30_000

let cache = {
  at: 0,
  data: null,
}

export function emptyOutstandingSummary(userId = null) {
  return {
    userId,
    totalUsd: 0,
    openFeeCount: 0,
    openAppointmentCount: 0,
    softLimit: OUTSTANDING_SOFT_LIMIT_DEFAULT,
    blocksNewBooking: false,
    fees: [],
  }
}

export function normalizeOutstandingFee(raw) {
  const row = raw && typeof raw === 'object' ? raw : {}
  const paymentType = String(row.payment_type || row.paymentType || '').toLowerCase()
  const amountUsd = Number(row.amount_usd ?? row.amountUsd ?? row.amount ?? 0) || 0
  return {
    ...row,
    id: row.id || null,
    payment_type: paymentType,
    amount_usd: amountUsd,
    booking_reference_id:
      row.booking_reference_id ||
      row.bookingReferenceId ||
      row.reference_id ||
      row.referenceId ||
      null,
    appointment_id: row.appointment_id || row.appointmentId || null,
    created_at: row.created_at || row.createdAt || null,
  }
}

/** Human-readable lines for Pay dues UI (policy fees only — not service totals). */
export function buildOutstandingFeeDisplayLines(fees = []) {
  const rows = (Array.isArray(fees) ? fees : []).map(normalizeOutstandingFee)
  const rescheduleFees = rows.filter((r) => r.payment_type === 'reschedule_fee')
  return rows.map((row, index) => {
    let label = 'Policy fee'
    if (row.payment_type === 'cancellation_fee') label = 'Cancellation fee'
    else if (row.payment_type === 'reschedule_fee') {
      const rescheduleIndex = rescheduleFees.findIndex((r) => (r.id && r.id === row.id) || r === row)
      const total = rescheduleFees.length
      label =
        total <= 1 ? 'Reschedule fee' : `Reschedule fee ${Math.max(0, rescheduleIndex) + 1}`
    } else if (row.payment_type) {
      label = row.payment_type.replace(/_/g, ' ')
    }
    const bookingRef = row.booking_reference_id || null
    return {
      key: row.id || `fee-${index}`,
      id: row.id,
      label,
      amountUsd: Number(row.amount_usd) || 0,
      bookingReferenceId: bookingRef,
      appointmentId: row.appointment_id || null,
      paymentType: row.payment_type || null,
    }
  })
}

export function normalizeOutstandingSummary(raw, fallbackUserId = null) {
  const data = raw && typeof raw === 'object' ? raw : {}
  const totalUsd = Number(data.totalUsd ?? data.total_usd ?? 0) || 0
  const openFeeCount = Number(data.openFeeCount ?? data.open_fee_count ?? 0) || 0
  const openAppointmentCount =
    Number(data.openAppointmentCount ?? data.open_appointment_count ?? 0) || 0
  const softLimit =
    Number(data.softLimit ?? data.soft_limit ?? OUTSTANDING_SOFT_LIMIT_DEFAULT) ||
    OUTSTANDING_SOFT_LIMIT_DEFAULT
  const fees = (Array.isArray(data.fees) ? data.fees : []).map(normalizeOutstandingFee)
  const blocksNewBooking =
    typeof data.blocksNewBooking === 'boolean'
      ? data.blocksNewBooking
      : typeof data.blocks_new_booking === 'boolean'
        ? data.blocks_new_booking
        : totalUsd > 0.009 && openAppointmentCount >= softLimit

  return {
    userId: data.userId || data.user_id || fallbackUserId || null,
    totalUsd,
    openFeeCount,
    openAppointmentCount,
    softLimit,
    blocksNewBooking,
    fees,
  }
}

export function hasOutstandingBalance(summary) {
  return Number(summary?.totalUsd || 0) > 0.009
}

export function isOutstandingFeesBlockError(error) {
  if (!error) return false
  const detailsCode =
    error?.details?.code ||
    error?.details?.errorCode ||
    error?.error?.details?.code ||
    null
  if (detailsCode === OUTSTANDING_FEES_BLOCK_CODE) return true
  if (error?.code === OUTSTANDING_FEES_BLOCK_CODE) return true
  const message = String(error?.message || error || '')
  return /outstanding fees/i.test(message)
}

export function clearOutstandingFeesCache() {
  cache = { at: 0, data: null }
}

export async function fetchOutstandingFeesSummary({ force = false, userId = null } = {}) {
  if (isDemoMode()) {
    const data = emptyOutstandingSummary(userId)
    cache = { at: Date.now(), data }
    return { data, error: null, fromCache: false, _demo: true }
  }

  const now = Date.now()
  if (!force && cache.data && now - cache.at < CACHE_TTL_MS) {
    return { data: cache.data, error: null, fromCache: true }
  }

  try {
    const raw = await api.outstandingFees(userId ? { userId } : undefined)
    const data = normalizeOutstandingSummary(raw, userId)
    cache = { at: Date.now(), data }
    return { data, error: null, fromCache: false }
  } catch (error) {
    return {
      data: cache.data || emptyOutstandingSummary(userId),
      error,
      fromCache: Boolean(cache.data),
    }
  }
}

export async function createOutstandingFeesPaymentIntent({
  feeIds = null,
  currency = 'usd',
} = {}) {
  const body = {
    currency: String(currency || 'usd').toLowerCase(),
  }
  if (Array.isArray(feeIds) && feeIds.length > 0) {
    body.feeIds = feeIds
  }
  return api.createOutstandingFeesIntent(body)
}

export async function confirmOutstandingFeesPayment({
  paymentIntentId,
  feeIds = null,
} = {}) {
  if (!paymentIntentId) {
    throw new Error('Missing payment intent id')
  }
  const body = { paymentIntentId }
  if (Array.isArray(feeIds) && feeIds.length > 0) {
    body.feeIds = feeIds
  }
  const data = await api.confirmOutstandingFees(body)
  clearOutstandingFeesCache()
  try {
    window.dispatchEvent(new CustomEvent('outstandingFeesPaid', { detail: data }))
    window.dispatchEvent(new CustomEvent('outstandingFeesChanged'))
  } catch {
    /* ignore */
  }
  return data
}

export function notifyOutstandingFeesChanged() {
  clearOutstandingFeesCache()
  try {
    window.dispatchEvent(new CustomEvent('outstandingFeesChanged'))
  } catch {
    /* ignore */
  }
}
