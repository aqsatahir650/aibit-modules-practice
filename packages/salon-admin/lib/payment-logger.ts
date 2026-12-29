'use client';

/**
 * Payment ledger writes now happen on the API. This stays as a no-op so existing
 * call sites keep the same function name without talking to Supabase.
 */
interface LogPaymentParams {
  appointmentId: string;
  paymentType: string;
  direction: string;
  amountUSD: number;
  currency?: string;
  paymentIntentId?: string | null;
  refundId?: string | null;
  policySnapshot?: any;
  meta?: any;
}

export async function logPaymentTransaction(_params: LogPaymentParams): Promise<void> {
  return;
}
