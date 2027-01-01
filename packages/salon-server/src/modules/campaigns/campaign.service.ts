import type { Knex } from "knex";
import { errors } from "../../common/errors/app-error.js";
import { newId } from "../../common/ids.js";
import type { MailService } from "../mail/mail.service.js";
import type { NotificationService } from "../notifications/notification.service.js";
import {
  buildPromoEmailContent,
  htmlToPlainText,
  normalizeEmailCustomization,
  parseStoredEmailCustomization,
  validateCampaignMessage,
  type EmailCustomization,
} from "./promo-email.js";

export type CampaignChannel = "email" | "whatsapp" | "sms" | "in_app";
export type CampaignAction = "draft" | "schedule" | "blast";

const LIVE_CHANNELS = new Set<CampaignChannel>(["email", "in_app"]);

function normalizeChannel(raw: string): CampaignChannel {
  const v = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (v === "email") return "email";
  if (v === "whatsapp") return "whatsapp";
  if (v === "sms") return "sms";
  if (v === "in_app" || v === "inapp" || v === "in-app") return "in_app";
  throw errors.validation("Channel must be Email, WhatsApp, SMS, or In-app");
}

const PROFILE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseCustomerIds(ids: unknown): string[] {
  const list = Array.isArray(ids) ? ids : [];
  const out = new Set<string>();
  for (const raw of list) {
    const s = String(raw || "").trim();
    if (!s) continue;
    // Walk-in / synthetic Insights keys (w:…, appt:…) are not profiles — skip.
    if (/^(w|appt):/i.test(s)) continue;
    const id = s.replace(/^(p|u):/i, "");
    if (id && PROFILE_UUID_RE.test(id)) out.add(id);
  }
  return [...out];
}

function assertLiveChannelForDelivery(channel: CampaignChannel, action: CampaignAction) {
  if (LIVE_CHANNELS.has(channel)) return;
  const label = channel === "whatsapp" ? "WhatsApp" : channel === "sms" ? "SMS" : channel;
  if (action === "blast" || action === "schedule") {
    throw errors.validation(
      `${label} delivery is not connected yet. Switch the channel to Email or In-app to ${
        action === "blast" ? "blast" : "schedule"
      }, or save as a draft only.`,
    );
  }
}

type CampaignWriteInput = {
  actorUserId: string;
  salonId?: string | null;
  action: CampaignAction;
  channel: string;
  message: string;
  title?: string;
  audienceKey?: string;
  customerIds: unknown;
  discountPercent?: number;
  expectedResponseRate?: number;
  predictedRevenue?: number;
  scheduledAt?: string | null;
  emailCustomization?: unknown;
};

function resolveMessageAndEmail(channel: CampaignChannel, input: CampaignWriteInput): {
  message: string;
  emailCustomization: EmailCustomization | null;
  title: string;
} {
  const emailCustomization = normalizeEmailCustomization(channel, input.emailCustomization);
  let message = String(input.message || "").trim();
  if (emailCustomization) {
    // Prefer rich-body plain text as the stored fallback / in-app-compatible copy.
    const fromHtml = htmlToPlainText(emailCustomization.htmlBody);
    if (fromHtml) message = fromHtml;
  }
  message = validateCampaignMessage(channel, message);
  const title =
    String(input.title || emailCustomization?.subject || message)
      .trim()
      .slice(0, 120) || "Campaign";
  return { message, emailCustomization, title };
}

export class CampaignService {
  constructor(
    private readonly db: Knex,
    private readonly mail: MailService,
    private readonly notifications: NotificationService,
  ) {}

  async list(salonId: string | null) {
    let q = this.db("insight_campaigns").orderBy("created_at", "desc").limit(100);
    if (salonId) q = q.where((b) => b.where({ salon_id: salonId }).orWhereNull("salon_id"));
    const rows = await q;
    return rows.map((row) => this.present(row));
  }

  async get(
    id: string,
    salonId?: string | null,
    actor?: { adminType?: string | null; salonId?: string | null },
  ) {
    const row = await this.db("insight_campaigns").where({ id }).first();
    if (!row) throw errors.notFound("Campaign not found");
    if (actor?.adminType !== "super_admin") {
      const scoped = salonId || actor?.salonId;
      if (row.salon_id && scoped && String(row.salon_id) !== String(scoped)) {
        throw errors.forbidden("Cross-branch access denied");
      }
    }
    const recipients = await this.db("insight_campaign_recipients")
      .where({ campaign_id: id })
      .orderBy("created_at", "asc");
    return { ...this.present(row), recipients };
  }

