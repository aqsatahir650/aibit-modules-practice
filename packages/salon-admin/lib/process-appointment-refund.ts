import type { RefundCalculation } from '@/components/appointments/CancellationRefundCalculator';
import { api } from '@/lib/api-client';
import { isOfferPackageManageAll } from '@/lib/offer-display';
import {
  resolveRefundPaymentContext,
  type RefundPaymentContext,
} from '@/lib/refund-payment-resolve';

export interface ProcessAppointmentRefundParams {
  appointmentId: string;
  status: string;
  appointment: {
    id: string;
    notes?: string | null;
    payment_intent_id?: string | null;
    total_amount?: number | null;
    payment_status?: string | null;
    payment_method?: string | null;
    user_id?: string | null;
    salon_id?: string | null;
    appointment_date?: string | null;
    appointment_time?: string | null;
    group_booking_id?: string | null;
    offer_id?: string | null;
    package_manage_mode?: string | null;
  };
  /** Display-only preview from cancel-preview; money amounts come from the cancel/refund API. */
  refundCalculation?: RefundCalculation | null;
  options: { applyPolicy: boolean; adminComment: string };
  refundContext?: RefundPaymentContext | null;
  notificationType?: 'appointment_cancelled' | 'appointment_missed';
}

export interface ProcessAppointmentRefundResult {
  paymentIntentId: string | null;
  stripeRefundId: string | null;
  effectiveRefundAmountUSD: number;
  effectiveChargeAmountUSD: number;
  effectiveChargePercentage: number;
  refundContext: RefundPaymentContext;
  /** True when cancelGroup already closed every open visit in the package */
  cancelledAsGroup?: boolean;
}

export async function processAppointmentRefund(
  params: ProcessAppointmentRefundParams
): Promise<ProcessAppointmentRefundResult> {
  const { appointmentId, status, appointment, refundCalculation, options } = params;

  const applyPolicy = options?.applyPolicy ?? true;
  const adminComment = options?.adminComment ?? '';

  const refundContext =
    params.refundContext ?? (await resolveRefundPaymentContext(appointment));

  const paymentMethod = ((appointment.payment_method || '') as string).toLowerCase();
  const paymentStatus = ((appointment.payment_status || '') as string).toLowerCase();
  const isCardPayment = paymentMethod === 'card';
  const isPaidCard = isCardPayment && paymentStatus === 'paid';

  if (isPaidCard && !refundContext.paymentIntentId && !refundContext.skipStripeRefund) {
    throw new Error(
      'Cannot process refund: missing payment intent ID for this appointment. ' +
        'If this was rescheduled from another booking, the original payment could not be found.'
    );
  }

  const paymentIntentId = refundContext.paymentIntentId;
  let stripeRefundId: string | null = null;

  const fromPreview = (
    fee?: { refundAmount?: number; feeAmount?: number; feePercentage?: number } | null,
    extra?: { cancelledAsGroup?: boolean }
  ) => ({
    paymentIntentId: refundContext.paymentIntentId,
    stripeRefundId,
    effectiveRefundAmountUSD: Number(fee?.refundAmount ?? 0),
    effectiveChargeAmountUSD: Number(fee?.feeAmount ?? 0),
    effectiveChargePercentage: applyPolicy
      ? Number(fee?.feePercentage ?? refundCalculation?.chargePercentage ?? 0)
      : 0,
    refundContext,
    cancelledAsGroup: extra?.cancelledAsGroup,
  });

  if (status === 'cancelled') {
    const groupId = String((appointment as any).group_booking_id || '');
    const useGroupCancel =
      Boolean(groupId) && isOfferPackageManageAll(appointment as any);

    if (useGroupCancel) {
      const groupResult = (await api.cancelGroup(groupId, {
        reason: adminComment,
        applyPolicy,
      })) as {
        results?: Array<{
          refund?: { refundId?: string } | null;
          fee?: { refundAmount?: number; feeAmount?: number; feePercentage?: number };
        }>;
      };
      const withFee = [...(groupResult?.results || [])]
        .reverse()
        .find((r) => r?.fee || r?.refund?.refundId);
      stripeRefundId = withFee?.refund?.refundId || null;
      if (withFee?.fee) {
        return fromPreview(withFee.fee, { cancelledAsGroup: true });
      }
      return {
        paymentIntentId,
        stripeRefundId,
        effectiveRefundAmountUSD: applyPolicy
          ? Number(refundCalculation?.refundAmount ?? appointment.total_amount ?? 0)
          : Number(appointment.total_amount ?? refundCalculation?.originalAmount ?? 0),
        effectiveChargeAmountUSD: applyPolicy ? Number(refundCalculation?.chargeAmount ?? 0) : 0,
        effectiveChargePercentage: applyPolicy
          ? Number(refundCalculation?.chargePercentage ?? 0)
          : 0,
        refundContext,
        cancelledAsGroup: true,
      };
    }

    const result = (await api.cancelAppointment(appointmentId, {
      reason: adminComment,
      applyPolicy,
    })) as {
      refund?: { refundId?: string } | null;
      fee?: { refundAmount?: number; feeAmount?: number; feePercentage?: number };
    };
    stripeRefundId = result?.refund?.refundId || null;
    if (result?.fee) {
      return fromPreview(result.fee);
    }
    // Override / unpaid: no fee payload — full amount when policy waived
    return {
      paymentIntentId,
      stripeRefundId,
      effectiveRefundAmountUSD: applyPolicy
        ? Number(refundCalculation?.refundAmount ?? appointment.total_amount ?? 0)
        : Number(appointment.total_amount ?? refundCalculation?.originalAmount ?? 0),
      effectiveChargeAmountUSD: applyPolicy ? Number(refundCalculation?.chargeAmount ?? 0) : 0,
      effectiveChargePercentage: applyPolicy ? Number(refundCalculation?.chargePercentage ?? 0) : 0,
      refundContext,
    };
  }

  // no_show / missed — server refund endpoint when card paid
  if (isPaidCard && !refundContext.skipStripeRefund) {
    const refundData = (await api.refund(appointmentId, applyPolicy)) as {
      refundId?: string | null;
      fee?: { refundAmount?: number; feeAmount?: number; feePercentage?: number };
    };
    stripeRefundId = refundData?.refundId || null;
    await api.updateAppointmentStatus(appointmentId, status, {
      reason: adminComment || undefined,
    });
    if (refundData?.fee) {
      return fromPreview(refundData.fee);
    }
  } else {
    await api.updateAppointmentStatus(appointmentId, status, {
      reason: adminComment || undefined,
    });
  }

  return {
    paymentIntentId,
    stripeRefundId,
    effectiveRefundAmountUSD: applyPolicy
      ? Number(refundCalculation?.refundAmount ?? 0)
      : Number(appointment.total_amount ?? 0),
    effectiveChargeAmountUSD: applyPolicy ? Number(refundCalculation?.chargeAmount ?? 0) : 0,
    effectiveChargePercentage: applyPolicy ? Number(refundCalculation?.chargePercentage ?? 0) : 0,
    refundContext,
  };
}
