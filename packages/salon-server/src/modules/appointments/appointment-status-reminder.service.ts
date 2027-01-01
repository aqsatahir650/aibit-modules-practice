import type { Knex } from "knex";
import { newId } from "../../common/ids.js";
import { timeToMinutes, zonedNowParts } from "../../common/time.js";
import { resolveSalonTimezone } from "../../common/currency-timezone.js";
import {
  parseSalonBusinessHours,
  salonHoursWindowForDate,
} from "../../common/day-capacity.js";
import {
  renderThemedEmailHtml,
  themedEmailToText,
} from "../mail/theme.js";
import type { MailService } from "../mail/mail.service.js";

/** Reminder fires in a short window so a 5-min cron can catch open+30 / close−15. */
export const STATUS_REMINDER_CATCH_WINDOW_MINUTES = 12;
export const STATUS_REMINDER_AFTER_OPEN_OFFSET = 30;
export const STATUS_REMINDER_BEFORE_CLOSE_OFFSET = 15;

export type StatusReminderSlot = "after_open" | "before_close";

export type StatusReminderVisit = {
  appointmentId: string;
  appointmentRef: string;
  parentRef: string | null;
  appointmentDate: string;
  endTime: string;
  status: string;
  customerName: string;
};

export type StatusReminderRunOpts = {
  forceSlot?: StatusReminderSlot | null;
  forceWindow?: boolean;
  salonId?: string | null;
  dryRun?: boolean;
  now?: Date;
};

export type StatusReminderRunResult = {
  checkedSalons: number;
  dueSalons: number;
  sent: number;
  wouldSend: number;
  skippedClosed: number;
  skippedAlreadySent: number;
  skippedNoRecipients: number;
  failed: number;
  dryRun: boolean;
  details: Array<{
    salonId: string;
    salonName: string;
    slot: StatusReminderSlot;
    appointmentCount: number;
    status: "sent" | "dry_run" | "skipped_closed" | "skipped_sent" | "skipped_no_recipients" | "failed";
    error?: string;
  }>;
};

function normalizeEmail(value: unknown): string | null {
  const email = String(value || "")
    .trim()
    .toLowerCase();
  if (!email || !email.includes("@") || email.length > 254) return null;
  return email;
}

function uniqEmails(emails: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of emails) {
    const e = normalizeEmail(raw);
    if (!e || seen.has(e)) continue;
    seen.add(e);
    out.push(e);
  }
  return out;
}

function parseTimeToMinutes(raw: unknown): number | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  try {
    return timeToMinutes(s.length === 5 ? `${s}:00` : s);
  } catch {
    const m = s.match(/(\d{1,2}):(\d{2})/);
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }
}

