import { api } from '@/lib/api-client';
import {
  getRescheduleHints,
  getRescheduledFromId,
  isRescheduleTargetAppointment,
} from '@/lib/payment-status';

export type RefundPaymentResolveSource =
  | 'appointment'
  | 'source_appointment'
  | 'appointment_payments'
  | 'none';

export interface RefundPaymentContext {
  /** Stripe payment intent used for the original booking charge */
  paymentIntentId: string | null;
  /** Booking amount used for cancellation-policy calculations (excludes reschedule fees) */
  originalAmountUsd: number;
  /** Source appointment when this row is a reschedule target */
  sourceAppointmentId: string | null;
  /** Payment was already refunded — update status only, skip Stripe */
  skipStripeRefund: boolean;
  resolvedFrom: RefundPaymentResolveSource;
}

type AppointmentLike = {
  id: string;
  notes?: string | null;
  payment_intent_id?: string | null;
  total_amount?: number | null;
  payment_status?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
};

export type RefundPaymentCache = {
  appointmentsById?: Record<string, AppointmentLike>;
  paymentTransactionsMap?: Record<string, PaymentRow[]>;
};

type PaymentRow = {
  appointment_id: string;
  amount_usd: number | string | null;
  direction: string | null;
  payment_type: string | null;
  payment_intent_id: string | null;
};

