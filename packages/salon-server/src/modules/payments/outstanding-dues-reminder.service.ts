import type { Knex } from "knex";
import { newId } from "../../common/ids.js";
import { zonedNowParts } from "../../common/time.js";
import { resolveSalonTimezone } from "../../common/currency-timezone.js";
import { formatMoneyAmount, normalizeCurrencyCode } from "../mail/currency-format.js";
import {
  renderThemedEmailHtml,
  themedEmailToText,
} from "../mail/theme.js";
import type { MailService } from "../mail/mail.service.js";

const POLICY_FEE_TYPES = ["reschedule_fee", "cancellation_fee", "missed_fee"] as const;

/** Soft reminder cadence: every 3 local calendar days at 10:00. */
export const OUTSTANDING_REMINDER_INTERVAL_DAYS = 3;
export const OUTSTANDING_REMINDER_LOCAL_HOUR = 10;

export type OutstandingReminderCandidate = {
  userId: string;
  salonId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  totalUsd: number;
  feeCount: number;
  appointmentCount: number;
  currency: string;
  salonName: string;
  timezone: string;
};

export type OutstandingReminderRunOpts = {
  /** Ignore 10:00 local gate (test / manual). */
  forceHour?: boolean;
  /** Ignore 3-day cooldown (test / manual). */
  forceInterval?: boolean;
  /** Limit to one salon. */
  salonId?: string | null;
  /** Limit to one user email (case-insensitive). */
  userEmail?: string | null;
  /** Do not send mail — return who would be emailed. */
  dryRun?: boolean;
  now?: Date;
};

export type OutstandingReminderDetail = {
  userId: string;
  salonId: string;
  email: string;
  totalUsd: number;
  status:
    | "sent"
    | "dry_run"
    | "skipped_cooldown"
    | "skipped_cleared"
    | "failed"
    | "skipped_no_email";
  error?: string;
};

export type OutstandingReminderRunResult = {
  checkedSalons: number;
  dueSalons: number;
  candidates: number;
  sent: number;
  wouldSend: number;
  skippedNoEmail: number;
  skippedCooldown: number;
  skippedCleared: number;
  failed: number;
  dryRun: boolean;
  details: OutstandingReminderDetail[];
};

function normalizeEmail(value: unknown): string | null {
  const email = String(value || "")
    .trim()
    .toLowerCase();
  if (!email || !email.includes("@") || email.length > 254) return null;
  return email;
}