function addMinutesClock(startHHmmss: string, add: number): string {
  const base = parseTimeToMinutes(startHHmmss) ?? 0;
  const total = Math.max(0, Math.min(24 * 60 - 1, base + add));
  const hh = String(Math.floor(total / 60)).padStart(2, "0");
  const mm = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}:00`;
}

function customerDisplayName(row: {
  first_name?: string | null;
  last_name?: string | null;
  walkin_contact?: unknown;
}): string {
  const first = String(row.first_name || "").trim();
  const last = String(row.last_name || "").trim();
  const full = `${first} ${last}`.trim();
  if (full) return full;
  let walkin = row.walkin_contact;
  if (typeof walkin === "string") {
    try {
      walkin = JSON.parse(walkin);
    } catch {
      walkin = null;
    }
  }
  if (walkin && typeof walkin === "object") {
    const w = walkin as Record<string, unknown>;
    const name = String(w.name || w.full_name || "").trim();
    if (name) return name;
    const wf = String(w.first_name || "").trim();
    const wl = String(w.last_name || "").trim();
    const wfull = `${wf} ${wl}`.trim();
    if (wfull) return wfull;
  }
  return "Customer";
}

/**
 * Branch/HQ reminders: appointments whose end time has passed and still need
 * Completed / Missed (confirmed|pending only). Remind-only — never auto-updates status.
 */
export class AppointmentStatusReminderService {
  constructor(
    private readonly db: Knex,
    private readonly mail: MailService
  ) {}

  async listActiveSalons(salonId?: string | null) {
    let q = this.db("salons")
      .whereNull("deleted_at")
      .select(
        "id",
        "name",
        "email",
        "timezone",
        "currency",
        "business_hours",
        "is_hq"
      );
    if (salonId) q = q.andWhere({ id: salonId });
    return q;
  }

  /** Resolve which reminder slot (if any) the salon is in right now. */
  resolveDueSlot(
    businessHoursRaw: unknown,
    timezone: string,
    now = new Date(),
    opts?: { forceSlot?: StatusReminderSlot | null; forceWindow?: boolean }
  ): {
    slot: StatusReminderSlot | null;
    localDate: string;
    localMinutes: number;
    openMinutes: number;
    closeMinutes: number;
    isClosed: boolean;
  } {
    const parts = zonedNowParts(timezone, now);
    const hours = parseSalonBusinessHours(businessHoursRaw);
    const win = salonHoursWindowForDate(hours, parts.dateIso);
    if (win.isClosed) {
      return {
        slot: null,
        localDate: parts.dateIso,
        localMinutes: parts.minutes,
        openMinutes: 0,
        closeMinutes: 0,
        isClosed: true,
      };
    }

    if (opts?.forceSlot) {
      return {
        slot: opts.forceSlot,
        localDate: parts.dateIso,
        localMinutes: parts.minutes,
        openMinutes: win.openMinutes,
        closeMinutes: win.closeMinutes,
        isClosed: false,
      };
    }

    if (opts?.forceWindow) {
      // Prefer after_open when forcing without a specific slot.
      return {
        slot: "after_open",
        localDate: parts.dateIso,
        localMinutes: parts.minutes,
        openMinutes: win.openMinutes,
        closeMinutes: win.closeMinutes,
        isClosed: false,
      };
    }

    const afterOpenTarget = win.openMinutes + STATUS_REMINDER_AFTER_OPEN_OFFSET;
    const beforeCloseTarget = win.closeMinutes - STATUS_REMINDER_BEFORE_CLOSE_OFFSET;
    const catchWin = STATUS_REMINDER_CATCH_WINDOW_MINUTES;

    const inAfterOpen =
      afterOpenTarget < win.closeMinutes &&
      parts.minutes >= afterOpenTarget &&
      parts.minutes < afterOpenTarget + catchWin;

    const inBeforeClose =
      beforeCloseTarget > win.openMinutes &&
      parts.minutes >= beforeCloseTarget &&
      parts.minutes < beforeCloseTarget + catchWin &&
      // Avoid double-fire when windows overlap on very short days.
      !(inAfterOpen && Math.abs(afterOpenTarget - beforeCloseTarget) < catchWin);

    let slot: StatusReminderSlot | null = null;
    if (inAfterOpen) slot = "after_open";
    else if (inBeforeClose) slot = "before_close";

    return {
      slot,
      localDate: parts.dateIso,
      localMinutes: parts.minutes,
      openMinutes: win.openMinutes,
      closeMinutes: win.closeMinutes,
      isClosed: false,
    };
  }

  async listNeedsStatusChangeForSalon(
    salonId: string,
    timezone: string,
    now = new Date()
  ): Promise<StatusReminderVisit[]> {
    const parts = zonedNowParts(timezone, now);
    const rows = await this.db("appointments as a")
      .leftJoin("main_bookings as mb", "mb.id", "a.main_id")
      .leftJoin("profiles as pr", "pr.id", "a.user_id")
      .where("a.salon_id", salonId)
      .whereIn("a.status", ["confirmed", "pending"])
      .where((b) => {
        b.where("a.is_payment_hold", 0).orWhereNull("a.is_payment_hold");
      })
      .where((b) => {
        // Candidate pool: prior calendar days, or today (end checked precisely in JS —
        // includes null end_time rows that must fall back to start+duration).
        b.where("a.appointment_date", "<", parts.dateIso).orWhere(
          "a.appointment_date",
          parts.dateIso
        );
      })
      .select(
        "a.id",
        "a.reference_id",
        "a.appointment_date",
        "a.start_time",
        "a.end_time",
        "a.duration_minutes",
        "a.status",
        "a.walkin_contact",
        "a.rescheduled_to_id",
        "a.cancellation_reason",
        "a.notes",
        "mb.reference_id as main_reference_id",
        "pr.first_name",
        "pr.last_name"
      )
      .orderBy("a.appointment_date", "asc")
      .orderBy("a.start_time", "asc");

    const out: StatusReminderVisit[] = [];
    for (const row of rows || []) {
      // Skip closed-for-reschedule sources (should already be cancelled, but be safe).
      if (row.rescheduled_to_id) continue;
      if (String(row.cancellation_reason || "").toLowerCase() === "rescheduled") continue;
      const notesLower = String(row.notes || "").toLowerCase();
      if (
        notesLower.includes("[closed_for_reschedule]") ||
        notesLower.includes("[reschedule_fee_paid")
      ) {
        continue;
      }

      let endTime = String(row.end_time || "").trim();
      if (!endTime && row.start_time) {
        const dur = Number(row.duration_minutes) || 0;
        endTime = addMinutesClock(String(row.start_time), dur > 0 ? dur : 60);
      }
      if (!endTime) continue;

      // End-time gate (salon-local): only include visits that have actually ended.
      const endMins = parseTimeToMinutes(endTime);
      const date = String(row.appointment_date || "").slice(0, 10);
      if (!date || endMins == null) continue;
      if (date > parts.dateIso) continue;
      if (date === parts.dateIso && endMins > parts.minutes) continue;

      out.push({
        appointmentId: String(row.id),
        appointmentRef: String(row.reference_id || row.id).trim() || String(row.id),
        parentRef: row.main_reference_id ? String(row.main_reference_id).trim() : null,
        appointmentDate: date,
        endTime,
        status: String(row.status || "confirmed"),
        customerName: customerDisplayName(row),
      });
    }
    return out;
  }

  async resolveBranchAdminEmails(salonId: string): Promise<string[]> {
    const adminRows = await this.db("admins as a")
      .join("users as u", "u.id", "a.user_id")
      .where("a.salon_id", salonId)
      .andWhere("a.is_active", 1)
      .select("u.email");
    const salon = await this.db("salons").where({ id: salonId }).select("email").first();
    return uniqEmails([
      ...((adminRows || []).map((r: any) => r.email) as string[]),
      salon?.email,
    ]);
  }

  async resolveHqAdminEmails(): Promise<string[]> {
    const superAdmins = await this.db("admins as a")
      .join("users as u", "u.id", "a.user_id")
      .where("a.admin_type", "super_admin")
      .andWhere("a.is_active", 1)
      .select("u.email");

    const hqSalons = await this.db("salons")
      .where({ is_hq: 1 })
      .whereNull("deleted_at")
      .select("id", "email");

    const hqSalonIds = (hqSalons || []).map((s) => String(s.id));
    let hqBranchAdmins: Array<{ email?: string | null }> = [];
    if (hqSalonIds.length) {
      hqBranchAdmins = await this.db("admins as a")
        .join("users as u", "u.id", "a.user_id")
        .whereIn("a.salon_id", hqSalonIds)
        .andWhere("a.is_active", 1)
        .select("u.email");
    }

    return uniqEmails([
      ...((superAdmins || []).map((r: any) => r.email) as string[]),
      ...((hqBranchAdmins || []).map((r: any) => r.email) as string[]),
      ...((hqSalons || []).map((s: any) => s.email) as string[]),
    ]);
  }

  buildEmail(input: {
    salonName: string;
    isHqSalon: boolean;
    slot: StatusReminderSlot;
    localDate: string;
    visits: StatusReminderVisit[];
    audience: "branch" | "hq";
  }): { subject: string; html: string; text: string } {
    const slotLabel =
      input.slot === "after_open"
        ? "Morning reminder (30 min after open)"
        : "Evening reminder (15 min before close)";
    const count = input.visits.length;
    const branchLabel = input.salonName;

    const subject =
      count === 0
        ? `[${branchLabel}] No appointments need status change`
        : `[${branchLabel}] ${count} appointment${count === 1 ? "" : "s"} need Completed / Missed`;

    const idLines =
      count === 0
        ? []
        : input.visits.map((v, i) => {
            const parent = v.parentRef ? ` · ${v.parentRef}` : "";
            return `${i + 1}. ${v.appointmentRef}${parent} · ${v.appointmentDate} · ${v.customerName}`;
          });

    const paragraphs =
      count === 0
        ? [
            `This is your ${slotLabel.toLowerCase()} for ${branchLabel}.`,
            "No Appointment with status needs to be changed.",
            "All ended appointments for this branch already have a final status (Completed, Missed, or Cancelled).",
          ]
        : [
            `This is your ${slotLabel.toLowerCase()} for ${branchLabel}.`,
            `${count} appointment${count === 1 ? "" : "s"} ended and still need a status of Completed or Missed.`,
            "Please update these in Admin → Appointments (Needs status change):",
            idLines.join("\n"),
            "This is a reminder only — statuses are not changed automatically.",
          ];

    const themed = {
      preheader:
        count === 0
          ? `No status updates needed at ${branchLabel}`
          : `${count} appointment(s) need Completed/Missed at ${branchLabel}`,
      title:
        count === 0
          ? "No appointments need status change"
          : "Appointments need Completed or Missed",
      greeting: input.audience === "hq" ? "Hi HQ Admin," : "Hi Admin,",
      paragraphs,
      highlight: {
        label: count === 0 ? "Status" : "Action needed",
        value:
          count === 0
            ? "All clear"
            : `${count} visit${count === 1 ? "" : "s"} awaiting Completed / Missed`,
        tone: (count === 0 ? "success" : "warning") as "success" | "warning",
      },
      details: [
        { label: "Branch", value: branchLabel },
        { label: "Reminder", value: slotLabel },
        { label: "Local date", value: input.localDate },
        ...(input.audience === "hq"
          ? [{ label: "Audience", value: input.isHqSalon ? "HQ salon" : "Branch report for HQ" }]
          : []),
      ],
      ctaNote:
        "Open Admin → Appointments → Needs status change to review and update each visit.",
      footerNote: "Appointment status reminder (remind only)",
    };

    return {
      subject,
      html: renderThemedEmailHtml(themed),
      text: themedEmailToText(themed),
    };
  }

  private async alreadySent(
    salonId: string,
    slot: StatusReminderSlot,
    localSendDate: string
  ): Promise<boolean> {
    const row = await this.db("appointment_status_reminder_sends")
      .where({
        salon_id: salonId,
        slot,
        local_send_date: localSendDate,
      })
      .first();
    return Boolean(row);
  }

  private async recordSend(input: {
    salonId: string;
    slot: StatusReminderSlot;
    localSendDate: string;
    appointmentCount: number;
    meta: Record<string, unknown>;
  }) {
    await this.db("appointment_status_reminder_sends").insert({
      id: newId(),
      salon_id: input.salonId,
      slot: input.slot,
      local_send_date: input.localSendDate,
      appointment_count: input.appointmentCount,
      sent_at: this.db.fn.now(),
      meta: JSON.stringify(input.meta),
    });
  }

  async run(opts: StatusReminderRunOpts = {}): Promise<StatusReminderRunResult> {
    const now = opts.now || new Date();
    const result: StatusReminderRunResult = {
      checkedSalons: 0,
      dueSalons: 0,
      sent: 0,
      wouldSend: 0,
      skippedClosed: 0,
      skippedAlreadySent: 0,
      skippedNoRecipients: 0,
      failed: 0,
      dryRun: Boolean(opts.dryRun),
      details: [],
    };

    const salons = await this.listActiveSalons(opts.salonId);
    result.checkedSalons = salons.length;
    const hqEmails = await this.resolveHqAdminEmails();

    for (const salon of salons) {
      const salonId = String(salon.id);
      const salonName = String(salon.name || "Salon");
      const isHqSalon = Boolean(Number((salon as any).is_hq) === 1);
      const tz = resolveSalonTimezone({
        timezone: (salon as any).timezone,
        currency: (salon as any).currency,
      });

      const due = this.resolveDueSlot((salon as any).business_hours, tz, now, {
        forceSlot: opts.forceSlot,
        forceWindow: opts.forceWindow,
      });

      if (due.isClosed) {
        result.skippedClosed += 1;
        result.details.push({
          salonId,
          salonName,
          slot: "after_open",
          appointmentCount: 0,
          status: "skipped_closed",
        });
        continue;
      }
      if (!due.slot) continue;

      result.dueSalons += 1;
      const slot = due.slot;

      if (!opts.forceWindow && !opts.forceSlot) {
        const sent = await this.alreadySent(salonId, slot, due.localDate);
        if (sent) {
          result.skippedAlreadySent += 1;
          result.details.push({
            salonId,
            salonName,
            slot,
            appointmentCount: 0,
            status: "skipped_sent",
          });
          continue;
        }
      }

      const visits = await this.listNeedsStatusChangeForSalon(salonId, tz, now);
      const branchEmails = await this.resolveBranchAdminEmails(salonId);

      // Branch admins get their branch email; HQ always gets a copy (with branch name).
      // When the salon itself is HQ, branch + HQ lists overlap — send once to the union.
      const branchTo = branchEmails;
      const hqTo = hqEmails.filter((e) => !branchTo.includes(e));

      if (!branchTo.length && !hqTo.length) {
        result.skippedNoRecipients += 1;
        result.details.push({
          salonId,
          salonName,
          slot,
          appointmentCount: visits.length,
          status: "skipped_no_recipients",
        });
        continue;
      }

      if (opts.dryRun) {
        result.wouldSend += 1;
        result.details.push({
          salonId,
          salonName,
          slot,
          appointmentCount: visits.length,
          status: "dry_run",
        });
        continue;
      }

      try {
        const deliveries: Array<{
          audience: string;
          mode?: string;
          delivered: boolean;
          error?: string;
        }> = [];

        if (branchTo.length) {
          const mailBody = this.buildEmail({
            salonName,
            isHqSalon,
            slot,
            localDate: due.localDate,
            visits,
            audience: isHqSalon ? "hq" : "branch",
          });
          const delivery = await this.mail.sendSafe({
            to: branchTo[0],
            cc: branchTo.slice(1),
            subject: mailBody.subject,
            text: mailBody.text,
            html: mailBody.html,
          });
          deliveries.push({
            audience: "branch",
            mode: delivery?.mode,
            delivered: Boolean(delivery?.delivered),
            error: delivery?.delivered
              ? undefined
              : `branch_mail_failed:${delivery?.mode || "unknown"}`,
          });
        }

        if (hqTo.length) {
          const mailBody = this.buildEmail({
            salonName,
            isHqSalon,
            slot,
            localDate: due.localDate,
            visits,
            audience: "hq",
          });
          const delivery = await this.mail.sendSafe({
            to: hqTo[0],
            cc: hqTo.slice(1),
            subject: mailBody.subject,
            text: mailBody.text,
            html: mailBody.html,
          });
          deliveries.push({
            audience: "hq",
            mode: delivery?.mode,
            delivered: Boolean(delivery?.delivered),
            error: delivery?.delivered
              ? undefined
              : `hq_mail_failed:${delivery?.mode || "unknown"}`,
          });
        }

        const anyDelivered = deliveries.some((d) => d.delivered);
        const allDelivered =
          deliveries.length > 0 && deliveries.every((d) => d.delivered);

        // Record after any successful delivery so a partial HQ failure cannot
        // re-spam the branch on the next cron tick.
        if (anyDelivered) {
          await this.recordSend({
            salonId,
            slot,
            localSendDate: due.localDate,
            appointmentCount: visits.length,
            meta: {
              salonName,
              isHqSalon,
              timezone: tz,
              branchRecipients: branchTo,
              hqRecipients: hqTo,
              appointmentRefs: visits.map((v) => ({
                apt: v.appointmentRef,
                parent: v.parentRef,
              })),
              deliveries,
              partialFailure: !allDelivered,
            },
          });
        }

        if (!anyDelivered) {
          throw new Error(
            deliveries.map((d) => d.error || `${d.audience}_failed`).join(";") ||
              "mail_not_delivered"
          );
        }

        if (!allDelivered) {
          console.warn(
            "[appointment-status-reminder] partial delivery",
            JSON.stringify({ salonId, slot, deliveries })
          );
        }

        result.sent += 1;
        result.details.push({
          salonId,
          salonName,
          slot,
          appointmentCount: visits.length,
          status: "sent",
          error: allDelivered
            ? undefined
            : deliveries
                .filter((d) => !d.delivered)
                .map((d) => d.error || d.audience)
                .join(";"),
        });
      } catch (err: any) {
        result.failed += 1;
        result.details.push({
          salonId,
          salonName,
          slot,
          appointmentCount: visits.length,
          status: "failed",
          error: String(err?.message || err),
        });
      }
    }

    return result;
  }
}
