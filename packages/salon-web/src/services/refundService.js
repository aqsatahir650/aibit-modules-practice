import { api } from './apiClient'
import { isDemoMode } from '../utils/demoMode'

/**
 * Cancel via API (server applies refund/fee policy). Requires appointmentId.
 * Clients must not invent refund amounts or call Stripe directly.
 *
 * @param {string} appointmentId
 * @param {string} [reason='requested_by_customer']
 */
export const processRefund = async (appointmentId, reason = 'requested_by_customer') => {
  try {
    if (!appointmentId) return { success: false, error: 'Appointment id required' }
    if (isDemoMode()) {
      const { demoCancelAppointment } = await import('../utils/demoStore')
      await demoCancelAppointment(appointmentId, {
        reason: reason || 'requested_by_customer',
        notes: '[DEMO — refund simulated]',
      })
      return {
        success: true,
        refundId: `demo-refund-${Date.now()}`,
        refundAmountUSD: 0,
        fee: null,
        status: 'cancelled',
        _demo: true,
      }
    }
    const result = await api.cancelAppointment(appointmentId, { reason, applyPolicy: true })
    const fee = result?.fee || null
    const refund = result?.refund || null
    return {
      success: true,
      data: result,
      refundId: refund?.refundId || refund?.id || null,
      refundAmountUSD: Number(fee?.refundAmount ?? refund?.refundAmountUSD ?? 0),
      feeAmountUSD: Number(fee?.feeAmount ?? 0),
      feePercentage: Number(fee?.feePercentage ?? 0),
      fee,
      refund,
      status: result?.status || 'cancelled',
    }
  } catch (error) {
    console.error('❌ Error processing refund:', error)
    return {
      success: false,
      error: error.message || 'Failed to process refund',
    }
  }
}
