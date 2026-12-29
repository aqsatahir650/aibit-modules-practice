'use client';

import dynamic from 'next/dynamic';
import { useMemo } from 'react';
import 'react-quill/dist/quill.snow.css';
import { cn } from '@/lib/utils';

const ReactQuill = dynamic(() => import('react-quill'), {
  ssr: false,
  loading: () => <div className="h-40 animate-pulse rounded-xl bg-[var(--admin-blue-soft)]" />,
});

export type PromoEmailDraft = {
  subject: string;
  preheader: string;
  headline: string;
  htmlBody: string;
  ctaLabel: string;
  ctaUrl: string;
  greeting: string;
};

export const DEFAULT_PROMO_EMAIL: PromoEmailDraft = {
  subject: 'A special offer, just for you',
  preheader: 'Limited chairs this week — book while the offer lasts.',
  headline: 'Your exclusive salon offer',
  htmlBody:
    '<p>A special offer, just for you — enjoy 10% off this week. Book now. Limited chairs available.</p>',
  ctaLabel: '',
  ctaUrl: '',
  greeting: 'Hi {{first_name}},',
};

const QUILL_MODULES = {
  toolbar: [
    ['bold', 'italic', 'underline'],
    [{ list: 'ordered' }, { list: 'bullet' }],
    ['link'],
    ['clean'],
  ],
};

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyPreviewTokens(
  template: string,
  names?: { firstName?: string; fullName?: string }
): string {
  const first = String(names?.firstName || 'Sara').trim() || 'Sara';
  const full = String(names?.fullName || `${first}`).trim() || first;
  return String(template || '')
    .replace(/\{\{\s*first_name\s*\}\}/gi, first)
    .replace(/\{\{\s*name\s*\}\}/gi, full);
}

/** Lightweight branded preview (mirrors backend promo shell). */
export function buildPromoEmailPreviewHtml(
  draft: PromoEmailDraft,
  discountPercent: number,
  previewNames?: { firstName?: string; fullName?: string },
  brandName = 'Salon'
): string {
  const subject = applyPreviewTokens(draft.subject, previewNames);
  const headline = applyPreviewTokens(draft.headline || draft.subject, previewNames);
  const greeting = applyPreviewTokens(draft.greeting || 'Hi {{first_name}},', previewNames);
  const preheader = applyPreviewTokens(draft.preheader, previewNames);
  const body = applyPreviewTokens(draft.htmlBody || '<p></p>', previewNames);
  const discount =
    Number(discountPercent) > 0
      ? `<div style="margin:0 0 18px;padding:14px 16px;border-radius:10px;background:#E7F4F2;border:1px solid #D5E4E1">
          <div style="font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#64748b;margin-bottom:4px">Offer</div>
          <div style="font-size:16px;font-weight:700;color:#2F7A6E">${escapeHtml(String(Number(discountPercent)))}% off</div>
        </div>`
      : '';
  const cta =
    draft.ctaLabel && draft.ctaUrl
      ? `<div style="margin:22px 0 8px;text-align:center">
          <a href="${escapeHtml(draft.ctaUrl)}" style="display:inline-block;background:#3E9C8C;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:999px">${escapeHtml(applyPreviewTokens(draft.ctaLabel))}</a>
        </div>`
      : '';

  return `<!DOCTYPE html><html><body style="margin:0;padding:12px;background:#F4F8F7;font-family:Arial,Helvetica,sans-serif;color:#22282E">
    <div style="display:none">${escapeHtml(preheader)}</div>
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #D5E4E1">
      <tr><td style="background:linear-gradient(135deg,#22282E,#3E9C8C);padding:22px 24px">
        <div style="font-size:11px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,255,255,0.85);margin-bottom:6px">${escapeHtml(brandName)}</div>
        <div style="font-size:22px;font-weight:700;color:#fff;line-height:1.25">${escapeHtml(headline)}</div>
      </td></tr>
      <tr><td style="padding:24px">
        <p style="margin:0 0 14px;font-size:15px;line-height:1.55">${escapeHtml(greeting)}</p>
        <div style="font-size:15px;line-height:1.55">${body}</div>
        ${discount}
        ${cta}
        <p style="margin:22px 0 0;font-size:12px;line-height:1.5;color:#6b7280">Automated promotional message from ${escapeHtml(brandName)}.</p>
      </td></tr>
    </table>
    <p style="margin:10px 0 0;font-size:11px;color:#9CA3AF;text-align:center">Subject: ${escapeHtml(subject)}</p>
  </body></html>`;
}