  /**
   * Update an existing draft/scheduled campaign, then optionally schedule or blast.
   * Does not create a second campaign row — keeps Saved Promotions editable in place.
   */
  async update(id: string, input: CampaignWriteInput) {
    const existing = await this.db("insight_campaigns").where({ id }).first();
    if (!existing) throw errors.notFound("Campaign not found");
    const priorStatus = String(existing.status || "").toLowerCase();
    if (priorStatus !== "draft" && priorStatus !== "scheduled") {
      throw errors.validation("Only draft or scheduled campaigns can be edited or sent");
    }

    const action = input.action;
    const channel = normalizeChannel(input.channel);
    const { message, emailCustomization, title } = resolveMessageAndEmail(channel, input);

    const customerIds = parseCustomerIds(input.customerIds);
    if (!customerIds.length) throw errors.validation("Select an audience with at least one customer");

    let scheduledAt: Date | null = null;
    if (action === "schedule") {
      const raw = String(input.scheduledAt || "").trim();
      if (!raw) throw errors.validation("Choose a date and time to schedule the campaign");
      scheduledAt = new Date(raw);
      if (Number.isNaN(scheduledAt.getTime())) throw errors.validation("Invalid schedule date/time");
      if (scheduledAt.getTime() < Date.now() - 60_000) {
        throw errors.validation("Schedule time must be in the future");
      }
    }

    assertLiveChannelForDelivery(channel, action);

    const profiles = await this.db("profiles")
      .whereIn("id", customerIds)
      .select("id", "email", "first_name", "last_name", "role", "account_status");

    const byId = new Map(profiles.map((p) => [String(p.id), p]));
    const recipients = customerIds.map((cid) => {
      const p = byId.get(cid);
      const email = p?.email ? String(p.email).trim().toLowerCase() : null;
      const name = `${p?.first_name || ""} ${p?.last_name || ""}`.trim() || null;
      return { userId: cid, email, displayName: name, exists: Boolean(p) };
    });
    const linkedRecipients = recipients.filter((r) => r.exists);
    if (!linkedRecipients.length) {
      throw errors.validation(
        "None of the selected customers have a linked profile for delivery. Pick an audience with account-linked customers.",
      );
    }

    const status =
      action === "draft" ? "draft" : action === "schedule" ? "scheduled" : "sending";

    await this.db.transaction(async (trx) => {
      await trx("insight_campaigns").where({ id }).update({
        salon_id: input.salonId || existing.salon_id || null,
        title: title.slice(0, 120),
        message,
        email_customization: emailCustomization ? JSON.stringify(emailCustomization) : null,
        channel,
        audience_key: String(input.audienceKey || existing.audience_key || "all").slice(0, 32),
        discount_percent: Number(input.discountPercent) || 0,
        expected_response_rate: Number(input.expectedResponseRate) || 0,
        status,
        scheduled_at: action === "schedule" ? scheduledAt : action === "draft" ? null : existing.scheduled_at,
        predicted_revenue: Number(input.predictedRevenue) || 0,
        audience_count: linkedRecipients.length,
        last_error: null,
        updated_at: trx.fn.now(),
      });
      await trx("insight_campaign_recipients").where({ campaign_id: id }).del();
      await trx("insight_campaign_recipients").insert(
        linkedRecipients.map((r) => ({
          id: newId(),
          campaign_id: id,
          user_id: r.userId,
          email: r.email,
          display_name: r.displayName,
          status: "pending",
        })),
      );
    });

    if (action === "blast") {
      return this.deliverCampaign(id);
    }

    const row = await this.db("insight_campaigns").where({ id }).first();
    return {
      ...this.present(row),
      delivery: null,
      note: action === "schedule" ? "Campaign updated and scheduled." : "Draft updated.",
    };
  }