function parseAmount(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function sumBookingCharges(payments: PaymentRow[]): number {
  return payments
    .filter((p) => p.direction === 'charge' && p.payment_type === 'booking_charge')
    .reduce((sum, p) => sum + parseAmount(p.amount_usd), 0);
}

function sumRefunds(payments: PaymentRow[]): number {
  return payments
    .filter((p) => p.direction === 'refund')
    .reduce((sum, p) => sum + parseAmount(p.amount_usd), 0);
}

function findBookingPaymentIntent(payments: PaymentRow[]): string | null {
  const booking = payments.find(
    (p) =>
      p.direction === 'charge' &&
      p.payment_type === 'booking_charge' &&
      p.payment_intent_id
  );
  if (booking?.payment_intent_id) return booking.payment_intent_id;

  const anyCharge = payments.find(
    (p) => p.direction === 'charge' && p.payment_intent_id && p.payment_type !== 'reschedule_fee'
  );
  return anyCharge?.payment_intent_id ?? null;
}

function collectPaymentsFromCache(
  appointmentIds: string[],
  paymentTransactionsMap?: Record<string, PaymentRow[]>
): PaymentRow[] {
  if (!paymentTransactionsMap) return [];
  const rows: PaymentRow[] = [];
  for (const id of appointmentIds) {
    const apptPayments = paymentTransactionsMap[id];
    if (apptPayments?.length) {
      rows.push(...apptPayments);
    }
  }
  return rows;
}

function buildRefundPaymentContext(
  appointment: AppointmentLike,
  payments: PaymentRow[],
  sourceAppointment?: AppointmentLike | null
): RefundPaymentContext {
  const fallbackAmount = parseAmount(appointment.total_amount);
  const hints = getRescheduleHints(appointment);
  const sourceAppointmentId = isRescheduleTargetAppointment(appointment.notes, hints)
    ? getRescheduledFromId(appointment.notes, hints)
    : null;

  const bookingCharges = sumBookingCharges(payments);
  const totalRefunds = sumRefunds(payments);
  // Shared multi-day: booking_charge on one visit is often the FULL group PI.
  // Cancel/refund policy must use THIS visit's total_amount, not the group charge.
  const originalAmountUsd =
    fallbackAmount > 0.009 &&
    bookingCharges > fallbackAmount + 0.05
      ? fallbackAmount
      : bookingCharges > 0
        ? bookingCharges
        : fallbackAmount;
  const alreadyRefundedViaPayments =
    originalAmountUsd > 0 && totalRefunds >= originalAmountUsd - 0.01;

  const selfIntent = (appointment.payment_intent_id || '').trim() || null;
  if (selfIntent) {
    const selfRefunded =
      (appointment.payment_status || '').toLowerCase() === 'refunded' ||
      alreadyRefundedViaPayments;
    return {
      paymentIntentId: selfIntent,
      originalAmountUsd,
      sourceAppointmentId,
      skipStripeRefund: selfRefunded,
      resolvedFrom: 'appointment',
    };
  }

  if (sourceAppointment) {
    const sourceIntent = (sourceAppointment.payment_intent_id || '').trim() || null;
    const sourceRefunded =
      (sourceAppointment.payment_status || '').toLowerCase() === 'refunded' ||
      alreadyRefundedViaPayments;

    if (sourceIntent) {
      const sourceAmount =
        sourceAppointment.total_amount != null && parseAmount(sourceAppointment.total_amount) > 0
          ? parseAmount(sourceAppointment.total_amount)
          : originalAmountUsd;

      return {
        paymentIntentId: sourceIntent,
        originalAmountUsd: bookingCharges > 0 ? originalAmountUsd : sourceAmount,
        sourceAppointmentId,
        skipStripeRefund: sourceRefunded,
        resolvedFrom: 'source_appointment',
      };
    }
  }

  const paymentIntentId = findBookingPaymentIntent(payments);
  if (paymentIntentId) {
    return {
      paymentIntentId,
      originalAmountUsd,
      sourceAppointmentId,
      skipStripeRefund: alreadyRefundedViaPayments,
      resolvedFrom: 'appointment_payments',
    };
  }

  if (alreadyRefundedViaPayments) {
    return {
      paymentIntentId: null,
      originalAmountUsd,
      sourceAppointmentId,
      skipStripeRefund: true,
      resolvedFrom: 'none',
    };
  }

  return {
    paymentIntentId: null,
    originalAmountUsd,
    sourceAppointmentId,
    skipStripeRefund: false,
    resolvedFrom: 'none',
  };
}

/** Instant resolve using already-loaded appointments + payment rows (no network). */
export function resolveRefundPaymentContextFromCache(
  appointment: AppointmentLike,
  cache: RefundPaymentCache
): RefundPaymentContext {
  const hints = getRescheduleHints(appointment);
  const sourceAppointmentId = isRescheduleTargetAppointment(appointment.notes, hints)
    ? getRescheduledFromId(appointment.notes, hints)
    : null;
  const appointmentIds = sourceAppointmentId
    ? [appointment.id, sourceAppointmentId]
    : [appointment.id];
  const payments = collectPaymentsFromCache(appointmentIds, cache.paymentTransactionsMap);
  const sourceAppointment = sourceAppointmentId
    ? cache.appointmentsById?.[sourceAppointmentId] ?? null
    : null;

  return buildRefundPaymentContext(appointment, payments, sourceAppointment);
}

export function needsAsyncRefundResolve(context: RefundPaymentContext): boolean {
  return !context.paymentIntentId && !context.skipStripeRefund;
}

async function fetchPaymentsForAppointments(
  appointmentIds: string[]
): Promise<PaymentRow[]> {
  if (appointmentIds.length === 0) return [];
  try {
    const rows = await Promise.all(
      appointmentIds.map(async (id) => {
        const detail = (await api.appointment(id)) as { payments?: PaymentRow[] };
        return (detail.payments || []) as PaymentRow[];
      })
    );
    return rows.flat();
  } catch (error) {
    console.warn('resolveRefundPaymentContext: failed to load appointment_payments', error);
    return [];
  }
}

async function fetchAppointmentPaymentIntent(
  appointmentId: string
): Promise<{ payment_intent_id: string | null; payment_status: string | null; total_amount: number | null } | null> {
  try {
    const data = (await api.appointment(appointmentId)) as {
      payment_intent_id?: string | null;
      payment_status?: string | null;
      total_amount?: number | null;
    };
    return {
      payment_intent_id: data.payment_intent_id ?? null,
      payment_status: data.payment_status ?? null,
      total_amount: data.total_amount ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves the Stripe payment intent and refundable booking amount for admin refunds.
 *
 * Handles reschedule targets where payment_intent_id lives on the source appointment
 * or in appointment_payments because the unique constraint blocks duplicating the intent.
 */
export async function resolveRefundPaymentContext(
  appointment: AppointmentLike,
  cache?: RefundPaymentCache
): Promise<RefundPaymentContext> {
  if (cache) {
    const cached = resolveRefundPaymentContextFromCache(appointment, cache);
    if (!needsAsyncRefundResolve(cached)) {
      return cached;
    }
  }

  const fallbackAmount = parseAmount(appointment.total_amount);
  const hints = getRescheduleHints(appointment);
  const sourceAppointmentId = isRescheduleTargetAppointment(appointment.notes, hints)
    ? getRescheduledFromId(appointment.notes, hints)
    : null;

  const appointmentIds = sourceAppointmentId
    ? [appointment.id, sourceAppointmentId]
    : [appointment.id];

  const cachedPayments = collectPaymentsFromCache(
    appointmentIds,
    cache?.paymentTransactionsMap
  );
  const fetchedPayments =
    cachedPayments.length > 0
      ? []
      : await fetchPaymentsForAppointments(appointmentIds);
  const payments = cachedPayments.length > 0 ? cachedPayments : fetchedPayments;

  const cachedSource = sourceAppointmentId
    ? cache?.appointmentsById?.[sourceAppointmentId]
    : null;

  if (cachedSource) {
    const fromCache = buildRefundPaymentContext(appointment, payments, cachedSource);
    if (!needsAsyncRefundResolve(fromCache)) {
      return fromCache;
    }
  }

  let sourceAppointment: AppointmentLike | null = cachedSource ?? null;
  if (sourceAppointmentId && !sourceAppointment) {
    const fetched = await fetchAppointmentPaymentIntent(sourceAppointmentId);
    sourceAppointment = fetched
      ? { id: sourceAppointmentId, ...fetched }
      : null;
  }

  const context = buildRefundPaymentContext(appointment, payments, sourceAppointment);

  if (!needsAsyncRefundResolve(context)) {
    return context;
  }

  // Last resort: fetch payments if cache was incomplete
  if (payments.length === 0) {
    const freshPayments = await fetchPaymentsForAppointments(appointmentIds);
    return buildRefundPaymentContext(appointment, freshPayments, sourceAppointment);
  }

  return context;
}
