/**
 * Branded HTML email shell. Sender name comes from the configured business identity.
 */
import { brandName } from "./brand.js";

export const TT_BRAND = {
  primary: "#8B5CF6",
  primaryDark: "#6D28D9",
  soft: "#F3E8FF",
  muted: "#EDE9FE",
  text: "#1f2937",
  mutedText: "#6b7280",
  border: "#E5E7EB",
  white: "#FFFFFF",
  success: "#059669",
  warning: "#D97706",
  danger: "#DC2626",
} as const;

export type ThemedEmailInput = {
  preheader?: string;
  title: string;
  greeting?: string;
  paragraphs: string[];
  details?: Array<{ label: string; value: string }>;
  /** Price rows: Sub Total / Tax / Total (and discounts when present). */
  breakdown?: Array<{ label: string; value: string; emphasize?: boolean; section?: boolean }>;
  /** Optional heading above the breakdown block. */
  breakdownTitle?: string;
  highlight?: { label: string; value: string; tone?: "default" | "success" | "warning" | "danger" };
  ctaNote?: string;
  footerNote?: string;
};

function escapeHtml(value: string): string {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function toneColor(tone: "default" | "success" | "warning" | "danger" = "default"): string {
  if (tone === "success") return TT_BRAND.success;
  if (tone === "warning") return TT_BRAND.warning;
  if (tone === "danger") return TT_BRAND.danger;
  return TT_BRAND.primary;
}

/** Build a branded HTML email body. */
export function renderThemedEmailHtml(input: ThemedEmailInput): string {
  const paragraphs = input.paragraphs
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${TT_BRAND.text}">${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`,
    )
    .join("");

  const details =
    input.details && input.details.length
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:8px 0 18px">
        ${input.details
          .map(
            (row) => `<tr>
            <td style="padding:8px 0;border-bottom:1px solid ${TT_BRAND.border};font-size:13px;color:${TT_BRAND.mutedText};width:38%">${escapeHtml(row.label)}</td>
            <td style="padding:8px 0;border-bottom:1px solid ${TT_BRAND.border};font-size:14px;color:${TT_BRAND.text};font-weight:600">${escapeHtml(row.value)}</td>
          </tr>`,
          )
          .join("")}
      </table>`
      : "";

  const highlight = input.highlight
    ? `<div style="margin:0 0 18px;padding:14px 16px;border-radius:10px;background:${TT_BRAND.soft};border:1px solid ${TT_BRAND.muted}">
        <div style="font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:${TT_BRAND.mutedText};margin-bottom:4px">${escapeHtml(input.highlight.label)}</div>
        <div style="font-size:16px;font-weight:700;color:${toneColor(input.highlight.tone)}">${escapeHtml(input.highlight.value)}</div>
      </div>`
    : "";

  const breakdown =
    input.breakdown && input.breakdown.length
      ? `<div style="margin:0 0 18px;padding:14px 16px;border-radius:10px;background:#FAFAFA;border:1px solid ${TT_BRAND.border}">
        <div style="font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:${TT_BRAND.mutedText};margin-bottom:10px">${escapeHtml(input.breakdownTitle || "Payment breakdown")}</div>
        <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse">
          ${input.breakdown
            .map((row) => {
              if (row.section) {
                return `<tr>
                  <td colspan="2" style="padding:14px 0 6px;font-size:13px;color:${TT_BRAND.primaryDark};font-weight:700;border-bottom:1px solid ${TT_BRAND.muted}">${escapeHtml(row.label)}</td>
                </tr>`;
              }
              const weight = row.emphasize ? "700" : "500";
              const size = row.emphasize ? "15px" : "14px";
              const color = row.emphasize ? TT_BRAND.primaryDark : TT_BRAND.text;
              const border = row.emphasize
                ? `border-top:1px solid ${TT_BRAND.border};padding-top:10px`
                : `border-bottom:1px solid ${TT_BRAND.border}`;
              return `<tr>
                <td style="padding:7px 0;${border};font-size:${size};color:${TT_BRAND.mutedText};font-weight:${weight}">${escapeHtml(row.label)}</td>
                <td style="padding:7px 0;${border};font-size:${size};color:${color};font-weight:${weight};text-align:right">${escapeHtml(row.value)}</td>
              </tr>`;
            })
            .join("")}
        </table>
      </div>`
      : "";

  const cta = input.ctaNote
    ? `<div style="margin:18px 0;padding:14px 16px;border-radius:10px;background:${TT_BRAND.white};border:1px dashed ${TT_BRAND.primary}">
        <p style="margin:0;font-size:14px;line-height:1.5;color:${TT_BRAND.primaryDark};font-weight:600">${escapeHtml(input.ctaNote).replace(/\n/g, "<br/>")}</p>
      </div>`
    : "";

  const greeting = input.greeting
    ? `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${TT_BRAND.text}">${escapeHtml(input.greeting)}</p>`
    : "";

  const preheader = input.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(input.preheader)}</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:0;background:#F9FAFB;font-family:Arial,Helvetica,sans-serif;color:${TT_BRAND.text}">
  ${preheader}
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#F9FAFB;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:${TT_BRAND.white};border-radius:14px;overflow:hidden;border:1px solid ${TT_BRAND.border}">
        <tr>
          <td style="background:linear-gradient(135deg,${TT_BRAND.primary},${TT_BRAND.primaryDark});padding:22px 24px">
            <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,255,255,0.85);margin-bottom:6px">${brandName()}</div>
            <div style="font-size:22px;font-weight:700;color:${TT_BRAND.white};line-height:1.25">${escapeHtml(input.title)}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:24px">
            ${greeting}
            ${paragraphs}
            ${highlight}
            ${breakdown}
            ${details}
            ${cta}
            <p style="margin:22px 0 0;font-size:12px;line-height:1.5;color:${TT_BRAND.mutedText}">${escapeHtml(input.footerNote || `This is an automated message from ${brandName()}. Please do not reply to this email.`)}</p>
          </td>
        </tr>
      </table>
      <p style="margin:16px 0 0;font-size:11px;color:#9CA3AF">© ${brandName()}</p>
    </td></tr>
  </table>
