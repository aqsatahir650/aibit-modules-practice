/**
 * Cancel / refund policy copy from salon cancellation settings.
 */
export function formatCancelRefundPolicyNote(policy) {
  if (!policy) {
    return 'Cancel policy: card payments are refunded to your original payment method when a cancellation qualifies under salon policy.'
  }

  const enabled = !!policy.feePolicyEnabled
  const hours = Number(policy.feeWindowHours)
  const pct = Number(policy.feePercentage)

  if (enabled && hours > 0 && pct > 0) {
    return `Cancel policy: cancel within ${hours} hour${hours === 1 ? '' : 's'} of your visit and a ${pct}% fee applies; the rest is refunded to your original payment method. Outside that window, you get a full refund.`
  }

  return 'Cancel policy: card payments are refunded in full to your original payment method when you cancel under salon policy.'
}

/**
 * Reschedule fee policy copy from salon reschedule settings.
 */
export function formatReschedulePolicyNote(policy) {
  if (!policy) {
    return 'Reschedule policy: a salon reschedule fee may apply when you change dates; it is charged separately and not included in the package total.'
  }

  const enabled = !!policy.feePolicyEnabled
  const hours = Number(policy.feeWindowHours)
  const pct = Number(policy.feePercentage)

  if (enabled && hours > 0 && pct > 0) {
    return `Reschedule policy: change within ${hours} hour${hours === 1 ? '' : 's'} of your visit and a ${pct}% reschedule fee applies (charged separately, not included in package total). Outside that window, you can reschedule at no extra charge.`
  }

  return 'Reschedule policy: you can change dates under salon rules; any reschedule fee is charged separately and not included in the package total.'
}

/** @deprecated use formatCancelRefundPolicyNote */
export function formatRefundPolicyNote(policy) {
  return formatCancelRefundPolicyNote(policy)
}

/** Extra line for cancel confirms when a late fee applies. */
export function formatCancelRefundRemainderNote() {
  return 'The remaining amount will be refunded to your original payment method.'
}
