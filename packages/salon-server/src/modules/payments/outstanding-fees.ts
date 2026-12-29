import type { Knex } from "knex";
import { errors } from "../../common/errors/app-error.js";
import { newId } from "../../common/ids.js";

/** Soft allowance: this many distinct appointments may carry unpaid cash fees. */
export const OUTSTANDING_FEE_APPOINTMENT_SOFT_LIMIT = 3;

export type FeeCollectionStatus = "outstanding" | "collected" | "waived";

export type OutstandingFeeRow = {
  id: string;
  appointment_id: string;
  user_id: string | null;
  payment_type: "reschedule_fee" | "cancellation_fee" | "missed_fee";
  direction: "charge";
  amount_usd: number;
  collection_status: FeeCollectionStatus;
  created_at: string;
  appointment_reference?: string | null;
  salon_id?: string | null;
  salon_name?: string | null;
};

export type OutstandingFeesSummary = {
  userId: string;
  totalUsd: number;
  openFeeCount: number;
  openAppointmentCount: number;
  softLimit: number;
  /** True when another booking must wait until dues are cleared. */
  blocksNewBooking: boolean;
  fees: OutstandingFeeRow[];
};

function parseMeta(raw: unknown): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "object") return raw as Record<string, unknown>;
  try {
    return JSON.parse(String(raw)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export class OutstandingFeesService {
  constructor(private readonly db: Knex) {}

  async listOutstandingForUser(
    userId: string,
    opts?: { salonId?: string | null }
  ): Promise<OutstandingFeeRow[]> {
    let q = this.db("appointment_payments as p")
      .leftJoin("appointments as a", "a.id", "p.appointment_id")
      .leftJoin("salons as s", "s.id", "a.salon_id")
      .select(
        "p.id",
        "p.appointment_id",
        "p.user_id",
        "p.payment_type",
        "p.direction",
        "p.amount_usd",
        "p.collection_status",
        "p.created_at",
        "a.reference_id as appointment_reference",
        "a.salon_id",
        "s.name as salon_name"
      )
      .where("p.user_id", userId)
      .where("p.collection_status", "outstanding")
      .where("p.direction", "charge")
      .whereIn("p.payment_type", ["reschedule_fee", "cancellation_fee", "missed_fee"])
      .orderBy("p.created_at", "asc");

    if (opts?.salonId) q = q.andWhere("a.salon_id", opts.salonId);

    const rows = await q;
    return (rows || []).map((row: any) => ({
      id: String(row.id),
      appointment_id: String(row.appointment_id),
      user_id: row.user_id ? String(row.user_id) : null,
      payment_type: row.payment_type,
      direction: "charge",
      amount_usd: Number(row.amount_usd) || 0,
      collection_status: "outstanding",
      created_at: String(row.created_at),
      appointment_reference: row.appointment_reference || null,
      salon_id: row.salon_id || null,
      salon_name: row.salon_name || null,
    }));
  }

  async summarizeForUser(
    userId: string,
    opts?: { salonId?: string | null }
  ): Promise<OutstandingFeesSummary> {
    const fees = await this.listOutstandingForUser(userId, opts);
    const appointmentIds = new Set(fees.map((f) => f.appointment_id).filter(Boolean));
    const openAppointmentCount = appointmentIds.size;
    const totalUsd = fees.reduce((sum, f) => sum + (Number(f.amount_usd) || 0), 0);
    return {
      userId,
      totalUsd: Math.round(totalUsd * 100) / 100,
      openFeeCount: fees.length,
      openAppointmentCount,
      softLimit: OUTSTANDING_FEE_APPOINTMENT_SOFT_LIMIT,
      blocksNewBooking:
        totalUsd > 0.009 && openAppointmentCount >= OUTSTANDING_FEE_APPOINTMENT_SOFT_LIMIT,
      fees,
    };
  }

  /**
   * Soft limit: customer may accumulate outstanding fees on up to N appointments.
   * The next booking is blocked until dues are collected/waived.
   */
  async assertCanCreateBooking(userId: string | null | undefined) {
    if (!userId) return null;
    const summary = await this.summarizeForUser(String(userId));
    if (!summary.blocksNewBooking) return summary;
    throw errors.business(
      `Outstanding fees of $${summary.totalUsd.toFixed(2)} must be paid before booking another appointment (${summary.openAppointmentCount} appointments with unpaid fees; limit is ${summary.softLimit}).`,
      {
        code: "OUTSTANDING_FEES_BLOCK",
        outstanding: summary,
      }
    );
  }

  /** Create an outstanding cash policy fee row (no Stripe PI). */
  async recordOutstandingFee(
    input: {
      appointmentId: string;
      userId: string;
      paymentType: "reschedule_fee" | "cancellation_fee" | "missed_fee";
      amountUsd: number;
      policySnapshot?: unknown;
      meta?: Record<string, unknown>;
    },
    trx?: Knex | Knex.Transaction
  ) {
    const amount = Math.round((Number(input.amountUsd) || 0) * 100) / 100;
    if (amount <= 0.009) return null;
    const db = trx || this.db;

    // One open fee of the same type per appointment (idempotent for retries).
    const existing = await db("appointment_payments")
      .where({
        appointment_id: input.appointmentId,
        user_id: input.userId,
        payment_type: input.paymentType,
        direction: "charge",
        collection_status: "outstanding",
      })
      .first();
    if (existing) return existing;

    const row = {
      id: newId(),
      appointment_id: input.appointmentId,
      user_id: input.userId,
      payment_type: input.paymentType,
      direction: "charge",
      amount_usd: amount,
      currency: "usd",
      payment_intent_id: null,
      refund_id: null,
      policy_snapshot: input.policySnapshot ? JSON.stringify(input.policySnapshot) : null,
      meta: JSON.stringify({
        ...(input.meta || {}),
        payment_method: "cash",
        outstanding: true,
      }),
      collection_status: "outstanding",
      collected_at: null,
      collected_via: null,
      collected_by: null,
    };
    await db("appointment_payments").insert(row);
    return row;
  }

  async collectFees(input: {
    userId: string;
    feeIds?: string[] | null;
    via: "cash_desk" | "card" | "customer_card";
    actorUserId?: string | null;
    paymentIntentId?: string | null;
    salonId?: string | null;
  }) {
    const summary = await this.summarizeForUser(input.userId, { salonId: input.salonId });
    const selected = input.feeIds?.length
      ? summary.fees.filter((f) => input.feeIds!.includes(f.id))
      : summary.fees;
    if (!selected.length) {
      throw errors.business("No outstanding fees to collect");
    }

    const now = this.db.fn.now();
    await this.db.transaction(async (trx) => {
      for (const fee of selected) {
        const meta = parseMeta(
          (
            await trx("appointment_payments").where({ id: fee.id }).first()
          )?.meta
        );
        await trx("appointment_payments")
          .where({ id: fee.id, collection_status: "outstanding" })
          .update({
            collection_status: "collected",
            collected_at: now,
            collected_via: input.via,
            collected_by: input.actorUserId || null,
            payment_intent_id: input.paymentIntentId || null,
            meta: JSON.stringify({
              ...meta,
              collected: true,
              collected_via: input.via,
            }),
          });
      }
    });

    return this.summarizeForUser(input.userId, { salonId: input.salonId });
  }

  async waiveFees(input: {
    userId: string;
    feeIds?: string[] | null;
    reason: string;
    actorUserId: string;
    salonId?: string | null;
  }) {
    const reason = String(input.reason || "").trim();
    if (!reason) throw errors.validation("Waive reason is required");

    const summary = await this.summarizeForUser(input.userId, { salonId: input.salonId });
    const selected = input.feeIds?.length
      ? summary.fees.filter((f) => input.feeIds!.includes(f.id))
      : summary.fees;
    if (!selected.length) {
      throw errors.business("No outstanding fees to waive");
    }

    const now = this.db.fn.now();
    await this.db.transaction(async (trx) => {
      for (const fee of selected) {
        const meta = parseMeta(
          (
            await trx("appointment_payments").where({ id: fee.id }).first()
          )?.meta
        );
        await trx("appointment_payments")
          .where({ id: fee.id, collection_status: "outstanding" })
          .update({
            collection_status: "waived",
            collected_at: now,
            collected_via: "waive",
            collected_by: input.actorUserId,
            meta: JSON.stringify({
              ...meta,
              waived: true,
              waive_reason: reason,
              waived_at: new Date().toISOString(),
            }),
          });
      }
    });

    return this.summarizeForUser(input.userId, { salonId: input.salonId });
  }

  /** Admin: customers who currently have outstanding fees (optionally scoped to salon). */
  async listCustomersWithOutstanding(salonId?: string | null) {
    let q = this.db("appointment_payments as p")
      .leftJoin("appointments as a", "a.id", "p.appointment_id")
      .leftJoin("profiles as pr", "pr.id", "p.user_id")
      .leftJoin("users as u", "u.id", "p.user_id")
      .where("p.collection_status", "outstanding")
      .where("p.direction", "charge")
      .whereIn("p.payment_type", ["reschedule_fee", "cancellation_fee", "missed_fee"])
      .whereNotNull("p.user_id")
      .groupBy("p.user_id")
      .select(
        "p.user_id as id",
        this.db.raw("MAX(pr.first_name) as first_name"),
        this.db.raw("MAX(pr.last_name) as last_name"),
        this.db.raw("MAX(u.email) as email"),
        this.db.raw("MAX(pr.mobile) as mobile"),
        this.db.raw("ROUND(SUM(p.amount_usd), 2) as outstanding_usd"),
        this.db.raw("COUNT(p.id) as outstanding_fee_count"),
        this.db.raw("COUNT(DISTINCT p.appointment_id) as outstanding_appointment_count")
      )
      .orderBy("outstanding_usd", "desc");

    if (salonId) q = q.andWhere("a.salon_id", salonId);
    return q;
  }
}