</body>
</html>`;
}

export function themedEmailToText(input: ThemedEmailInput): string {
  const lines: string[] = [
    brandName(),
    input.title,
    "",
  ];
  if (input.greeting) lines.push(input.greeting, "");
  for (const p of input.paragraphs) lines.push(p, "");
  if (input.highlight) {
    lines.push(`${input.highlight.label}: ${input.highlight.value}`, "");
  }
  if (input.breakdown?.length) {
    lines.push(`${input.breakdownTitle || "Payment breakdown"}:`);
    for (const row of input.breakdown) {
      if (row.section) lines.push("", row.label);
      else lines.push(`${row.label}: ${row.value}`);
    }
    lines.push("");
  }
  if (input.details?.length) {
    for (const row of input.details) lines.push(`${row.label}: ${row.value}`);
    lines.push("");
  }
  if (input.ctaNote) lines.push(input.ctaNote, "");
  lines.push(input.footerNote || `This is an automated message from ${brandName()}.`);
  return lines.join("\n").trim();
}

export type PromoEmailInput = {
  preheader?: string;
  headline: string;
  greeting?: string;
  /** Already-sanitized HTML body fragments (p/strong/em/lists/links). */
  bodyHtml: string;
  discountPercent?: number;
  cta?: { label: string; url: string } | null;
  footerNote?: string;
};

/** Branded promotional email — same shell as transactional mail, with rich body + CTA button. */
export function renderPromoEmailHtml(input: PromoEmailInput): string {
  const preheader = input.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(input.preheader)}</div>`
    : "";
  const greeting = input.greeting
    ? `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${TT_BRAND.text}">${escapeHtml(input.greeting)}</p>`
    : "";
  const discount =
    Number(input.discountPercent) > 0
      ? `<div style="margin:0 0 18px;padding:14px 16px;border-radius:10px;background:${TT_BRAND.soft};border:1px solid ${TT_BRAND.muted}">
          <div style="font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:${TT_BRAND.mutedText};margin-bottom:4px">Offer</div>
          <div style="font-size:16px;font-weight:700;color:${TT_BRAND.primaryDark}">${escapeHtml(String(Number(input.discountPercent)))}% off</div>
        </div>`
      : "";
  const cta =
    input.cta?.label && input.cta?.url
      ? `<div style="margin:22px 0 8px;text-align:center">
          <a href="${escapeHtml(input.cta.url)}" style="display:inline-block;background:${TT_BRAND.primary};color:${TT_BRAND.white};text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:999px">${escapeHtml(input.cta.label)}</a>
        </div>`
      : "";
  const body = String(input.bodyHtml || "").trim()
    || `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${TT_BRAND.text}">Your salon has a special offer waiting.</p>`;

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/></head>
<body style="margin:0;padding:0;background:#F9FAFB;font-family:Arial,Helvetica,sans-serif;color:${TT_BRAND.text}">
  ${preheader}
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#F9FAFB;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:${TT_BRAND.white};border-radius:14px;overflow:hidden;border:1px solid ${TT_BRAND.border}">
        <tr>
          <td style="background:linear-gradient(135deg,${TT_BRAND.primary},${TT_BRAND.primaryDark});padding:22px 24px">
            <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,255,255,0.85);margin-bottom:6px">${brandName()}</div>
            <div style="font-size:22px;font-weight:700;color:${TT_BRAND.white};line-height:1.25">${escapeHtml(input.headline)}</div>
          </td>
        </tr>
        <tr>
          <td style="padding:24px">
            ${greeting}
            <div style="font-size:15px;line-height:1.55;color:${TT_BRAND.text}">${body}</div>
            ${discount}
            ${cta}
            <p style="margin:22px 0 0;font-size:12px;line-height:1.5;color:${TT_BRAND.mutedText}">${escapeHtml(input.footerNote || `This is an automated promotional message from ${brandName()}. Please do not reply to this email.`)}</p>
          </td>
        </tr>
      </table>
      <p style="margin:16px 0 0;font-size:11px;color:#9CA3AF">© ${brandName()}</p>
    </td></tr>
  </table>
</body>
</html>`;
}

export function promoEmailToText(input: PromoEmailInput & { plainBody?: string }): string {
  const lines: string[] = [brandName(), input.headline, ""];
  if (input.greeting) lines.push(input.greeting, "");
  if (input.plainBody) lines.push(input.plainBody, "");
  if (Number(input.discountPercent) > 0) lines.push(`Offer: ${Number(input.discountPercent)}% off`, "");
  if (input.cta?.label && input.cta?.url) lines.push(`${input.cta.label}: ${input.cta.url}`, "");
  lines.push(input.footerNote || `This is an automated promotional message from ${brandName()}.`);
  return lines.join("\n").trim();
}