export function htmlToPlainPreview(html: string): string {
  return String(html || '')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*p\s*>/gi, '\n')
    .replace(/<\/\s*li\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function PromoEmailComposer({
  value,
  discountPercent,
  onChange,
  previewFirstName,
  previewFullName,
  previewHeightClass = 'h-[520px]',
  splitAt = 'lg',
}: {
  value: PromoEmailDraft;
  discountPercent: number;
  onChange: (next: PromoEmailDraft) => void;
  previewFirstName?: string;
  previewFullName?: string;
  previewHeightClass?: string;
  /** When the editor + live preview go side-by-side. */
  splitAt?: 'md' | 'lg';
}) {
  const previewHtml = useMemo(
    () =>
      buildPromoEmailPreviewHtml(value, discountPercent, {
        firstName: previewFirstName,
        fullName: previewFullName,
      }),
    [value, discountPercent, previewFirstName, previewFullName]
  );

  function patch(partial: Partial<PromoEmailDraft>) {
    onChange({ ...value, ...partial });
  }

  return (
    <div className="mt-3 space-y-3">
      <p className="text-[11px] text-[var(--admin-muted)]">
        Full email customization — subject, branded layout, rich body, and optional booking button.
        Use <code className="rounded bg-[var(--admin-blue-soft)] px-1">{'{{first_name}}'}</code> for
        personalization.
      </p>

      <div
        className={cn(
          'grid grid-cols-1 gap-3',
          splitAt === 'md' ? 'md:grid-cols-2' : 'lg:grid-cols-2'
        )}
      >
        <div className="space-y-3">
          <label className="block text-[12px] text-[var(--admin-muted)]">
            Subject line
            <input
              value={value.subject}
              onChange={(e) => patch({ subject: e.target.value })}
              maxLength={180}
              className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
              placeholder="A special offer, just for you"
            />
          </label>
          <label className="block text-[12px] text-[var(--admin-muted)]">
            Preheader (inbox preview text)
            <input
              value={value.preheader}
              onChange={(e) => patch({ preheader: e.target.value })}
              maxLength={200}
              className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
            />
          </label>
          <label className="block text-[12px] text-[var(--admin-muted)]">
            Headline
            <input
              value={value.headline}
              onChange={(e) => patch({ headline: e.target.value })}
              maxLength={120}
              className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
            />
          </label>
          <label className="block text-[12px] text-[var(--admin-muted)]">
            Greeting
            <input
              value={value.greeting}
              onChange={(e) => patch({ greeting: e.target.value })}
              maxLength={120}
              className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
            />
          </label>

          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">
              Email body
            </p>
            <div className={cn('mt-1 overflow-hidden rounded-xl border border-[var(--admin-border)] bg-white')}>
              <ReactQuill
                theme="snow"
                value={value.htmlBody}
                onChange={(html) => patch({ htmlBody: html })}
                modules={QUILL_MODULES}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-[12px] text-[var(--admin-muted)]">
              Button label <span className="font-normal">(optional)</span>
              <input
                value={value.ctaLabel}
                onChange={(e) => patch({ ctaLabel: e.target.value })}
                maxLength={60}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
                placeholder="Book now"
              />
            </label>
            <label className="block text-[12px] text-[var(--admin-muted)]">
              Button link (https) <span className="font-normal">(optional)</span>
              <input
                value={value.ctaUrl}
                onChange={(e) => patch({ ctaUrl: e.target.value })}
                maxLength={500}
                className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
                placeholder="https://…"
              />
            </label>
          </div>
          <p className="text-[11px] text-[var(--admin-muted)]">
            Leave button fields blank to send without a booking button. Both are needed only if you want the CTA shown.
          </p>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">
            Live preview
          </p>
          <iframe
            title="Promotional email preview"
            sandbox=""
            srcDoc={previewHtml}
            className={cn(
              'mt-1 w-full rounded-xl border border-[var(--admin-border)] bg-[#F9FAFB]',
              previewHeightClass
            )}
          />
        </div>
      </div>
    </div>
  );
}
