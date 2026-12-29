import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { errors } from "../../common/errors/app-error.js";
import { env } from "../../config/env.js";
import { brandName } from "./brand.js";

export type MailAttachment = {
  filename: string;
  content: Buffer | string;
  contentType?: string;
};

export type MailMessage = {
  to: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  subject: string;
  text: string;
  html?: string;
  attachments?: MailAttachment[];
};

export type MailSendResult = {
  delivered: boolean;
  mode: "smtp" | "console" | "demo" | "failed";
};

/** Seed / QA mailbox domain — not routable on public SMTP. */
const SEED_DEMO_EMAIL_HOST = "timeless.demo";

function stripEnvQuotes(value: string): string {
  const v = String(value || "").trim();
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    return v.slice(1, -1);
  }
  return v;
}

function asAddressList(value: string | string[] | undefined): string[] {
  if (!value) return [];
  const raw = Array.isArray(value) ? value : [value];
  return raw.map((v) => String(v || "").trim()).filter(Boolean);
}

function extractEmailHost(address: string): string {
  const raw = String(address || "").trim().toLowerCase();
  const angle = raw.match(/<([^>]+)>/);
  const email = (angle ? angle[1] : raw).trim();
  const at = email.lastIndexOf("@");
  if (at < 0) return "";
  return email.slice(at + 1).replace(/[>\s]+$/g, "");
}

/** True for seeded demo credentials (e.g. customer40@timeless.demo). */
export function isSeedDemoEmailAddress(address: string): boolean {
  return extractEmailHost(address) === SEED_DEMO_EMAIL_HOST;
}

function partitionSeedDemoAddresses(addresses: string[]): {
  deliverable: string[];
  demo: string[];
} {
  const deliverable: string[] = [];
  const demo: string[] = [];
  for (const addr of addresses) {
    if (isSeedDemoEmailAddress(addr)) demo.push(addr);
    else deliverable.push(addr);
  }
  return { deliverable, demo };
}

function listOrUndefined(addresses: string[]): string | string[] | undefined {
  if (addresses.length === 0) return undefined;
  if (addresses.length === 1) return addresses[0];
  return addresses;
}

