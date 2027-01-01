/**
 * Map server cancel-preview / cancel fee payload into admin UI RefundCalculation.
 * Authoritative amounts come from the API — do not invent fee math here.
 */

export type RefundCalculation = {
  originalAmount: number;
  refundAmount: number;
  chargeAmount: number;
  chargePercentage: number;
  policy: 'free' | 'within24hours' | 'lastminute' | 'noshow';
  hoursUntilAppointment: number;
  message: string;
  cutoffBlocked?: boolean;
};

type CancelPreviewLike = {
  hoursUntil?: number;
  fee?: { feeAmount?: number; refundAmount?: number; feePercentage?: number } | null;
  policy?: {
    fee_percentage?: number;
    fee_window_hours?: number;
    fee_policy_enabled?: boolean | number | null;
  } | null;
  totalAmount?: number;
  cutoffBlocked?: boolean;
};

export function mapCancelPreviewToRefundCalculation(
  preview: CancelPreviewLike | null | undefined,
  fallbackAmount = 0,
  isNoShow = false
): RefundCalculation {
  const originalAmount = Number(preview?.totalAmount ?? fallbackAmount) || 0;
  const feeAmount = Number(preview?.fee?.feeAmount) || 0;
  const refundAmount =
    preview?.fee?.refundAmount != null
      ? Number(preview.fee.refundAmount)
      : Math.max(0, originalAmount - feeAmount);
  const feePct =
    Number(preview?.fee?.feePercentage) ||
    Number(preview?.policy?.fee_percentage) ||
    0;
  const hours = Number(preview?.hoursUntil) || 0;
  const windowHours = Number(preview?.policy?.fee_window_hours) || 0;

  let policyType: RefundCalculation['policy'] = 'free';
  if (isNoShow) policyType = 'noshow';
  else if (feeAmount > 0) policyType = hours > 0 ? 'within24hours' : 'lastminute';

  let message =
    feeAmount > 0
      ? `Server policy: ${feePct}% fee within ${windowHours}h window`
      : `Server policy: free cancellation (${hours.toFixed(1)}h before)`;
  if (preview?.cutoffBlocked) {
    message = `${message} (cutoff may block customer cancel)`;
  }

  return {
    originalAmount,
    refundAmount: Math.max(0, refundAmount),
    chargeAmount: Math.max(0, feeAmount),
    chargePercentage: feePct,
    policy: policyType,
    hoursUntilAppointment: Math.max(0, hours),
    message,
    cutoffBlocked: Boolean(preview?.cutoffBlocked),
  };
}

export function fullRefundCalculation(originalAmount: number, message = 'Policy overridden — full refund'): RefundCalculation {
  return {
    originalAmount,
    refundAmount: originalAmount,
    chargeAmount: 0,
    chargePercentage: 0,
    policy: 'free',
    hoursUntilAppointment: 0,
    message,
  };
}

/**
 * @deprecated Prefer api.cancelPreview + mapCancelPreviewToRefundCalculation.
 * Kept only as a last-resort display stub when preview is unavailable.
 */
export function calculateRefund(
  _appointmentDate: string,
  _appointmentTime: string,
  originalAmount: number,
  _cancellationTime: Date = new Date(),
  _policy?: unknown,
  isNoShow = false
): RefundCalculation {
  return {
    originalAmount,
    refundAmount: originalAmount,
    chargeAmount: 0,
    chargePercentage: 0,
    policy: isNoShow ? 'noshow' : 'free',
    hoursUntilAppointment: 0,
    message: 'Waiting for server cancel-preview…',
  };
}

export function formatRefundDisplay(
  calculation: RefundCalculation,
  currency: string = 'USD'
): {
  originalAmountFormatted: string;
  refundAmountFormatted: string;
  chargeAmountFormatted: string;
  policyBadge: string;
  policyColor: string;
} {
  const formatCurrency = (amount: number) => `${currency} ${amount.toFixed(2)}`;

  let policyBadge: string;
  let policyColor: string;

  switch (calculation.policy) {
    case 'free':
      policyBadge = 'Free Cancellation';
      policyColor = 'bg-green-100 text-green-800';
      break;
    case 'within24hours':
      policyBadge = 'Within 24 Hours';
      policyColor = 'bg-yellow-100 text-yellow-800';
      break;
    case 'lastminute':
      policyBadge = 'Last Minute';
      policyColor = 'bg-orange-100 text-orange-800';
      break;
    case 'noshow':
      policyBadge = 'No-Show';
      policyColor = 'bg-red-100 text-red-800';
      break;
    default:
      policyBadge = 'Standard';
      policyColor = 'bg-slate-100 text-slate-800';
  }

  return {
    originalAmountFormatted: formatCurrency(calculation.originalAmount),
    refundAmountFormatted: formatCurrency(calculation.refundAmount),
    chargeAmountFormatted: formatCurrency(calculation.chargeAmount),
    policyBadge,
    policyColor,
  };
}

// Back-compat type export used by older imports
export type RefundPolicy = {
  freeCancellationHours: number;
  within24HoursCharge: number;
  lastMinuteCharge: number;
};
