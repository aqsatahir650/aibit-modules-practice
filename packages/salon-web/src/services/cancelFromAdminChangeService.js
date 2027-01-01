/**
 * Customer cancels after an admin reschedule / reassignment notification.
 * Salon caused the change → full refund (no cancellation fee).
 */

import { api } from './apiClient'

export async function cancelAppointmentAfterAdminChange(appointmentId) {
  if (!appointmentId) {
    return { success: false, error: 'Missing appointment id' }
  }

  try {
    const result = await api.cancelAppointment(appointmentId, {
      reason: 'admin_change_declined',
      applyPolicy: true,
    })

    if (result?.status === 'cancelled' || result?.id) {
      // Only treat as refunded when Stripe actually refunded (card). Cash → refunded false.
      const refunded = Boolean(result?.refunded ?? result?.refund)
      const refundAmountUSD = refunded
        ? Number(result?.fee?.refundAmount || result?.refund?.refundAmountUSD || 0)
        : 0
      return {
        success: true,
        data: result,
        alreadyCancelled: false,
        refunded,
        refundAmountUSD,
        paymentMethod: result?.payment_method || null,
        refundError: null,
      }
    }

    return { success: true, data: result, refunded: false, refundAmountUSD: 0, refundError: null }
  } catch (error) {
    const message = error?.message || 'Failed to cancel appointment'
    if (/already cancelled/i.test(message)) {
      return { success: true, alreadyCancelled: true }
    }
    if (/not authenticated|unauthorized|401|sign in/i.test(message)) {
      return { success: false, error: 'Please sign in' }
    }
    return { success: false, error: message }
  }
}