  /**
   * Create draft / schedule / blast.
   * Live delivery today: Email (SMTP) and In-app notifications.
   * WhatsApp / SMS can be drafted only until a gateway is connected.
   */
  async create(input: CampaignWriteInput) {
    const action = input.action;
    const channel = normalizeChannel(input.channel);
    const { message, emailCustomization, title } = resolveMessageAndEmail(channel, input);

    const customerIds = parseCustomerIds(input.customerIds);
    if (!customerIds.length) throw errors.validation("Select an audience with at least one customer");

    let scheduledAt: Date | null = null;
    if (action === "schedule") {
      const raw = String(input.scheduledAt || "").trim();
      if (!raw) throw errors.validation("Choose a date and time to schedule the campaign");
      scheduledAt = new Date(raw);
      if (Number.isNaN(scheduledAt.getTime())) throw errors.validation("Invalid schedule date/time");
      if (scheduledAt.getTime() < Date.now() - 60_000) {
        throw errors.validation("Schedule time must be in the future");
      }
    }

    assertLiveChannelForDelivery(channel, action);

    const profiles = await this.db("profiles")
      .whereIn("id", customerIds)
      .select("id", "email", "first_name", "last_name", "role", "account_status");

    const byId = new Map(profiles.map((p) => [String(p.id), p]));
    const recipients = customerIds.map((cid) => {
      const p = byId.get(cid);
      const email = p?.email ? String(p.email).trim().toLowerCase() : null;
      const name = `${p?.first_name || ""} ${p?.last_name || ""}`.trim() || null;
      return { userId: cid, email, displayName: name, exists: Boolean(p) };
    });
    const linkedRecipients = recipients.filter((r) => r.exists);
    if (!linkedRecipients.length) {
      throw errors.validation(
        "None of the selected customers have a linked profile for delivery. Pick an audience with account-linked customers.",
      );
    }

    const id = newId();
    const status =
      action === "draft" ? "draft" : action === "schedule" ? "scheduled" : "sending";

    await this.db.transaction(async (trx) => {
      await trx("insight_campaigns").insert({
        id,
        salon_id: input.salonId || null,
        created_by: input.actorUserId,
        title: title.slice(0, 120),
        message,
        email_customization: emailCustomization ? JSON.stringify(emailCustomization) : null,
        channel,
        audience_key: String(input.audienceKey || "all").slice(0, 32),
        discount_percent: Number(input.discountPercent) || 0,
        expected_response_rate: Number(input.expectedResponseRate) || 0,
        status,
        scheduled_at: scheduledAt,
        predicted_revenue: Number(input.predictedRevenue) || 0,
        audience_count: linkedRecipients.length,
      });
      await trx("insight_campaign_recipients").insert(
        linkedRecipients.map((r) => ({
          id: newId(),
          campaign_id: id,
          user_id: r.userId,
          email: r.email,
          display_name: r.displayName,
          status: "pending",
        })),
      );
    });

    if (action === "blast") {
      return this.deliverCampaign(id);
    }

    const row = await this.db("insight_campaigns").where({ id }).first();
    return {
      ...this.present(row),
      delivery: null,
      note:
        action === "schedule"
          ? "Campaign scheduled. It will send automatically at the chosen time."
          : "Draft saved.",
    };
  }

  /** Cancel a scheduled (or still-draft) campaign — status already allowed by schema. */
  async cancel(id: string) {
    const existing = await this.db("insight_campaigns").where({ id }).first();
    if (!existing) throw errors.notFound("Campaign not found");
    const priorStatus = String(existing.status || "").toLowerCase();
    if (priorStatus !== "scheduled" && priorStatus !== "draft") {
      throw errors.validation("Only draft or scheduled campaigns can be cancelled");
    }
    await this.db("insight_campaigns").where({ id }).update({
      status: "cancelled",
      scheduled_at: null,
      last_error: priorStatus === "scheduled" ? "Cancelled before send" : null,
      updated_at: this.db.fn.now(),
    });
    const row = await this.db("insight_campaigns").where({ id }).first();
    return { ...this.present(row), delivery: null, note: "Campaign cancelled." };
  }

  async processDue(limit = 20) {
    const due = await this.db("insight_campaigns")
      .where({ status: "scheduled" })
      .whereNotNull("scheduled_at")
      .where("scheduled_at", "<=", this.db.fn.now())
      .orderBy("scheduled_at", "asc")
      .limit(limit);

    const results = [];
    for (const row of due) {
      const channel = String(row.channel) as CampaignChannel;
      if (!LIVE_CHANNELS.has(channel)) {
        await this.db("insight_campaigns").where({ id: row.id }).update({
          status: "failed",
          last_error: `${channel} gateway is not connected`,
          updated_at: this.db.fn.now(),
        });
        results.push({ id: row.id, status: "failed", reason: "channel_unavailable" });
        continue;
      }
      results.push(await this.deliverCampaign(String(row.id)));
    }
    return { processed: results.length, results };
  }

