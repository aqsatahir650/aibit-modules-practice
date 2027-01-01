import { errors } from "../../common/errors/app-error.js";
import {
  promoEmailToText,
  renderPromoEmailHtml,
  type PromoEmailInput,
} from "../mail/theme.js";

export type EmailCustomization = {
  subject: string;
  preheader: string;
  headline: string;
  htmlBody: string;
  ctaLabel: string;
  ctaUrl: string;
  greeting: string;
};

const EMAIL_SUBJECT_MAX = 180;
const EMAIL_PREHEADER_MAX = 200;
const EMAIL_HEADLINE_MAX = 120;
const EMAIL_HTML_MAX = 40_000;
const EMAIL_CTA_LABEL_MAX = 60;
const EMAIL_CTA_URL_MAX = 500;
const EMAIL_GREETING_MAX = 120;
const PLAIN_MESSAGE_EMAIL_MAX = 4_000;
const PLAIN_MESSAGE_OTHER_MAX = 600;

const ALLOWED_TAGS = new Set([
  "p",
  "br",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "ul",
  "ol",
  "li",
  "a",
  "h2",
  "h3",
  "span",
  "div",
]);

function decodeBasicEntities(value: string): string {
  return String(value || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

/** Strip Quill/HTML down to plain text for message fallback + non-email channels. */
export function htmlToPlainText(html: string): string {
  return decodeBasicEntities(
    String(html || "")
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/\s*p\s*>/gi, "\n")
      .replace(/<\/\s*li\s*>/gi, "\n")
      .replace(/<\/\s*h[1-6]\s*>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
  );
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Allowlist sanitizer for promotional HTML bodies.
 * Drops scripts/styles/event handlers while keeping Quill basics.
 */
export function sanitizePromoHtml(raw: string): string {
  let html = String(raw || "");
  if (!html.trim()) return "";
  if (html.length > EMAIL_HTML_MAX) {
    throw errors.validation(`Email body must be ${EMAIL_HTML_MAX} characters or fewer`);
  }

  html = html
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|link|meta)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|link|meta)[^>]*\/?\s*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/<a\b[^>]*href\s*=\s*(["'])\s*javascript:[^"']*\1[^>]*>[\s\S]*?<\/a>/gi, "")
    .replace(/<a\b[^>]*href\s*=\s*javascript:[^\s>]+[^>]*>[\s\S]*?<\/a>/gi, "")
    .replace(/\s(href|src)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, "");

  html = html.replace(/<\/?([a-z0-9]+)(\s[^>]*)?>/gi, (full, tagName: string, attrs = "") => {
    const tag = String(tagName || "").toLowerCase();
    const closing = full.startsWith("</");
    if (!ALLOWED_TAGS.has(tag)) return "";
    if (closing) return `</${tag}>`;
    if (tag === "br") return "<br/>";
    if (tag === "a") {
      const hrefMatch = String(attrs).match(/\shref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const href = (hrefMatch?.[2] || hrefMatch?.[3] || hrefMatch?.[4] || "").trim();
      if (!href || !isSafeHttpUrl(href)) return "";
      return `<a href="${href.replace(/"/g, "&quot;")}" style="color:#6D28D9;text-decoration:underline">`;
    }
    if (tag === "p") return `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#1f2937">`;
    if (tag === "h2") return `<h2 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#1f2937">`;
    if (tag === "h3") return `<h3 style="margin:0 0 10px;font-size:17px;line-height:1.3;color:#1f2937">`;
    if (tag === "ul" || tag === "ol") return `<${tag} style="margin:0 0 14px;padding-left:20px">`;
    if (tag === "li") return `<li style="margin:0 0 6px">`;
    if (tag === "div" || tag === "span") return `<${tag}>`;
    return `<${tag}>`;
  });

  return html.trim();
}

function cleanOptional(raw: unknown, max: number): string {
  return String(raw || "")
    .trim()
    .slice(0, max);
}

/** Normalize optional emailCustomization payload. Returns null for non-email / empty. */
export function normalizeEmailCustomization(
  channel: string,
  raw: unknown,
): EmailCustomization | null {
  if (channel !== "email") return null;
  if (raw == null || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;

  const subject = cleanOptional(src.subject, EMAIL_SUBJECT_MAX);
  if (!subject) throw errors.validation("Email subject is required");

  const htmlRaw = String(src.htmlBody ?? src.bodyHtml ?? "");
  const htmlBody = sanitizePromoHtml(htmlRaw);
  if (!htmlToPlainText(htmlBody)) {
    throw errors.validation("Email body is required");
  }

  // Button label + link are optional. Incomplete pairs are dropped (no CTA rendered).
  let ctaLabel = cleanOptional(src.ctaLabel, EMAIL_CTA_LABEL_MAX);
  let ctaUrl = cleanOptional(src.ctaUrl, EMAIL_CTA_URL_MAX);
  if (ctaUrl && !isSafeHttpUrl(ctaUrl)) {
    throw errors.validation("Booking link must be a valid http(s) URL, or leave it blank");
  }
  if (!(ctaLabel && ctaUrl)) {
    ctaLabel = "";
    ctaUrl = "";
  }

  return {
    subject,
    preheader: cleanOptional(src.preheader, EMAIL_PREHEADER_MAX),
    headline: cleanOptional(src.headline, EMAIL_HEADLINE_MAX) || subject.slice(0, EMAIL_HEADLINE_MAX),
    htmlBody,
    ctaLabel,
    ctaUrl,
    greeting: cleanOptional(src.greeting, EMAIL_GREETING_MAX) || "Hi {{first_name}},",
  };
}

export function parseStoredEmailCustomization(raw: unknown): EmailCustomization | null {
  if (raw == null || raw === "") return null;
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const src = value as Record<string, unknown>;
  const subject = cleanOptional(src.subject, EMAIL_SUBJECT_MAX);
  const htmlBody = String(src.htmlBody || "");
  if (!subject || !htmlBody) return null;
  return {
    subject,
    preheader: cleanOptional(src.preheader, EMAIL_PREHEADER_MAX),
    headline: cleanOptional(src.headline, EMAIL_HEADLINE_MAX) || subject,
    htmlBody,
    ctaLabel: cleanOptional(src.ctaLabel, EMAIL_CTA_LABEL_MAX),
    ctaUrl: cleanOptional(src.ctaUrl, EMAIL_CTA_URL_MAX),
    greeting: cleanOptional(src.greeting, EMAIL_GREETING_MAX),
  };
}

export function validateCampaignMessage(channel: string, message: string) {
  const text = String(message || "").trim();
  if (!text) throw errors.validation("Message is required");
  const max = channel === "email" ? PLAIN_MESSAGE_EMAIL_MAX : PLAIN_MESSAGE_OTHER_MAX;
  if (text.length > max) {
    throw errors.validation(
      channel === "email"
        ? `Email plain-text fallback must be ${max} characters or fewer`
        : `Message must be ${max} characters or fewer`,
    );
  }
  return text;
}

export function applyPromoTokens(
  template: string,
  vars: { firstName?: string | null; fullName?: string | null },
): string {
  const first = String(vars.firstName || "").trim() || "there";
  const full = String(vars.fullName || "").trim() || first;
  return String(template || "")
    .replace(/\{\{\s*first_name\s*\}\}/gi, first)
    .replace(/\{\{\s*name\s*\}\}/gi, full);
}

export function buildPromoEmailContent(opts: {
  customization: EmailCustomization;
  messageFallback: string;
  discountPercent?: number;
  firstName?: string | null;
  fullName?: string | null;
}): { subject: string; text: string; html: string } {
  const c = opts.customization;
  const vars = { firstName: opts.firstName, fullName: opts.fullName };
  const subject = applyPromoTokens(c.subject, vars);
  const greeting = applyPromoTokens(c.greeting || "Hi {{first_name}},", vars);
  const bodyHtml = applyPromoTokens(c.htmlBody, vars);
  const plainBody = applyPromoTokens(opts.messageFallback || htmlToPlainText(c.htmlBody), vars);
  const input: PromoEmailInput = {
    preheader: applyPromoTokens(c.preheader, vars),
    headline: applyPromoTokens(c.headline || c.subject, vars),
    greeting,
    bodyHtml,
    discountPercent: Number(opts.discountPercent) || 0,
    cta:
      c.ctaLabel && c.ctaUrl
        ? { label: applyPromoTokens(c.ctaLabel, vars), url: c.ctaUrl }
        : null,
  };
  return {
    subject,
    html: renderPromoEmailHtml(input),
    text: promoEmailToText({ ...input, plainBody }),
  };
}