function addCalendarDays(dateIso: string, days: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

function feeTypeLabel(paymentType: string): string {
  if (paymentType === "cancellation_fee") return "Cancellation fee";
  if (paymentType === "missed_fee") return "Missed fee";
  if (paymentType === "reschedule_fee") return "Reschedule fee";
  return "Policy fee";
}

/**
 * Soft outstanding-dues reminder emails.
 * Accuracy: only users with live collection_status=outstanding policy fee rows.
 * Cadence: salon-local 10:00, every 3 calendar days (tracked per user+salon).
 */
export class OutstandingDuesReminderService {
  constructor(
    private readonly db: Knex,
    private readonly mail: MailService
  ) {}

  /** Salons that currently have at least one outstanding policy fee. */
  async listSalonsWithOutstanding(salonId?: string | null) {
    let q = this.db("appointment_payments as p")
      .innerJoin("appointments as a", "a.id", "p.appointment_id")
      .innerJoin("salons as s", "s.id", "a.salon_id")
      .where("p.collection_status", "outstanding")
      .where("p.direction", "charge")
      .whereIn("p.payment_type", POLICY_FEE_TYPES as unknown as string[])
      .whereNotNull("p.user_id")
      .whereNull("s.deleted_at")
      .groupBy("s.id", "s.name", "s.currency", "s.timezone")
      .select(
        "s.id as salon_id",
        "s.name as salon_name",
        "s.currency",
        "s.timezone"
      );
    if (salonId) q = q.andWhere("a.salon_id", salonId);
    return q;
  }

  /**
   * Candidates for one salon: users with outstanding dues on that branch only.
   */
  async listCandidatesForSalon(salon: {
    salon_id: string;
    salon_name?: string | null;
    currency?: string | null;
    timezone?: string | null;
  }): Promise<OutstandingReminderCandidate[]> {
    const rows = await this.db("appointment_payments as p")
      .innerJoin("appointments as a", "a.id", "p.appointment_id")
      .leftJoin("users as u", "u.id", "p.user_id")
      .leftJoin("profiles as pr", "pr.id", "p.user_id")
      .where("a.salon_id", salon.salon_id)
      .where("p.collection_status", "outstanding")
      .where("p.direction", "charge")
      .whereIn("p.payment_type", POLICY_FEE_TYPES as unknown as string[])
      .whereNotNull("p.user_id")
      .groupBy("p.user_id")
      .select(
        "p.user_id as user_id",
        this.db.raw("MAX(u.email) as email"),
        this.db.raw("MAX(pr.first_name) as first_name"),
        this.db.raw("MAX(pr.last_name) as last_name"),
        this.db.raw("ROUND(SUM(p.amount_usd), 2) as total_usd"),
        this.db.raw("COUNT(p.id) as fee_count"),
        this.db.raw("COUNT(DISTINCT p.appointment_id) as appointment_count")
      )
      .havingRaw("SUM(p.amount_usd) > 0.009");

    const tz = resolveSalonTimezone({
      timezone: salon.timezone,
      currency: salon.currency,
    });
    const currency = normalizeCurrencyCode(salon.currency);

    return (rows || [])
      .map((row: any) => {
        const email = normalizeEmail(row.email);
        return {
          userId: String(row.user_id),
          salonId: String(salon.salon_id),
          email: email || "",
          firstName: row.first_name ? String(row.first_name) : null,
          lastName: row.last_name ? String(row.last_name) : null,
          totalUsd: Number(row.total_usd) || 0,
          feeCount: Number(row.fee_count) || 0,
          appointmentCount: Number(row.appointment_count) || 0,
          currency,
          salonName: String(salon.salon_name || "Salon"),
          timezone: tz,
        } satisfies OutstandingReminderCandidate;
      })
      .filter((c) => c.totalUsd > 0.009);
  }

  /** True if local clock is in the 10:00 hour. */
  isLocalSendWindow(
    timezone: string,
    now = new Date(),
    hour = OUTSTANDING_REMINDER_LOCAL_HOUR
  ): { inWindow: boolean; localDate: string; localHour: number; localMinute: number } {
    const parts = zonedNowParts(timezone, now);
    const localHour = Math.floor(parts.minutes / 60);
    const localMinute = parts.minutes % 60;
    return {
      inWindow: localHour === hour,
      localDate: parts.dateIso,
      localHour,
      localMinute,
    };
  }

  /**
   * Latest local_send_date per user for one salon (single query).
   */
  async lastSendDatesByUser(
    salonId: string,
    userIds: string[]
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    if (!userIds.length) return map;
    const rows = await this.db("outstanding_dues_reminder_sends")
      .where({ salon_id: salonId })
      .whereIn("user_id", userIds)
      .groupBy("user_id")
      .select(
        "user_id",
        this.db.raw("MAX(local_send_date) as local_send_date")
      );
    for (const row of rows || []) {
      const d = row.local_send_date ? String(row.local_send_date).slice(0, 10) : "";
      if (d) map.set(String(row.user_id), d);
    }
    return map;
  }

  /**
   * Eligible if never reminded, or last local_send_date is at least 3 calendar days ago.
   */
  isPastCooldown(
    lastLocalSendDate: string | null | undefined,
    todayLocal: string,
    intervalDays = OUTSTANDING_REMINDER_INTERVAL_DAYS
  ): boolean {
    if (!lastLocalSendDate) return true;
    const nextEligible = addCalendarDays(String(lastLocalSendDate).slice(0, 10), intervalDays);
    return todayLocal >= nextEligible;
  }

  /** Re-query one user's outstanding total for this salon right before send. */
  async verifyStillOutstanding(
    userId: string,
    salonId: string
  ): Promise<{
    totalUsd: number;
    feeCount: number;
    appointmentCount: number;
    fees: Array<{
      id: string;
      payment_type: string;
      amount_usd: number;
      appointment_id: string;
      appointment_reference: string | null;
    }>;
  }> {
    const fees = await this.db("appointment_payments as p")
      .innerJoin("appointments as a", "a.id", "p.appointment_id")
      .where("p.user_id", userId)
      .where("a.salon_id", salonId)
      .where("p.collection_status", "outstanding")
      .where("p.direction", "charge")
      .whereIn("p.payment_type", POLICY_FEE_TYPES as unknown as string[])
      .select(
        "p.id",
        "p.payment_type",
        "p.amount_usd",
        "p.appointment_id",
        "a.reference_id as appointment_reference"
      )
      .orderBy("p.created_at", "asc");

    const list = (fees || []).map((f: any) => ({
      id: String(f.id),
      payment_type: String(f.payment_type || ""),
      amount_usd: Number(f.amount_usd) || 0,
      appointment_id: String(f.appointment_id),
      appointment_reference: f.appointment_reference
        ? String(f.appointment_reference)
        : null,
    }));

    const totalUsd =
      Math.round(list.reduce((s, f) => s + f.amount_usd, 0) * 100) / 100;
    const appointmentCount = new Set(list.map((f) => f.appointment_id)).size;

    return {
      totalUsd,
      feeCount: list.length,
      appointmentCount,
      fees: list,
    };
  }

  buildEmail(candidate: OutstandingReminderCandidate, fees: Array<{
    payment_type: string;
    amount_usd: number;
    appointment_reference: string | null;
  }>) {
    const name =
      [candidate.firstName, candidate.lastName].filter(Boolean).join(" ").trim() ||
      "there";
    const amountLabel = formatMoneyAmount(candidate.totalUsd, candidate.currency);
    const feeLines = (fees || []).slice(0, 8).map((f) => {
      const label = feeTypeLabel(String(f.payment_type || ""));
      const ref = f.appointment_reference ? ` (${f.appointment_reference})` : "";
      return `${label}${ref}: ${formatMoneyAmount(Number(f.amount_usd) || 0, candidate.currency)}`;
    });

    const title = "Friendly reminder: outstanding salon dues";
    const paragraphs = [
      `This is a soft reminder that you have unpaid cancel / reschedule / missed fees at ${candidate.salonName}.`,
      `Outstanding balance: ${amountLabel} across ${candidate.appointmentCount} appointment${candidate.appointmentCount === 1 ? "" : "s"}.`,
      feeLines.length
        ? `Breakdown:\n${feeLines.join("\n")}`
        : "Please settle these dues at the salon or from My Appointments when convenient.",
      "Paying your outstanding dues keeps your booking privileges clear. You can pay at the salon desk anytime.",
      "If you already paid, thank you — you can ignore this message.",
    ];

    const themed = {
      preheader: `Outstanding dues of ${amountLabel} at ${candidate.salonName}`,
      title,
      greeting: `Hi ${name},`,
      paragraphs,
      highlight: {
        label: "Amount due",
        value: amountLabel,
        tone: "warning" as const,
      },
      details: [
        { label: "Branch", value: candidate.salonName },
        { label: "Open fees", value: `${candidate.feeCount}` },
        { label: "Appointments", value: `${candidate.appointmentCount}` },
      ],
      ctaNote:
        "Pay at the salon or from My Appointments — this is only a reminder, not a new charge.",
      footerNote: "Soft reminder for outstanding cash policy fees",
    };

    return {
      subject: `Reminder: ${amountLabel} outstanding at ${candidate.salonName}`,
      html: renderThemedEmailHtml(themed),
      text: themedEmailToText(themed),
    };
  }

  async sendOne(
    candidate: OutstandingReminderCandidate,
    opts: { dryRun?: boolean; localSendDate: string }
  ): Promise<OutstandingReminderDetail> {
    const email = normalizeEmail(candidate.email);
    if (!email) {
      return {
        userId: candidate.userId,
        salonId: candidate.salonId,
        email: "",
        totalUsd: candidate.totalUsd,
        status: "skipped_no_email",
      };
    }

    // Final accuracy gate — never email if dues were cleared since listing.
    const live = await this.verifyStillOutstanding(candidate.userId, candidate.salonId);
    if (live.totalUsd <= 0.009 || live.feeCount <= 0) {
      return {
        userId: candidate.userId,
        salonId: candidate.salonId,
        email,
        totalUsd: 0,
        status: "skipped_cleared",
      };
    }

    const refreshed: OutstandingReminderCandidate = {
      ...candidate,
      email,
      totalUsd: live.totalUsd,
      feeCount: live.feeCount,
      appointmentCount: live.appointmentCount,
    };

    if (opts.dryRun) {
      return {
        userId: refreshed.userId,
        salonId: refreshed.salonId,
        email,
        totalUsd: refreshed.totalUsd,
        status: "dry_run",
      };
    }

    const mailBody = this.buildEmail(refreshed, live.fees);
    try {
      const delivery = await this.mail.sendSafe({
        to: email,
        subject: mailBody.subject,
        text: mailBody.text,
        html: mailBody.html,
      });
      if (!delivery?.delivered) {
        return {
          userId: refreshed.userId,
          salonId: refreshed.salonId,
          email,
          totalUsd: refreshed.totalUsd,
          status: "failed",
          error: `mail_not_delivered:${delivery?.mode || "unknown"}`,
        };
      }
      await this.db("outstanding_dues_reminder_sends").insert({
        id: newId(),
        user_id: refreshed.userId,
        salon_id: refreshed.salonId,
        total_usd: refreshed.totalUsd,
        fee_count: refreshed.feeCount,
        appointment_count: refreshed.appointmentCount,
        local_send_date: opts.localSendDate,
        sent_at: this.db.fn.now(),
        meta: JSON.stringify({
          currency: refreshed.currency,
          timezone: refreshed.timezone,
          email,
          mailMode: delivery.mode,
        }),
      });
      return {
        userId: refreshed.userId,
        salonId: refreshed.salonId,
        email,
        totalUsd: refreshed.totalUsd,
        status: "sent",
      };
    } catch (err: any) {
      return {
        userId: refreshed.userId,
        salonId: refreshed.salonId,
        email,
        totalUsd: refreshed.totalUsd,
        status: "failed",
        error: String(err?.message || err),
      };
    }
  }

  async run(opts: OutstandingReminderRunOpts = {}): Promise<OutstandingReminderRunResult> {
    const now = opts.now || new Date();
    const result: OutstandingReminderRunResult = {
      checkedSalons: 0,
      dueSalons: 0,
      candidates: 0,
      sent: 0,
      wouldSend: 0,
      skippedNoEmail: 0,
      skippedCooldown: 0,
      skippedCleared: 0,
      failed: 0,
      dryRun: Boolean(opts.dryRun),
      details: [],
    };

    const salons = await this.listSalonsWithOutstanding(opts.salonId);
    result.checkedSalons = salons.length;
    const emailFilter = normalizeEmail(opts.userEmail);

    for (const salon of salons) {
      const tz = resolveSalonTimezone({
        timezone: (salon as any).timezone,
        currency: (salon as any).currency,
      });
      const window = this.isLocalSendWindow(tz, now);
      if (!opts.forceHour && !window.inWindow) continue;
      result.dueSalons += 1;

      let candidates = await this.listCandidatesForSalon({
        ...(salon as any),
        timezone: tz,
      });
      if (emailFilter) {
        candidates = candidates.filter((c) => normalizeEmail(c.email) === emailFilter);
      }
      result.candidates += candidates.length;
      if (!candidates.length) continue;

      const lastDates = opts.forceInterval
        ? new Map<string, string>()
        : await this.lastSendDatesByUser(
            String((salon as any).salon_id),
            candidates.map((c) => c.userId)
          );

      for (const candidate of candidates) {
        if (!normalizeEmail(candidate.email)) {
          result.skippedNoEmail += 1;
          result.details.push({
            userId: candidate.userId,
            salonId: candidate.salonId,
            email: "",
            totalUsd: candidate.totalUsd,
            status: "skipped_no_email",
          });
          continue;
        }

        if (!opts.forceInterval) {
          const lastDate = lastDates.get(candidate.userId) || null;
          if (!this.isPastCooldown(lastDate, window.localDate)) {
            result.skippedCooldown += 1;
            result.details.push({
              userId: candidate.userId,
              salonId: candidate.salonId,
              email: candidate.email,
              totalUsd: candidate.totalUsd,
              status: "skipped_cooldown",
            });
            continue;
          }
        }

        const detail = await this.sendOne(
          { ...candidate, timezone: tz },
          { dryRun: opts.dryRun, localSendDate: window.localDate }
        );
        result.details.push(detail);
        if (detail.status === "sent") result.sent += 1;
        else if (detail.status === "dry_run") result.wouldSend += 1;
        else if (detail.status === "skipped_cleared") result.skippedCleared += 1;
        else if (detail.status === "failed") result.failed += 1;
        else if (detail.status === "skipped_no_email") result.skippedNoEmail += 1;
      }
    }

    return result;
  }
}