  private async deliverCampaign(campaignId: string) {
    const campaign = await this.db("insight_campaigns").where({ id: campaignId }).first();
    if (!campaign) throw errors.notFound("Campaign not found");

    const channel = String(campaign.channel) as CampaignChannel;
    if (!LIVE_CHANNELS.has(channel)) {
      throw errors.validation("This channel cannot be delivered yet");
    }

    await this.db("insight_campaigns").where({ id: campaignId }).update({
      status: "sending",
      last_error: null,
      updated_at: this.db.fn.now(),
    });

    const recipients = await this.db("insight_campaign_recipients").where({
      campaign_id: campaignId,
      status: "pending",
    });

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    const fallbackSubject = campaign.title || "An offer from the salon";
    const body = String(campaign.message || "");
    const emailCustomization = parseStoredEmailCustomization(campaign.email_customization);

    for (const recip of recipients) {
      try {
        if (channel === "email") {
          const to = String(recip.email || "").trim();
          if (!to || !to.includes("@")) {
            await this.db("insight_campaign_recipients").where({ id: recip.id }).update({
              status: "skipped",
              error: "No email on file",
            });
            skipped += 1;
            continue;
          }
          const displayName = String(recip.display_name || "").trim();
          const firstName = displayName.split(/\s+/)[0] || "";
          const mailContent = emailCustomization
            ? buildPromoEmailContent({
                customization: emailCustomization,
                messageFallback: body,
                discountPercent: Number(campaign.discount_percent) || 0,
                firstName,
                fullName: displayName,
              })
            : {
                subject: String(fallbackSubject),
                text: body,
                html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#1f2937;line-height:1.5">
              <p>${escapeHtml(body).replace(/\n/g, "<br/>")}</p>
              <p style="margin-top:24px;font-size:12px;color:#6b7280">${escapeHtml(String(campaign.title || "Salon"))}</p>
            </div>`,
              };
          const result = await this.mail.sendSafe({
            to,
            subject: mailContent.subject,
            text: mailContent.text,
            html: mailContent.html,
          });
          if (!result.delivered && result.mode === "failed") {
            throw new Error("SMTP send failed");
          }
          // console/demo still count as attempted for ops visibility; real SMTP marks clean sent
          const recipientNote =
            result.mode === "console"
              ? "Logged to console (SMTP not configured)"
              : result.mode === "demo"
                ? "Simulated delivery (seed demo address)"
                : null;
          await this.db("insight_campaign_recipients").where({ id: recip.id }).update({
            status: "sent",
            sent_at: this.db.fn.now(),
            error: recipientNote,
          });
          sent += 1;
        } else {
          // in_app — unchanged plain notification path
          if (!recip.user_id) {
            await this.db("insight_campaign_recipients").where({ id: recip.id }).update({
              status: "skipped",
              error: "No user account",
            });
            skipped += 1;
            continue;
          }
          await this.notifications.createCustomer({
            userId: String(recip.user_id),
            title: String(fallbackSubject),
            body,
            type: "promotion_campaign",
            relatedId: campaignId,
            salonId: campaign.salon_id ? String(campaign.salon_id) : null,
          });
          await this.db("insight_campaign_recipients").where({ id: recip.id }).update({
            status: "sent",
            sent_at: this.db.fn.now(),
          });
          sent += 1;
        }
      } catch (err) {
        failed += 1;
        await this.db("insight_campaign_recipients").where({ id: recip.id }).update({
          status: "failed",
          error: err instanceof Error ? err.message.slice(0, 500) : "Send failed",
        });
      }
    }

    const finalStatus = failed > 0 && sent === 0 ? "failed" : "sent";
    await this.db("insight_campaigns").where({ id: campaignId }).update({
      status: finalStatus,
      sent_at: this.db.fn.now(),
      sent_count: sent,
      failed_count: failed,
      skipped_count: skipped,
      last_error: failed > 0 ? `${failed} recipient(s) failed` : null,
      updated_at: this.db.fn.now(),
    });

    const row = await this.db("insight_campaigns").where({ id: campaignId }).first();
    return {
      ...this.present(row),
      delivery: { sent, failed, skipped, channel },
      note:
        sent > 0
          ? `Delivered to ${sent} recipient(s)${failed ? `, ${failed} failed` : ""}${skipped ? `, ${skipped} skipped` : ""}.`
          : failed
            ? "No messages delivered — check recipient emails / SMTP."
            : "No eligible recipients to deliver to.",
    };
  }

  private present(row: Record<string, unknown> | undefined) {
    if (!row) return null;
    return {
      id: row.id,
      salonId: row.salon_id ?? null,
      title: row.title,
      message: row.message,
      emailCustomization: parseStoredEmailCustomization(row.email_customization),
      channel: row.channel,
      audienceKey: row.audience_key,
      discountPercent: Number(row.discount_percent) || 0,
      expectedResponseRate: Number(row.expected_response_rate) || 0,
      status: row.status,
      scheduledAt: row.scheduled_at ?? null,
      sentAt: row.sent_at ?? null,
      predictedRevenue: Number(row.predicted_revenue) || 0,
      audienceCount: Number(row.audience_count) || 0,
      sentCount: Number(row.sent_count) || 0,
      failedCount: Number(row.failed_count) || 0,
      skippedCount: Number(row.skipped_count) || 0,
      lastError: row.last_error ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
