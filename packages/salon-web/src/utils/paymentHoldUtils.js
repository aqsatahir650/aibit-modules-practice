/**
 * Card-payment slot holds: reserve DB segments before Stripe charge so a
 * concurrent booker cannot pay for an already-taken professional slot.
 */
import {
  createAppointment,
  createMultiDayAppointments,
  cancelAppointment,
  cancelAppointmentsByGroupBookingId,
} from '../services/appointmentService'
import { api } from '../services/apiClient'

export const PAYMENT_HOLD_TAG = '[PAYMENT_HOLD]'

function appointmentRows(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

export const stripPaymentHoldTag = (notes) =>
  String(notes || '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && line !== PAYMENT_HOLD_TAG)
    .join('\n')

export const releasePaymentHold = async (hold) => {
  if (!hold) return
  try {
    if (hold.groupBookingId) {
      try {
        await api.cancelGroup(hold.groupBookingId, {
          reason: 'payment_abandoned',
          applyPolicy: false,
        })
      } catch (groupErr) {
        console.warn('api.cancelGroup failed, falling back to cancelAppointmentsByGroupBookingId / holdIds', groupErr?.message || groupErr)
        await cancelAppointmentsByGroupBookingId(hold.groupBookingId, {
          reason: 'payment_abandoned',
          applyPolicy: false,
        })
      }
    }
    const ids = Array.isArray(hold.holdIds) ? hold.holdIds.filter(Boolean) : []
    for (const id of ids) {
      try {
        await api.cancelAppointment(id, { reason: 'payment_abandoned', applyPolicy: false })
      } catch (err) {
        const msg = String(err?.message || err || '').toLowerCase()
        if (!msg.includes('already cancelled') && !msg.includes('not found')) {
          console.warn('Failed to cancel payment hold', id, err?.message || err)
        }
      }
    }
  } catch (err) {
    const msg = String(err?.message || err || '').toLowerCase()
    if (!msg.includes('already cancelled')) {
      console.warn('Failed to release payment hold:', err?.message || err)
    }
  }
}

export const releaseStalePaymentHoldsForUser = async (userId) => {
  if (!userId) return
  try {
    const { isDemoMode } = await import('./demoMode')
    if (isDemoMode()) return
  } catch {
    /* continue */
  }
  try {
    const payload = await api.appointments({
      status: 'pending',
      pageSize: 500,
      userId,
      includePaymentHolds: '1',
    })
    const rows = appointmentRows(payload).filter((row) => {
      const notes = String(row.notes || '')
      const payMethod = String(row.payment_method || row.paymentMethod || '').toLowerCase()
      const unpaid =
        String(row.payment_status || row.paymentStatus || '').toLowerCase() === 'unpaid'
      const noIntent = !(row.payment_intent_id || row.paymentIntentId)
      return (
        notes.includes(PAYMENT_HOLD_TAG) ||
        Number(row.is_payment_hold) === 1 ||
        row.is_payment_hold === true ||
        (payMethod === 'card' && unpaid && noIntent)
      )
    })
    if (!rows.length) return

    const seenGroups = new Set()
    for (const row of rows) {
      if (row.group_booking_id) {
        if (seenGroups.has(row.group_booking_id)) continue
        seenGroups.add(row.group_booking_id)
        try {
          await api.cancelGroup(row.group_booking_id, {
            reason: 'payment_abandoned',
            applyPolicy: false,
          })
        } catch {
          await cancelAppointmentsByGroupBookingId(row.group_booking_id, {
            reason: 'payment_abandoned',
            applyPolicy: false,
          })
        }
      }
      if (row.id) {
        try {
          await api.cancelAppointment(row.id, { reason: 'payment_abandoned', applyPolicy: false })
        } catch (_) {
          // ignore
        }
      }
    }
  } catch (err) {
    console.warn('Failed clearing stale payment holds:', err?.message || err)
  }
}

export const createPaymentHoldFromPending = async (pending) => {
  if (!pending) {
    return { success: false, error: 'Missing booking data for payment hold' }
  }

  await releaseStalePaymentHoldsForUser(pending.userId)

  const holdNotes = `${pending.notes || ''}\n${PAYMENT_HOLD_TAG}`.trim()
  const holdPayload = {
    ...pending,
    status: 'pending',
    paymentStatus: 'unpaid',
    paymentMethod: 'card',
    notes: holdNotes,
    isPaymentHold: true,
  }

  const result = holdPayload.isMultiDay
    ? await createMultiDayAppointments(holdPayload)
    : await createAppointment(holdPayload)

  if (!result?.success) {
    return {
      success: false,
      error: result?.error || 'This time slot is no longer available.',
    }
  }

  const holdIds = holdPayload.isMultiDay
    ? (result.allData || []).map((row) => row.id).filter(Boolean)
    : [result.data?.id].filter(Boolean)

  if (!holdIds.length) {
    return { success: false, error: 'Failed to reserve time slot. Please try again.' }
  }

  return {
    success: true,
    hold: {
      holdIds,
      primaryId: result.data?.id || holdIds[0],
      groupBookingId: result.groupBookingId || null,
    },
  }
}

export const confirmPaymentHold = async (hold, paymentIntentId, _notes = null) => {
  if (!hold?.holdIds?.length && !hold?.primaryId) {
    return { success: false, error: 'Missing reserved booking to confirm after payment.' }
  }

  try {
    const { isDemoMode } = await import('./demoMode')
    if (isDemoMode()) {
      const { demoUpdateAppointment } = await import('./demoStore')
      const ids = [
        ...new Set(
          [...(hold.holdIds || []), hold.primaryId].filter(Boolean).map(String),
        ),
      ]
      const confirmedRows = []
      for (const id of ids) {
        const res = demoUpdateAppointment(id, {
          status: 'confirmed',
          payment_status: 'paid',
          payment_method: 'card',
          ...(paymentIntentId ? { payment_intent_id: paymentIntentId } : {}),
        })
        if (res?.success && res.data) confirmedRows.push(res.data)
        else confirmedRows.push({ id })
      }
      return {
        success: true,
        data: confirmedRows[0] || { id: hold.primaryId || hold.holdIds?.[0] },
        allData: confirmedRows,
        groupBookingId: hold.groupBookingId || null,
        _demo: true,
      }
    }
  } catch {
    /* fall through to live API */
  }

  // Multi-day package: confirming Day 1 (primaryId) confirms all sibling days on backend
  const primaryId = hold.primaryId || hold.holdIds?.[0]
  if (hold.groupBookingId && primaryId) {
    try {
      const data = await api.confirmPayment(primaryId, paymentIntentId)
      return {
        success: true,
        data: data || { id: primaryId },
        allData: [data || { id: primaryId }],
        groupBookingId: hold.groupBookingId,
      }
    } catch (error) {
      return { success: false, error: error?.message || 'Failed to confirm reserved package booking' }
    }
  }

  const confirmedRows = []

  for (const id of hold.holdIds) {
    try {
      const data = await api.confirmPayment(id, paymentIntentId)
      confirmedRows.push(data || { id })
    } catch (error) {
      return { success: false, error: error?.message || 'Failed to confirm reserved booking' }
    }
  }

  return {
    success: true,
    data: confirmedRows[0] || { id: hold.primaryId || hold.holdIds[0] },
    allData: confirmedRows,
    groupBookingId: hold.groupBookingId || null,
  }
}
