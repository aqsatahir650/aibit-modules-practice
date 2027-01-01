import { api } from './apiClient'

/**
 * No-op — payment ledger is recorded server-side on charge/cancel/refund.
 * Kept so existing imports do not break.
 */
export const recordAppointmentPayment = async (_args = {}) => {
  return { success: true, skipped: true }
}

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

function parentIdFromAppointment(appointment) {
  if (!appointment) return null
  const fromCol = appointment.rescheduled_from_id
  if (fromCol && UUID_RE.test(String(fromCol))) return String(fromCol).trim()
  const notes = String(appointment.notes || appointment.originalData?.notes || '')
  const fromMatch = notes.match(/\[RESCHEDULED_FROM:([0-9a-f-]{36})\]/i)
  if (fromMatch?.[1]) return fromMatch[1]
  return null
}

/**
 * Collect every appointment id in the reschedule lineage (self → parents).
 * Sync helper for ids already known on the booking object (1 hop from notes).
 */
export const collectAppointmentIdsForFeeLookup = (appointment) => {
  const ids = new Set()
  const id = appointment?.id || appointment?.originalData?.id
  if (id) ids.add(id)
  const parent = parentIdFromAppointment(appointment)
  if (parent) ids.add(parent)
  const notes = appointment?.notes || appointment?.originalData?.notes || ''
  const groupMatch = notes.match(/\[RESCHEDULED_FROM_GROUP:([0-9a-f-]{36})\]/i)
  if (groupMatch?.[1]) ids.add(groupMatch[1])
  const groupId = appointment?.group_booking_id || appointment?.originalData?.group_booking_id
  if (groupId) ids.add(groupId)
  return [...ids]
}

/**
 * Walk RESCHEDULED_FROM / rescheduled_from_id back to the original booking
 * so all reschedule fees along the chain are included.
 */
export const collectRescheduleChainAppointmentIds = async (appointment) => {
  const ids = []
  const seen = new Set()
  let current = appointment
  let guard = 0

  while (current && guard < 12) {
    guard += 1
    const id = current?.id || current?.originalData?.id
    if (id && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
    const parentId = parentIdFromAppointment(current)
    if (!parentId || seen.has(parentId)) break
    try {
      current = await api.appointment(parentId)
    } catch {
      if (!seen.has(parentId)) {
        seen.add(parentId)
        ids.push(parentId)
      }
      break
    }
  }

  return ids
}

function paymentRows(appointment) {
  return Array.isArray(appointment?.payments) ? appointment.payments : []
}

async function loadPayments(appointmentId) {
  const appointment = await api.appointment(appointmentId)
  const bookingRef = appointment?.reference_id || appointment?.referenceId || null
  return paymentRows(appointment).map((row) => ({
    ...row,
    appointment_id: row?.appointment_id || appointmentId,
    booking_reference_id: bookingRef,
  }))
}

export const getBookingChargeAmountUsd = async (appointmentId, paymentIntentId = null) => {
  if (!appointmentId) return 0
  try {
    const appointment = await api.appointment(appointmentId)
    const rows = paymentRows(appointment)
    const match = rows.find((row) => {
      if (row?.payment_type !== 'booking_charge' || row?.direction !== 'charge') return false
      if (paymentIntentId && row.payment_intent_id && row.payment_intent_id !== paymentIntentId) return false
      return Boolean(row.amount_usd)
    })
    return match ? parseFloat(match.amount_usd) || 0 : 0
  } catch {
    return 0
  }
}

/**
 * Server-authoritative check for reschedule-fee paid status.
 * Fee is charged on every reschedule, so this always returns unpaid.
 */
export const getRescheduleFeePaidStatus = async (_appointmentIdOrAppointment) => {
  return { feeAlreadyPaid: false, message: null }
}

/**
 * @deprecated Fee is charged on every reschedule — always false.
 */
export const hasRecentRescheduleFee = async (_appointmentIdOrAppointment) => {
  return false
}

function isCharge(row) {
  return row?.direction === 'charge'
}

function isRefund(row) {
  return row?.direction === 'refund'
}

function sortFeeRows(rows) {
  return [...rows].sort((a, b) => {
    const ta = new Date(a.created_at || 0).getTime()
    const tb = new Date(b.created_at || 0).getTime()
    return ta - tb
  })
}

/** Display label: "Reschedule fee 1", "Reschedule fee 2", … */
export const formatRescheduleFeeLabel = (index, total) => {
  if (total <= 1) return 'Reschedule fee'
  return `Reschedule fee ${index + 1}`
}

export const fetchAppointmentPolicyFeeCharges = async (appointmentId) => {
  if (!appointmentId) {
    return { success: true, rows: [] }
  }
  try {
    const rows = (await loadPayments(appointmentId)).filter(
      (row) => isCharge(row) && ['reschedule_fee', 'cancellation_fee'].includes(row.payment_type)
    )
    return { success: true, rows: sortFeeRows(rows) }
  } catch (e) {
    return { success: false, error: e?.message || 'Failed to load fees', rows: [] }
  }
}

export const fetchAllPolicyFeeChargesForAppointment = async (appointment) => {
  try {
    const chainIds = await collectRescheduleChainAppointmentIds(appointment)
    const extra = collectAppointmentIdsForFeeLookup(appointment)
    const ids = [...new Set([...chainIds, ...extra])].filter(Boolean)
    if (ids.length === 0) {
      return { success: true, rows: [] }
    }

    const batches = await Promise.all(ids.map((id) => loadPayments(id).catch(() => [])))
    const seen = new Set()
    const rows = []
    for (const row of batches.flat()) {
      if (!isCharge(row) || !['reschedule_fee', 'cancellation_fee'].includes(row.payment_type)) continue
      if (row?.id && seen.has(row.id)) continue
      if (row?.id) seen.add(row.id)
      rows.push(row)
    }
    return { success: true, rows: sortFeeRows(rows) }
  } catch (e) {
    return { success: false, error: e?.message || 'Failed to load fees', rows: [] }
  }
}

export const parseRefundAmountFromNotes = (notes) => {
  if (!notes || typeof notes !== 'string') return 0
  const re = /\[REFUND_PROCESSED:[^:]+:([\d.]+)USD/gi
  let total = 0
  let match
  while ((match = re.exec(notes)) !== null) {
    total += parseFloat(match[1]) || 0
  }
  return total
}

/** Sum recorded refund rows for this appointment (and parent if rescheduled). */
export const fetchAppointmentRefundTotal = async (appointment) => {
  const chainIds = await collectRescheduleChainAppointmentIds(appointment).catch(() => [])
  const ids = [...new Set([...chainIds, ...collectAppointmentIdsForFeeLookup(appointment)])].filter(Boolean)
  const notes = appointment?.notes || appointment?.originalData?.notes || ''
  const fromNotes = parseRefundAmountFromNotes(notes)

  if (ids.length === 0) {
    return { success: true, amountUsd: fromNotes }
  }

  try {
    const batches = await Promise.all(ids.map((id) => loadPayments(id).catch(() => [])))
    const seen = new Set()
    let fromDb = 0
    for (const row of batches.flat()) {
      if (!isRefund(row)) continue
      if (row?.id && seen.has(row.id)) continue
      if (row?.id) seen.add(row.id)
      fromDb += Number(row.amount_usd) || 0
    }

    return { success: true, amountUsd: fromDb > 0 ? fromDb : fromNotes }
  } catch (e) {
    return { success: false, error: e?.message || 'Failed to load refund', amountUsd: fromNotes }
  }
}
