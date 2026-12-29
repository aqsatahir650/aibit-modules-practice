export type FeePolicy = {
  fee_policy_enabled: boolean | number;
  fee_window_hours: number;
  fee_percentage: number;
  cutoff_policy_enabled?: boolean | number;
  cutoff_hours_before?: number;
};

/** Missed/no-show: percentage cut when enabled (no time window). */
export type MissedFeePolicy = {
  fee_policy_enabled: boolean | number;
  fee_percentage: number;
};

export function asBool(value: boolean | number | undefined): boolean {
  return value === true || value === 1;
}

export function computeFee(policy: FeePolicy | null | undefined, amount: number, hoursUntil: number) {
  if (!policy || !asBool(policy.fee_policy_enabled)) {
    return { feeAmount: 0, refundAmount: amount, inWindow: false };
  }
  const inWindow = hoursUntil < Number(policy.fee_window_hours ?? 0);
  if (!inWindow) {
    return { feeAmount: 0, refundAmount: amount, inWindow: false };
  }
  const feeAmount = Number(((amount * Number(policy.fee_percentage ?? 0)) / 100).toFixed(2));
  return { feeAmount, refundAmount: Number((amount - feeAmount).toFixed(2)), inWindow: true };
}

/**
 * Missed fee: when enabled, salon keeps fee%; card gets the remainder refunded.
 * Disabled or 0% → no money movement (keep existing card capture / no cash due).
 */
export function computeMissedFee(
  policy: MissedFeePolicy | null | undefined,
  amount: number
) {
  const safeAmount = Number(amount) || 0;
  if (!policy || !asBool(policy.fee_policy_enabled)) {
    return { feeAmount: 0, refundAmount: 0, applied: false };
  }
  const feeAmount = Number(
    ((safeAmount * Number(policy.fee_percentage ?? 0)) / 100).toFixed(2)
  );
  if (feeAmount <= 0.009) {
    return { feeAmount: 0, refundAmount: 0, applied: true };
  }
  const refundAmount = Number(Math.max(0, safeAmount - feeAmount).toFixed(2));
  return { feeAmount, refundAmount, applied: true };
}

export function assertNotPastCutoff(policy: FeePolicy | null | undefined, hoursUntil: number): void {
  if (!policy || !asBool(policy.cutoff_policy_enabled)) return;
  if (hoursUntil < Number(policy.cutoff_hours_before ?? 0)) {
    throw new Error("CUTOFF");
  }
}
