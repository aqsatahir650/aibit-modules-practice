import type { Knex } from "knex";
import Stripe from "stripe";
import { errors } from "../../common/errors/app-error.js";
import { computeFee } from "../../common/policies.js";
import {
  buildPriceQuote,
  expectedChargeCentsForAppointment,
  quoteFromAppointmentServices,
  quoteGroupBookingFromAppointments,
  type PriceQuote,
} from "../../common/pricing.js";
import { feeBaseAmountUsd } from "../../common/package-settlement.js";
import { hoursUntilAppointment } from "../../common/time.js";
import { newId } from "../../common/ids.js";
import { writeAuditLog } from "../../common/audit.js";
import { env } from "../../config/env.js";
import type { MainBookingService } from "../appointments/main-booking.service.js";
import { ReferenceService } from "../shared/reference.service.js";

export const RESCHEDULE_FEE_ALREADY_PAID_MESSAGE =
  "Your reschedule fee for this appointment is already paid. You can continue to reschedule.";

// NOTE: Reschedule fee is charged on every reschedule inside the fee window.
// feeAlreadyPaid / isRescheduleFeeAlreadyPaid are retained for API compatibility only.

export class PaymentService {
  private readonly stripe: Stripe | null;

  constructor(
    private readonly db: Knex,
    private readonly references: ReferenceService,
    private readonly mainBookings?: MainBookingService,
  ) {
    this.stripe = env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY) : null;
  }

  allowsTestPayments() {
    return env.ALLOW_TEST_PAYMENTS && !this.stripe;
  }

  /** Visit share for offer packages; otherwise ledger total_amount. */
  private async resolveFeeBaseAmount(appt: {
    id?: string;
    salon_id?: string | null;
    offer_id?: string | null;
    group_booking_id?: string | null;
    total_amount?: number | string | null;
    services?: unknown;
    professional_data?: unknown;
  }): Promise<number> {
    const groupId = String(appt.group_booking_id || "").trim();
    const siblings = groupId
      ? await this.db("appointments").where({ group_booking_id: groupId })
      : [appt];
    const salonTax = appt.salon_id
      ? await this.db("tax_policies").where({ salon_id: appt.salon_id }).first()
      : null;
    const taxEnabled =
      salonTax && (salonTax.tax_enabled === true || salonTax.tax_enabled === 1);
    const taxPercent = taxEnabled ? Number(salonTax.tax_percentage ?? 0) || 0 : 0;
    return feeBaseAmountUsd(appt, { siblings, taxPercent });
  }

  async quoteBooking(input: {
    salonId: string;
    serviceIds: string[];
    offerId?: string | null;
    promoCode?: string | null;
    userId?: string | null;
  }): Promise<PriceQuote> {
    return buildPriceQuote(this.db, input);
  }

  async createBookingIntent(input: {
    userId: string;
    currency?: string;
    appointmentId?: string;
    salonId?: string;
    serviceIds?: string[];
    offerId?: string | null;
    promoCode?: string | null;
    /** When true, charge only pay-now portion (default full total) */
    payNowOnly?: boolean;
    /** @deprecated Ignored — amount is always server-computed */
    amountUsd?: number;
  }) {
    let quote: Awaited<ReturnType<typeof buildPriceQuote>>;
    if (input.appointmentId) {
      const appt = await this.db("appointments").where({ id: input.appointmentId }).first();
      if (!appt) throw errors.notFound("Appointment not found");
      if (appt.user_id && appt.user_id !== input.userId) throw errors.forbidden();

      // Multi-day / group: charge full package from all sibling hold services (not Day 1 alone)
      if (appt.group_booking_id) {
        const siblings = await this.db("appointments").where({ group_booking_id: appt.group_booking_id });
        const groupQuote = await quoteGroupBookingFromAppointments(this.db, {
          appointments: siblings.length ? siblings : [appt],
          salonId: appt.salon_id,
          offerId: input.offerId ?? appt.offer_id,
          promoCode: input.promoCode,
          userId: input.userId,
        });
        if (groupQuote) {
          quote = groupQuote;
        } else {
          const cents = await expectedChargeCentsForAppointment(this.db, appt, {
            promoCode: input.promoCode,
            userId: input.userId,
          });
          const total = cents / 100;
          quote = {
            subtotal: total,
            discountAmount: 0,
            discountPercent: 0,
            discountEligibleSubtotal: total,
            promoCode: input.promoCode ?? null,
            promoDiscount: 0,
            taxAmount: 0,
            taxPercent: 0,
            total,
            payNowAmount: total,
            payAtVenueAmount: 0,
            payNowPercent: 100,
            currency: (input.currency ?? "usd").toLowerCase(),
            lines: [],
            offerId: appt.offer_id ?? null,
            salonId: appt.salon_id,
          };
        }
      } else {
        quote = {
          subtotal: Number(appt.total_amount),
          discountAmount: 0,
          discountPercent: 0,
          discountEligibleSubtotal: Number(appt.total_amount),
          promoCode: null,
          promoDiscount: 0,
          taxAmount: 0,
          taxPercent: 0,
          total: Number(appt.total_amount),
          payNowAmount: Number(appt.total_amount),
          payAtVenueAmount: 0,
          payNowPercent: 100,
          currency: (input.currency ?? "usd").toLowerCase(),
          lines: [],
          offerId: appt.offer_id ?? null,
          salonId: appt.salon_id,
        };
      }
    } else {
      if (!input.salonId || !input.serviceIds?.length) {
        throw errors.validation("salonId and serviceIds are required to create a payment intent");
      }
      // Web path: salonId + all package serviceIds across days (+ offer/promo)
      quote = await buildPriceQuote(this.db, {
        salonId: input.salonId,
        serviceIds: input.serviceIds,
        offerId: input.offerId,
        promoCode: input.promoCode,
        userId: input.userId,
      });
    }

    const chargeAmount = input.payNowOnly ? quote.payNowAmount : quote.total;
    const intent = await this.createIntent({
      amountUsd: chargeAmount,
      appointmentId: input.appointmentId,
      userId: input.userId,
      currency: input.currency ?? quote.currency,
      kind: input.payNowOnly ? "booking_pay_now" : "booking_charge",
      description: input.payNowOnly ? "Salon booking deposit" : "Salon booking",
      metadata: {
        salon_id: quote.salonId,
        offer_id: quote.offerId ?? "",
        promo_code: quote.promoCode ?? "",
        pay_now_only: input.payNowOnly ? "1" : "0",
      },
    });
    return { ...intent, amountUsd: chargeAmount, quote };
  }

  async createRescheduleIntent(input: {
    userId: string;
    appointmentId: string;
    currency?: string;
    isAdmin?: boolean;
    salonId?: string | null;
    superAdmin?: boolean;
    /** @deprecated Ignored */
    amountUsd?: number;
    /** @deprecated Ignored */
    feePercentage?: number;
  }) {
    const appt = await this.db("appointments").where({ id: input.appointmentId }).first();
    if (!appt) throw errors.notFound("Appointment not found");
    if (!input.isAdmin && appt.user_id && appt.user_id !== input.userId) {
      throw errors.forbidden();
    }
    if (input.isAdmin && input.salonId && appt.salon_id && String(input.salonId) !== String(appt.salon_id) && !input.superAdmin) {
      throw errors.forbidden();
    }

    const policy = await this.db("reschedule_policies").where({ salon_id: appt.salon_id }).first();
    const hours = hoursUntilAppointment(String(appt.appointment_date), String(appt.start_time));
    const amount = await this.resolveFeeBaseAmount(appt);
    const fee = computeFee(policy, amount, hours);
    if (fee.feeAmount <= 0) {
      return {
        clientSecret: null,
        paymentIntentId: null,
        testMode: true,
        amountUsd: 0,
        fee,
        waived: true,
      };
    }

    // Every reschedule inside the fee window is charged (max_reschedules is a separate limit).
    const intent = await this.createIntent({
      amountUsd: fee.feeAmount,
      appointmentId: input.appointmentId,
      userId: input.userId,
      currency: input.currency ?? "usd",
      kind: "reschedule_fee",
      description: "Reschedule fee",
      metadata: {
        fee_percentage: String(policy?.fee_percentage ?? ""),
        fee_amount: String(fee.feeAmount),
      },
    });
    return { ...intent, amountUsd: fee.feeAmount, fee, waived: false };
  }

  /** Shared copy for clients when a recent reschedule fee is already on the ledger. */
  static readonly FEE_ALREADY_PAID_MESSAGE = RESCHEDULE_FEE_ALREADY_PAID_MESSAGE;

  /**
   * @deprecated Fee is charged on every reschedule. Always returns false.
   */
  async isRescheduleFeeAlreadyPaid(_appointmentId: string, _withinHours = 24): Promise<boolean> {
    return false;
  }

  /**
   * Idempotently write appointment_payments + notes tag for a succeeded reschedule-fee PaymentIntent.
   */
  async recordRescheduleFeeCharge(input: {
    appointmentId: string;
    userId: string;
    amountUsd: number;
    paymentIntentId: string;
    paidAtMs?: number;
    meta?: unknown;
  }) {
    const existing = await this.db("appointment_payments")
      .where({ payment_intent_id: input.paymentIntentId, direction: "charge" })
      .first();

    if (!existing) {
      await this.recordLedger({
        appointmentId: input.appointmentId,
        userId: input.userId,
        paymentType: "reschedule_fee",
        direction: "charge",
        amountUsd: input.amountUsd,
        paymentIntentId: input.paymentIntentId,
        meta: input.meta,
      });
    }

    const appt = await this.db("appointments").where({ id: input.appointmentId }).select("notes").first();
    const feeTag = `[RESCHEDULE_FEE_PAID:${input.paidAtMs ?? Date.now()}:${input.paymentIntentId}]`;
    if (appt && !String(appt.notes || "").includes(input.paymentIntentId)) {
      const notes = appt.notes ? `${appt.notes}\n${feeTag}` : feeTag;
      await this.db("appointments").where({ id: input.appointmentId }).update({ notes });
    }

    return { recorded: !existing, amountUsd: input.amountUsd };
  }

  /**
   * Admin refund by appointment — amount always from cancel policy unless applyPolicy=false (full refund).
   * Direct paymentIntent refunds without appointmentId are rejected for amount safety.
   */
  async refundForAppointment(input: {
    appointmentId: string;
    applyPolicy?: boolean;
    isAdmin: boolean;
  }) {
    const appt = await this.db("appointments").where({ id: input.appointmentId }).first();
    if (!appt) throw errors.notFound("Appointment not found");
    if (!appt.payment_intent_id) throw errors.business("No payment intent on appointment");

    const applyPolicy = input.applyPolicy !== false;
    if (!applyPolicy && !input.isAdmin) throw errors.forbidden("Only admins can waive policy");

    const policy = await this.db("cancellation_policies").where({ salon_id: appt.salon_id }).first();
    const hours = hoursUntilAppointment(String(appt.appointment_date), String(appt.start_time));
    const amount = await this.resolveFeeBaseAmount(appt);
    const fee = applyPolicy
      ? computeFee(policy, amount, hours)
      : { feeAmount: 0, refundAmount: amount, inWindow: false };

    const cents = Math.round(fee.refundAmount * 100);
    if (cents <= 0) {
      return { refundId: null, refundAmount: 0, status: "skipped", fee, paymentIntentId: appt.payment_intent_id };
    }
    const refund = await this.refund(appt.payment_intent_id, cents);

    // Ledger on THIS appointment (visit amount), matching cancel() — never invent a
    // booking-total refund row for a multi-day sibling cancel / no-show refund.
    const visitMeta = {
      visit_amount_usd: amount,
      group_booking_id: appt.group_booking_id || null,
      source: "refundForAppointment",
    };
    if (appt.user_id) {
      await this.recordLedger({
        appointmentId: String(appt.id),
        userId: appt.user_id,
        paymentType: "refund",
        direction: "refund",
        amountUsd: fee.refundAmount,
        paymentIntentId: appt.payment_intent_id,
        refundId: refund.refundId,
        policySnapshot: policy,
        meta: visitMeta,
      });
      if (fee.feeAmount > 0) {
        await this.recordLedger({
          appointmentId: String(appt.id),
          userId: appt.user_id,
          paymentType: "cancellation_fee",
          direction: "charge",
          amountUsd: fee.feeAmount,
          policySnapshot: policy,
          meta: visitMeta,
        });
      }
    }

    await this.db("appointments")
      .where({ id: appt.id })
      .update({
        payment_status: fee.feeAmount > 0 ? "partial" : "refunded",
      });

    return { ...refund, fee };
  }

  /**
   * Remaining refundable cents on a PaymentIntent (charged − already refunded).
   * Test PIs have no Stripe refund state — fall back to appointment_payments ledger.
   */
  async refundableCentsRemaining(paymentIntentId: string): Promise<number> {
    const pi = String(paymentIntentId || "").trim();
    if (!pi) return 0;
    const intent = await this.retrieveIntent(pi);
    const charged = Math.round(
      Number(
        (intent as { amount_received?: number; amount?: number }).amount_received ??
          (intent as { amount?: number }).amount ??
          0,
      ),
    );
    let refunded = Math.round(
      Number((intent as { amount_refunded?: number }).amount_refunded ?? 0),
    );
    if (!this.stripe || pi.startsWith("pi_test_")) {
      const row = await this.db("appointment_payments")
        .where({ payment_intent_id: pi, direction: "refund" })
        .sum({ s: "amount_usd" })
        .first();
      refunded = Math.round(Number((row as { s?: number | string } | undefined)?.s ?? 0) * 100);
    }
    return Math.max(0, charged - refunded);
  }

  /**
   * Refund a PaymentIntent, capped to remaining balance so sequential package
   * visit-share refunds never over-refund the shared PI.
   */
  async refund(paymentIntentId: string, refundAmountCents?: number) {
    if (!this.stripe) {
      if (this.allowsTestPayments() && String(paymentIntentId).startsWith("pi_test_")) {
        let cents =
          refundAmountCents != null ? Math.max(0, Math.round(refundAmountCents)) : null;
        if (cents != null) {
          const remaining = await this.refundableCentsRemaining(paymentIntentId);
          cents = Math.min(cents, remaining);
        }
        if (cents != null && cents <= 0) {
          return {
            refundId: null,
            refundAmount: 0,
            refundAmountUsd: 0,
            status: "skipped_no_balance",
            paymentIntentId,
          };
        }
        return {
          refundId: `re_test_${newId()}`,
          refundAmount: cents ?? 0,
          refundAmountUsd: cents != null ? cents / 100 : 0,
          status: "succeeded",
          paymentIntentId,
        };
      }
      throw errors.external("Stripe is not configured");
    }

    let cents =
      refundAmountCents != null ? Math.max(0, Math.round(refundAmountCents)) : null;
    if (cents != null) {
      const remaining = await this.refundableCentsRemaining(paymentIntentId);
      cents = Math.min(cents, remaining);
      if (cents <= 0) {
        return {
          refundId: null,
          refundAmount: 0,
          refundAmountUsd: 0,
          status: "skipped_no_balance",
          paymentIntentId,
        };
      }
    }

    const refund = await this.stripe.refunds.create({
      payment_intent: paymentIntentId,
      ...(cents != null ? { amount: cents } : {}),
    });
    const amountCents = Number(refund.amount) || 0;
    return {
      refundId: refund.id,
      refundAmount: amountCents,
      refundAmountUsd: amountCents / 100,
      status: refund.status,
      paymentIntentId,
    };
  }

  async recordLedger(
    input: {
      appointmentId: string;
      /** Null for walk-in admin desk collect (no customer user). Never invent a fake users.id. */
      userId: string | null;
      paymentType:
        | "booking_charge"
        | "reschedule_fee"
        | "cancellation_fee"
        | "missed_fee"
        | "refund";
      direction: "charge" | "refund";
      amountUsd: number;
      currency?: string;
      paymentIntentId?: string | null;
      refundId?: string | null;
      policySnapshot?: unknown;
      meta?: unknown;
      /** Default collected for settled Stripe/desk events; outstanding for unpaid cash policy fees. */
      collectionStatus?: "outstanding" | "collected" | "waived";
      collectedVia?: string | null;
      collectedBy?: string | null;
    },
    trx?: Knex | Knex.Transaction,
  ) {
    const db = trx || this.db;
    const collectionStatus = input.collectionStatus || "collected";
    const row = {
      id: newId(),
      appointment_id: input.appointmentId,
      user_id: input.userId || null,
      payment_type: input.paymentType,
      direction: input.direction,
      amount_usd: input.amountUsd,
      currency: input.currency ?? "usd",
      payment_intent_id: input.paymentIntentId ?? null,
      refund_id: input.refundId ?? null,
      policy_snapshot: input.policySnapshot ? JSON.stringify(input.policySnapshot) : null,
      meta: input.meta ? JSON.stringify(input.meta) : null,
      collection_status: collectionStatus,
      collected_at: collectionStatus === "collected" ? db.fn.now() : null,
      collected_via: input.collectedVia ?? (collectionStatus === "collected" ? "ledger" : null),
      collected_by: input.collectedBy ?? null,
    };
    await db("appointment_payments").insert(row);
    return row;
  }

  async list(salonId?: string | null, from?: string, to?: string, appointmentIds?: string[]) {
    let q = this.db("appointment_payments as p")
      .leftJoin("appointments as a", "a.id", "p.appointment_id")
      .select("p.*", "a.salon_id", "a.reference_id as appointment_reference");
    if (salonId) q = q.where("a.salon_id", salonId);
    if (from) q = q.andWhere("p.created_at", ">=", from);
    if (to) q = q.andWhere("p.created_at", "<=", `${to} 23:59:59`);
    if (appointmentIds?.length) {
      q = q.whereIn("p.appointment_id", appointmentIds);
    }
    return q.orderBy("p.created_at", "desc");
  }

  async listForAppointment(appointmentId: string) {
    return this.db("appointment_payments").where({ appointment_id: appointmentId }).orderBy("created_at", "desc");
  }

  async nextPaymentReference(trx?: Knex | Knex.Transaction) {
    return this.references.next("payment", trx);
  }

  /** Retrieve Stripe PI status for hold confirmation */
  async retrieveIntent(paymentIntentId: string) {
    if (!this.stripe) {
      if (this.allowsTestPayments() && String(paymentIntentId).startsWith("pi_test_")) {
        const parts = String(paymentIntentId).split("_");
        // Format: pi_test_{cents}_{uuid}
        const cents = parts.length >= 3 ? Number(parts[2]) : 0;
        return {
          id: paymentIntentId,
          status: "succeeded",
          amount: Number.isFinite(cents) ? cents : 0,
          metadata: {},
        };
      }
      throw errors.external("Stripe is not configured");
    }
    return this.stripe.paymentIntents.retrieve(paymentIntentId);
  }

  /**
   * Stripe webhook handler — source of truth for payment success when configured.
   */
  async handleStripeWebhook(rawBody: Buffer, signature: string | undefined) {
    if (!this.stripe) throw errors.external("Stripe is not configured");
    if (!env.STRIPE_WEBHOOK_SECRET) throw errors.external("STRIPE_WEBHOOK_SECRET is not configured");
    if (!signature) throw errors.validation("Missing Stripe-Signature header");

    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
    } catch {
      throw errors.validation("Invalid Stripe webhook signature");
    }

    if (event.type === "payment_intent.succeeded") {
      const pi = event.data.object as Stripe.PaymentIntent;
      const appointmentId = pi.metadata?.appointment_id;
      if (appointmentId) {
        const appt = await this.db("appointments").where({ id: appointmentId }).first();
        if (appt) {
          const kind = pi.metadata?.kind;
          if (kind === "reschedule_fee") {
            if (appt.user_id) {
              await this.recordRescheduleFeeCharge({
                appointmentId,
                userId: appt.user_id,
                amountUsd: (pi.amount ?? 0) / 100,
                paymentIntentId: pi.id,
                paidAtMs: (pi.created || 0) * 1000 || Date.now(),
                meta: { source: "stripe_webhook" },
              });
            }
          } else if (appt.is_payment_hold || appt.payment_status !== "paid") {
          const expected = Math.round(Number(appt.total_amount || 0) * 100);
          const paid = Number(pi.amount ?? 0);
          const payNow = String(pi.metadata?.pay_now_only || "") === "1";
          if (!payNow && expected > 0 && paid !== expected) {
            throw errors.business("Payment amount does not match the appointment total");
          }
          const paidCurrency = String(pi.currency || "").toLowerCase();
          const expectedCurrency = String(appt.currency || "usd").toLowerCase();
          if (paidCurrency && expectedCurrency && paidCurrency !== expectedCurrency) {
            throw errors.business("Payment currency does not match the appointment currency");
          }
          const existingPaid = await this.db("appointment_payments")
            .where({ payment_intent_id: pi.id, direction: "charge" })
            .first();
          if (existingPaid && appt.payment_status === "paid") {
            return { received: true, duplicate: true };
          }
          const payRef = await this.references.next("payment");
          await this.db("appointments").where({ id: appointmentId }).update({
            is_payment_hold: 0,
            status: appt.status === "pending" ? "confirmed" : appt.status,
            payment_status: "paid",
            payment_method: "card",
            payment_intent_id: pi.id,
            payment_number: payRef.number,
            payment_reference_id: payRef.referenceId,
          });
          if (appt.user_id) {
            const existing = await this.db("appointment_payments")
              .where({ payment_intent_id: pi.id, direction: "charge" })
              .first();
            if (!existing) {
              await this.recordLedger({
                appointmentId,
                userId: appt.user_id,
                paymentType: "booking_charge",
                direction: "charge",
                amountUsd: (pi.amount ?? 0) / 100,
                paymentIntentId: pi.id,
              });
            }
          }
          await writeAuditLog(this.db, {
            module: "payments",
            action: "webhook_payment_succeeded",
            entityType: "appointment",
            entityId: appointmentId,
            salonId: appt.salon_id,
            metadata: { paymentIntentId: pi.id },
          });
          // Holds skip SING/BUN on create — attach parent after webhook confirms payment.
          if (this.mainBookings) {
            try {
              await this.mainBookings.ensureForAppointment(String(appointmentId));
            } catch (err) {
              console.error("[main-booking] ensure parent after stripe webhook failed:", err);
            }
          }
          }
        }
      }
    }

    return { received: true, type: event.type };
  }

  /** Stripe (or test) intent to clear a customer's outstanding cash policy fees. */
  async createOutstandingFeesIntent(input: {
    userId: string;
    amountUsd: number;
    currency?: string;
    feeIds?: string[];
  }) {
    const amountUsd = Math.round((Number(input.amountUsd) || 0) * 100) / 100;
    if (amountUsd <= 0.009) throw errors.validation("Nothing to charge");
    return this.createIntent({
      amountUsd,
      userId: input.userId,
      currency: input.currency,
      kind: "outstanding_fees",
      description: "Outstanding policy fees",
      metadata: {
        fee_ids: (input.feeIds || []).slice(0, 40).join(","),
        user_id: input.userId,
      },
    });
  }

  private async createIntent(input: {
    amountUsd: number;
    appointmentId?: string;
    userId: string;
    currency?: string;
    kind: string;
    description: string;
    metadata?: Record<string, string>;
  }) {
    if (!this.stripe) {
      if (!this.allowsTestPayments()) {
        throw errors.external("Stripe is not configured");
      }
      const cents = Math.round(input.amountUsd * 100);
      return {
        clientSecret: `test_secret_${newId()}`,
        paymentIntentId: `pi_test_${cents}_${newId()}`,
        testMode: true,
        amountUsd: input.amountUsd,
      };
    }
    const amountCents = Math.round(input.amountUsd * 100);
    if (amountCents < 50) throw errors.validation("Minimum charge is 0.50");
    const intent = await this.stripe.paymentIntents.create({
      amount: amountCents,
      currency: (input.currency ?? "usd").toLowerCase(),
      automatic_payment_methods: { enabled: true },
      description: input.description,
      metadata: {
        kind: input.kind,
        appointment_id: input.appointmentId ?? "",
        user_id: input.userId,
        ...(input.metadata ?? {}),
      },
    });
    return {
      clientSecret: intent.client_secret,
      paymentIntentId: intent.id,
      testMode: false,
      amountUsd: input.amountUsd,
    };
  }
}

export { quoteFromAppointmentServices };