/** Human-readable duration for email copy (e.g. 86400 → "24 hours"). */
export function formatDurationSeconds(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec} second${sec === 1 ? "" : "s"}`;
  const minutes = Math.floor(sec / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48 && hours * 3600 === sec) {
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  if (hours < 48) {
    const remMin = minutes % 60;
    if (remMin === 0) return `${hours} hour${hours === 1 ? "" : "s"}`;
    return `${hours} hour${hours === 1 ? "" : "s"} ${remMin} minute${remMin === 1 ? "" : "s"}`;
  }
  const days = Math.floor(hours / 24);
  if (days * 86_400 === sec) return `${days} day${days === 1 ? "" : "s"}`;
  return `${days} day${days === 1 ? "" : "s"}`;
}

/**
 * SMTP mail delivery via Nodemailer.
 * When SMTP is not configured, falls back to console logging (dev).
 */
export class MailService {
  private transporter: Transporter | null = null;

  constructor() {
    const host = stripEnvQuotes(env.SMTP_HOST);
    const user = stripEnvQuotes(env.SMTP_USER);
    const pass = stripEnvQuotes(env.SMTP_PASS);

    if (!host || !user || !pass) {
      console.warn(
        "[mail] SMTP not fully configured (SMTP_HOST / SMTP_USER / SMTP_PASS). Auth emails will log to console only.",
      );
      return;
    }

    const port = Number(env.SMTP_PORT) || 465;
    const secure = port === 465 || port === 565;

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      tls: {
        // Allow self-signed / cPanel certs in non-production.
        rejectUnauthorized: env.NODE_ENV === "production",
      },
    });

    console.info(`[mail] SMTP ready host=${host} port=${port} secure=${secure} user=${user}`);
  }

  get isConfigured(): boolean {
    return Boolean(this.transporter);
  }

  get minIntervalMs(): number {
    return Math.max(0, env.SMTP_MIN_INTERVAL_SECONDS) * 1000;
  }

  async send(message: MailMessage): Promise<MailSendResult> {
    const fromEmail = stripEnvQuotes(env.SMTP_FROM_EMAIL || env.SMTP_USER);
    const from = `"${brandName()}" <${fromEmail}>`;

    const toParts = partitionSeedDemoAddresses(asAddressList(message.to));
    const ccParts = partitionSeedDemoAddresses(asAddressList(message.cc));
    const bccParts = partitionSeedDemoAddresses(asAddressList(message.bcc));
    const demoRecipients = [...toParts.demo, ...ccParts.demo, ...bccParts.demo];
    const hasDeliverable =
      toParts.deliverable.length > 0 ||
      ccParts.deliverable.length > 0 ||
      bccParts.deliverable.length > 0;

    // Seed demo mailboxes are intentionally non-routable. Never hand them to
    // real SMTP — that hard-fails campaigns / reminders while real addresses
    // continue through the normal path unchanged.
    if (demoRecipients.length > 0) {
      console.info("[mail:demo]", {
        from,
        demo: demoRecipients,
        subject: message.subject,
        skippedSmtp: true,
        deliverableKept: hasDeliverable,
      });
    }

    if (!hasDeliverable) {
      if (demoRecipients.length > 0) {
        return { delivered: true, mode: "demo" };
      }
      if (!this.transporter) {
        console.info("[mail:console]", {
          from,
          to: message.to,
          cc: message.cc,
          bcc: message.bcc,
          subject: message.subject,
          text: message.text,
          hasHtml: Boolean(message.html),
          attachments: (message.attachments || []).map((a) => a.filename),
        });
        return { delivered: false, mode: "console" };
      }
      console.info("[mail:console]", {
        from,
        to: message.to,
        subject: message.subject,
        reason: "no_recipients",
      });
      return { delivered: false, mode: "console" };
    }

    if (!this.transporter) {
      console.info("[mail:console]", {
        from,
        to: toParts.deliverable,
        cc: ccParts.deliverable,
        bcc: bccParts.deliverable,
        subject: message.subject,
        text: message.text,
        hasHtml: Boolean(message.html),
        attachments: (message.attachments || []).map((a) => a.filename),
        demoSkipped: demoRecipients,
      });
      return { delivered: false, mode: "console" };
    }

    try {
      await this.transporter.sendMail({
        from,
        to: listOrUndefined(toParts.deliverable),
        cc: listOrUndefined(ccParts.deliverable),
        bcc: listOrUndefined(bccParts.deliverable),
        subject: message.subject,
        text: message.text,
        html: message.html,
        attachments: message.attachments?.map((a) => ({
          filename: a.filename,
          content: a.content,
          contentType: a.contentType,
        })),
      });
      return { delivered: true, mode: "smtp" };
    } catch (err) {
      console.error("[mail] send failed:", err);
      throw errors.business("Unable to send email right now. Please try again shortly.");
    }
  }

  /**
   * Soft send for transactional booking mail — never throws (booking must not fail on SMTP).
   */
  async sendSafe(message: MailMessage): Promise<MailSendResult> {
    try {
      return await this.send(message);
    } catch (err) {
      console.error("[mail] sendSafe failed:", err);
      return { delivered: false, mode: "failed" };
    }
  }

  async sendVerificationCode(to: string, code: string) {
    const expiresIn = formatDurationSeconds(env.EMAIL_VERIFY_OTP_TTL_SECONDS);
    const subject = `Verify your email — ${brandName()}`;
    const text = [
      `Welcome to ${brandName()}.`,
      "",
      `Your email verification code is: ${code}`,
      "",
      `This code expires in ${expiresIn}.`,
      "If you did not create an account, you can ignore this email.",
    ].join("\n");
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#1f2937">
        <h2 style="margin:0 0 12px">Verify your email</h2>
        <p>Welcome to <strong>${brandName()}</strong>.</p>
        <p>Your verification code is:</p>
        <p style="font-size:28px;letter-spacing:6px;font-weight:700;margin:16px 0">${code}</p>
        <p style="color:#6b7280;font-size:13px">This code expires in ${expiresIn}. If you did not sign up, ignore this email.</p>
      </div>
    `;
    return this.send({ to, subject, text, html });
  }

  async sendPasswordResetCode(to: string, code: string) {
    const expiresIn = formatDurationSeconds(env.PASSWORD_RESET_OTP_TTL_SECONDS);
    const subject = `Password reset code — ${brandName()}`;
    const text = [
      `You requested a password reset for your ${brandName()} account.`,
      "",
      `Your reset code is: ${code}`,
      "",
      `This code expires in ${expiresIn}.`,
      "If you did not request this, you can ignore this email.",
    ].join("\n");
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;color:#1f2937">
        <h2 style="margin:0 0 12px">Password reset</h2>
        <p>You requested a password reset for your <strong>${brandName()}</strong> account.</p>
        <p>Your reset code is:</p>
        <p style="font-size:28px;letter-spacing:6px;font-weight:700;margin:16px 0">${code}</p>
        <p style="color:#6b7280;font-size:13px">This code expires in ${expiresIn}. If you did not request this, ignore this email.</p>
      </div>
    `;
    return this.send({ to, subject, text, html });
  }
}
