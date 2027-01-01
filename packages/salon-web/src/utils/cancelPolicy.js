import { api } from '../services/apiClient'
import { isDemoMode } from './demoMode'

/**
 * Cancel/reschedule decisions come from the backend preview APIs only.
 * feeInfoFromPreview maps server fields for UI display — fee math is not computed on the client.
 */

const demoAllowPreview = () => ({
  canCancel: true,
  canReschedule: true,
  cutoffBlocked: false,
  offerBlocks: false,
  fee: {
    feeAmount: 0,
    refundAmount: 0,
    inWindow: false,
    feePercentage: 0,
  },
  hoursUntil: 72,
  totalAmount: 0,
  _demo: true,
})

export async function fetchCancelPreview(appointmentId) {
  if (!appointmentId) return null
  if (isDemoMode()) return demoAllowPreview()
  try {
    return await api.cancelPreview(appointmentId)
  } catch {
    return null
  }
}

export async function fetchCancelGroupPreview(groupId) {
  if (!groupId) return null
  if (isDemoMode()) return demoAllowPreview()
  try {
    return await api.cancelGroupPreview(groupId)
  } catch {
    return null
  }
}

export async function fetchReschedulePreview(appointmentId) {
  if (!appointmentId) return null
  if (isDemoMode()) return demoAllowPreview()
  try {
    return await api.reschedulePreview(appointmentId)
  } catch {
    return null
  }
}

export async function fetchMissedPreview(appointmentId) {
  if (!appointmentId) return null
  if (isDemoMode()) return demoAllowPreview()
  try {
    return await api.missedPreview(appointmentId)
  } catch {
    return null
  }
}

/** Map cancel/reschedule/group preview API fields for display only (server remains authoritative). */
export function feeInfoFromPreview(preview) {
  const fee = preview?.fee || {}
  const visitShareAmount = Number(
    preview?.visitShareAmount ??
      preview?.visit_share_amount ??
      fee?.visitShareAmount ??
      0,
  )
  return {
    appliesFee: Number(fee.feeAmount) > 0,
    feeAmountUSD: Number(fee.feeAmount) || 0,
    refundAmountUSD: Number(fee.refundAmount) || 0,
    inWindow: Boolean(fee.inWindow),
    cutoffBlocked: Boolean(preview?.cutoffBlocked),
    canCancel: preview?.canCancel !== false && !preview?.cutoffBlocked && !preview?.offerBlocks,
    canReschedule: preview?.canReschedule !== false,
    feeAlreadyPaid: false,
    feeAlreadyPaidMessage: null,
    hoursUntil: preview?.hoursUntil,
    totalAmount: preview?.totalAmount,
    visitShareAmount: Number.isFinite(visitShareAmount) ? visitShareAmount : 0,
    usedVisitShare: Boolean(preview?.usedVisitShare ?? preview?.used_visit_share),
    collectionMode:
      preview?.collectionMode ||
      preview?.collection_mode ||
      fee?.collectionMode ||
      null,
  }
}
