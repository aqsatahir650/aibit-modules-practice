'use client';

import { useEffect, useMemo, useState } from 'react';
import { InfoTip, PULSE, PulsePill } from '@/components/insights/pulse/theme';
import {
  DEFAULT_PROMO_EMAIL,
  PromoEmailComposer,
  htmlToPlainPreview,
  type PromoEmailDraft,
} from '@/components/insights/pulse/PromoEmailComposer';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';
import { api, asList } from '@/lib/api-client';
import type { InsightsComputed, PromotionInsightRow } from '@/lib/insights/types';
import { cn } from '@/lib/utils';
import 'react-quill/dist/quill.snow.css';

const CHANNELS = ['Email', 'In-app', 'WhatsApp', 'SMS'] as const;
const LIVE_CHANNELS = new Set<(typeof CHANNELS)[number]>(['Email', 'In-app']);
const CAMPAIGN_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CUSTOMERS_PAGE_SIZE = 10;

const AUDIENCE_GUIDE: Record<
  string,
  { label: string; short: string; detail: string; rules: string[] }
> = {
  all: {
    label: 'All customers',
    short: 'Everyone in the current Insights filters',
    detail: 'Sends to every customer visible under the salon/period filters above.',
    rules: [
      'Includes every customer matching the salon and period filters at the top of Insights.',
      'No extra visit, spend, or risk rule is applied on top of those filters.',
    ],
  },
  new: {
    label: 'New',
    short: '0–1 completed visits',
    detail: 'First-time or nearly new guests — good for a welcome or second-visit offer.',
    rules: [
      'Completed visits in history: 0 or 1.',
      'Not classified as At-risk / Critical.',
      'Not classified as VIP.',
    ],
  },
  loyal: {
    label: 'Loyal',
    short: '2+ completed visits (not VIP / not at-risk)',
    detail: 'Returning guests with a healthy relationship — good for upsell or seasonal offers.',
    rules: [
      'Completed visits in history: 2 or more.',
      'Not VIP (does not meet the VIP spend + visit rule).',
      'Not At-risk / Critical on the churn-risk score.',
    ],
  },
  vip: {
    label: 'VIP',
    short: 'Top ~10% lifetime spend and 3+ completed visits',
    detail: 'Your highest-value regulars — use for exclusive or early-access offers.',
    rules: [
      'Lifetime spend is in the top ~10% of paying customers (LTV > $0) in the current filtered set.',
      'Completed visits: at least 3.',
      'Mutually exclusive with At-risk: if churn risk is At-Risk or Critical, the customer appears only under At-risk — not VIP.',
    ],
  },
  'at-risk': {
    label: 'At-risk',
    short: 'Weighted churn score ≥ 50 (critical ≥ 75)',
    detail: 'Customers the system flags as slipping — best for win-back messages.',
    rules: [
      'Risk score ≥ 50 → At-risk; ≥ 75 → Critical (both appear in this pill).',
      'Score weights: days since last visit 30%, visit-frequency drop 20%, spend drop 15%, cancellation rate 10%, switching professionals 10%, low ratings 10%.',
      'Extra +15 if they had visits before but 0 in the current period.',
      'Customers with no completed visits are not scored as “inactive for 90 days” by default.',
      'Overrides New / Loyal / VIP so category chips stay mutually exclusive.',
    ],
  },
};

const TAB_GUIDE: Array<{
  id: 'builder' | 'saved' | 'scheduled' | 'history';
  label: string;
  hint: string;
}> = [
  {
    id: 'builder',
    label: '1 · Build',
    hint: 'Pick who, estimate revenue, write the message, then send or save.',
  },
  {
    id: 'saved',
    label: '2 · Drafts',
    hint: 'Saved drafts and suggested promos you can edit before sending.',
  },
  {
    id: 'scheduled',
    label: '3 · Scheduled',
    hint: 'Campaigns waiting for their send time.',
  },
  {
    id: 'history',
    label: '4 · History',
    hint: 'Already sent, failed, or cancelled campaigns.',
  },
];

const CHANNEL_GUIDE: Record<(typeof CHANNELS)[number], string> = {
  Email: 'Delivers to each customer’s email via configured SMTP. Real inboxes only for real addresses.',
  'In-app': 'Creates an in-app notification for customers who have a linked account.',
  WhatsApp: 'Upcoming — draft only until WhatsApp Business API is connected (cannot blast or schedule).',
  SMS: 'Upcoming — draft only until the SMS gateway is connected (cannot blast or schedule).',
};

/** Same rule as Customer Message: only UUID profile ids can be delivered. */
function profileDeliveryId(row: {
  userId?: string | null;
  profileId?: string | null;
  id?: string;
}): string | null {
  const raw = row.userId || row.profileId;
  if (!raw) return null;
  const id = String(raw)
    .trim()
    .replace(/^(p|u):/i, '');
  return CAMPAIGN_UUID_RE.test(id) ? id : null;
}

function isPersistedCampaignId(id: string): boolean {
  return CAMPAIGN_UUID_RE.test(String(id || ''));
}

function mapCampaignStatus(status: string): string {
  const s = String(status || '').toLowerCase();
  if (s === 'draft') return 'Draft';
  if (s === 'scheduled') return 'Scheduled';
  if (s === 'sending') return 'Sending';
  if (s === 'sent') return 'Sent';
  if (s === 'failed') return 'Failed';
  if (s === 'cancelled') return 'Cancelled';
  return status || 'Draft';
}

function channelFromApi(raw: unknown): (typeof CHANNELS)[number] {
  const v = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (v === 'in_app' || v === 'inapp') return 'In-app';
  if (v === 'whatsapp') return 'WhatsApp';
  if (v === 'sms') return 'SMS';
  return 'Email';
}

function scheduleLocalFromApi(raw: unknown): string {
  if (!raw) return defaultScheduleLocal();
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return defaultScheduleLocal();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function campaignToRow(raw: Record<string, unknown>): PromotionInsightRow {
  return {
    id: String(raw.id),
    title: String(raw.title || 'Campaign'),
    category: String(raw.audienceKey || raw.audience_key || 'all'),
    status: mapCampaignStatus(String(raw.status || 'draft')),
    description: String(raw.message || ''),
    discount: Number(raw.discountPercent ?? raw.discount_percent) || 0,
    expected: Number(raw.predictedRevenue ?? raw.predicted_revenue) || 0,
    target: Number(raw.audienceCount ?? raw.audience_count) || 0,
  };
}

function defaultScheduleLocal(): string {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function PulsePromotionsView({ data }: { data: InsightsComputed }) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { salonId, viewingAll } = useSalon();
  const { toast } = useToast();
  const [tab, setTab] = useState<'builder' | 'saved' | 'scheduled' | 'history'>('builder');
  const [audience, setAudience] = useState('vip');
  const [expectedRate, setExpectedRate] = useState(5);
  const [discount, setDiscount] = useState(10);
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>('Email');
  const [message, setMessage] = useState(
    'A special offer, just for you — enjoy 10% off this week. Book now. Limited chairs available.'
  );
  const [scheduleLocal, setScheduleLocal] = useState(defaultScheduleLocal);
  const [busy, setBusy] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState<string | null>(null);
  const [lockedCustomerIds, setLockedCustomerIds] = useState<string[] | null>(null);
  const [customersOpen, setCustomersOpen] = useState(false);
  const [customersPage, setCustomersPage] = useState(1);
  const [emailDraft, setEmailDraft] = useState<PromoEmailDraft>(() => ({
    ...DEFAULT_PROMO_EMAIL,
    htmlBody: `<p>${message}</p>`,
  }));
  const [saved, setSaved] = useState<PromotionInsightRow[]>(() =>
    (data.promotions || []).filter((row) => String(row.status).toLowerCase() === 'suggested')
  );

  // Category chips only — same exclusive bands as Customers (never relationship bleed).
  const audienceRows = useMemo(() => {
    return data.customers.filter((row) => {
      if (audience === 'new') return row.category === 'New';
      if (audience === 'loyal') return row.category === 'Loyal';
      if (audience === 'vip') return row.category === 'VIP';
      if (audience === 'at-risk') return row.category === 'At-risk';
      return true;
    });
  }, [audience, data.customers]);

  const audienceCustomerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const row of audienceRows) {
      const id = profileDeliveryId(row);
      if (id) ids.add(id);
    }
    return Array.from(ids);
  }, [audienceRows]);

  const lockedDeliverableIds = useMemo(() => {
    if (!lockedCustomerIds?.length) return null;
    return lockedCustomerIds
      .map((raw) => {
        const id = String(raw || '')
          .trim()
          .replace(/^(p|u):/i, '');
        return CAMPAIGN_UUID_RE.test(id) ? id : null;
      })
      .filter(Boolean) as string[];
  }, [lockedCustomerIds]);

  const customerIds = lockedDeliverableIds?.length ? lockedDeliverableIds : audienceCustomerIds;
  const audienceSize = customerIds.length;

  const viewCustomerRows = useMemo(() => {
    if (!lockedCustomerIds?.length) return audienceRows;
    const idSet = new Set(
      lockedCustomerIds.map((raw) =>
        String(raw || '')
          .trim()
          .replace(/^(p|u):/i, '')
      )
    );
    return data.customers.filter((row) => {
      const deliveryId = profileDeliveryId(row);
      if (deliveryId && idSet.has(deliveryId)) return true;
      const bareId = String(row.id || '')
        .trim()
        .replace(/^(p|u):/i, '');
      return bareId ? idSet.has(bareId) : false;
    });
  }, [audienceRows, data.customers, lockedCustomerIds]);

  const segmentSize = viewCustomerRows.length;
  const undeliverableInSegment = Math.max(0, segmentSize - audienceSize);

  const customersPageCount = Math.max(1, Math.ceil(viewCustomerRows.length / CUSTOMERS_PAGE_SIZE));
  const pagedCustomers = useMemo(() => {
    const page = Math.min(Math.max(customersPage, 1), customersPageCount);
    const start = (page - 1) * CUSTOMERS_PAGE_SIZE;
    return viewCustomerRows.slice(start, start + CUSTOMERS_PAGE_SIZE);
  }, [customersPage, customersPageCount, viewCustomerRows]);

  useEffect(() => {
    setCustomersPage(1);
  }, [audience, lockedCustomerIds, customersOpen]);

  const avgTicket =
    audienceRows.length > 0
      ? audienceRows.reduce((sum, row) => sum + row.avgTicket, 0) / audienceRows.length
      : data.customers.reduce((sum, row) => sum + row.avgTicket, 0) / Math.max(data.customers.length, 1);

  // Planning formula: audience × response rate × ticket (no premature rounding to 0).
  const expectedResponsesExact = audienceSize * (expectedRate / 100);
  const estimatedCost = expectedResponsesExact * avgTicket * (discount / 100);
  const ticketAfter = avgTicket * (1 - discount / 100);
  const predicted = expectedResponsesExact * ticketAfter;
  const expectedResponsesLabel =
    expectedResponsesExact === 0
      ? '0'
      : Number.isInteger(expectedResponsesExact)
        ? String(expectedResponsesExact)
        : expectedResponsesExact.toFixed(1);

  function clearEditing() {
    setEditingCampaignId(null);
    setLockedCustomerIds(null);
  }

  function seedEmailFromPlain(plain: string, opts?: Partial<PromoEmailDraft>) {
    const text = String(plain || '').trim();
    setEmailDraft({
      ...DEFAULT_PROMO_EMAIL,
      subject: text.slice(0, 80) || DEFAULT_PROMO_EMAIL.subject,
      headline: text.slice(0, 60) || DEFAULT_PROMO_EMAIL.headline,
      htmlBody: text ? `<p>${text}</p>` : DEFAULT_PROMO_EMAIL.htmlBody,
      ...opts,
    });
  }

  function emailCustomizationPayload() {
    const label = emailDraft.ctaLabel.trim();
    const url = emailDraft.ctaUrl.trim();
    const hasCta = Boolean(label && url);
    return {
      subject: emailDraft.subject.trim(),
      preheader: emailDraft.preheader.trim(),
      headline: emailDraft.headline.trim(),
      htmlBody: emailDraft.htmlBody,
      ctaLabel: hasCta ? label : '',
      ctaUrl: hasCta ? url : '',
      greeting: emailDraft.greeting.trim() || 'Hi {{first_name}},',
    };
  }

  function applyEmailCustomizationFromApi(raw: unknown) {
    if (!raw || typeof raw !== 'object') return false;
    const src = raw as Record<string, unknown>;
    const subject = String(src.subject || '').trim();
    const htmlBody = String(src.htmlBody || '').trim();
    if (!subject || !htmlBody) return false;
    setEmailDraft({
      subject,
      preheader: String(src.preheader || ''),
      headline: String(src.headline || subject),
      htmlBody,
      ctaLabel: String(src.ctaLabel || ''),
      ctaUrl: String(src.ctaUrl || ''),
      greeting: String(src.greeting || 'Hi {{first_name}},'),
    });
    return true;
  }

  async function refreshCampaigns() {
    try {
      const rows = asList<Record<string, unknown>>(await api.insightCampaigns(salonId || undefined));
      const mapped = rows.map(campaignToRow);
      setSaved((prev) => {
        const suggested = prev.filter((row) => String(row.status).toLowerCase() === 'suggested');
        const byId = new Map<string, PromotionInsightRow>();
        for (const row of [...mapped, ...suggested]) byId.set(row.id, row);
        return Array.from(byId.values());
      });
    } catch {
      // Keep suggested/local rows if campaigns API is unavailable
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = asList<Record<string, unknown>>(await api.insightCampaigns(salonId || undefined));
        if (cancelled) return;
        const mapped = rows.map(campaignToRow);
        setSaved((prev) => {
          const suggested = prev.filter((row) => String(row.status).toLowerCase() === 'suggested');
          const byId = new Map<string, PromotionInsightRow>();
          for (const row of [...mapped, ...suggested]) byId.set(row.id, row);
          return Array.from(byId.values());
        });
      } catch {
        // Keep suggested/local rows if campaigns API is unavailable
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [salonId]);

  function applySuggestionToBuilder(row: PromotionInsightRow) {
    clearEditing();
    const pct = Number(row.discount) || 10;
    const plain = row.description?.trim()
      ? `${row.title}: ${row.description} Enjoy ${pct}% off — book soon.`
      : `A special offer, just for you — enjoy ${pct}% off this week. Book now.`;
    setDiscount(pct);
    setExpectedRate(5);
    setAudience(row.category === 'At Risk' ? 'at-risk' : row.category === 'Customer Retention' ? 'all' : 'all');
    setMessage(plain);
    seedEmailFromPlain(plain, {
      subject: row.title || DEFAULT_PROMO_EMAIL.subject,
      headline: row.title || DEFAULT_PROMO_EMAIL.headline,
    });
    setChannel('Email');
    setScheduleLocal(defaultScheduleLocal());
    setTab('builder');
    toast({ title: 'Loaded into builder', description: 'Review the audience and message, then save or send.' });
  }

  async function loadCampaignIntoBuilder(row: PromotionInsightRow, opts?: { forSchedule?: boolean }) {
    if (!isPersistedCampaignId(row.id)) {
      applySuggestionToBuilder(row);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const detail = (await api.getInsightCampaign(row.id, salonId || undefined)) as Record<string, unknown>;
      const recipients = Array.isArray(detail.recipients) ? detail.recipients : [];
      const ids = recipients
        .map((r) => {
          const rec = r as Record<string, unknown>;
          return String(rec.user_id || rec.userId || '').trim();
        })
        .filter(Boolean);
      setEditingCampaignId(String(detail.id || row.id));
      setLockedCustomerIds(ids.length ? ids : null);
      setAudience(String(detail.audienceKey || detail.audience_key || 'all'));
      const loadedMessage = String(detail.message || row.description || '');
      setMessage(loadedMessage);
      const loadedChannel = channelFromApi(detail.channel);
      setChannel(loadedChannel);
      if (
        !applyEmailCustomizationFromApi(detail.emailCustomization ?? detail.email_customization) &&
        loadedChannel === 'Email'
      ) {
        seedEmailFromPlain(loadedMessage);
      }
      setDiscount(Number(detail.discountPercent ?? detail.discount_percent) || row.discount || 0);
      setExpectedRate(Number(detail.expectedResponseRate ?? detail.expected_response_rate) || 5);
      setScheduleLocal(scheduleLocalFromApi(detail.scheduledAt ?? detail.scheduled_at));
      setTab('builder');
      toast({
        title: opts?.forSchedule ? 'Ready to schedule' : 'Editing campaign',
        description: opts?.forSchedule
          ? 'Set the date & time, then click Schedule.'
          : 'Update the message or audience, then save, schedule, or blast.',
      });
    } catch (error: any) {
      toast({
        title: 'Could not open campaign',
        description: error?.message || 'Failed to load this draft.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  }

  async function sendCampaignFromCard(row: PromotionInsightRow) {
    if (!isPersistedCampaignId(row.id) || busy) return;
    setBusy(true);
    try {
      const detail = (await api.getInsightCampaign(row.id, salonId || undefined)) as Record<string, unknown>;
      const recipients = Array.isArray(detail.recipients) ? detail.recipients : [];
      const ids = recipients
        .map((r) => {
          const rec = r as Record<string, unknown>;
          return String(rec.user_id || rec.userId || '').trim();
        })
        .filter(Boolean);
      if (!ids.length) {
        toast({
          title: 'Empty audience',
          description: 'This draft has no recipients. Open Edit and pick an audience first.',
          variant: 'destructive',
        });
        return;
      }
      const ch = channelFromApi(detail.channel);
      if (!LIVE_CHANNELS.has(ch)) {
        toast({
          title: `${ch} is not connected`,
          description: 'Open Edit and switch the channel to Email or In-app, then send.',
          variant: 'destructive',
        });
        return;
      }
      const storedEmail = detail.emailCustomization ?? detail.email_customization;
      const emailCustomization =
        ch === 'Email' && storedEmail && typeof storedEmail === 'object'
          ? {
              subject: String((storedEmail as Record<string, unknown>).subject || detail.title || row.title || ''),
              preheader: String((storedEmail as Record<string, unknown>).preheader || ''),
              headline: String((storedEmail as Record<string, unknown>).headline || ''),
              htmlBody: String((storedEmail as Record<string, unknown>).htmlBody || ''),
              ctaLabel: String((storedEmail as Record<string, unknown>).ctaLabel || ''),
              ctaUrl: String((storedEmail as Record<string, unknown>).ctaUrl || ''),
              greeting: String((storedEmail as Record<string, unknown>).greeting || ''),
            }
          : ch === 'Email'
            ? null
            : undefined;
      if (ch === 'Email' && emailCustomization && (!emailCustomization.subject || !emailCustomization.htmlBody)) {
        toast({
          title: 'Email incomplete',
          description: 'Open Edit and complete the email subject and body before sending.',
          variant: 'destructive',
        });
        return;
      }
      const result = await api.updateInsightCampaign(
        row.id,
        {
          action: 'blast',
          channel: ch,
          message: String(detail.message || row.description || '').trim(),
          title: String(detail.title || row.title || '').slice(0, 120),
          audienceKey: String(detail.audienceKey || detail.audience_key || 'all'),
          customerIds: ids,
          discountPercent: Number(detail.discountPercent ?? detail.discount_percent) || 0,
          expectedResponseRate: Number(detail.expectedResponseRate ?? detail.expected_response_rate) || 0,
          predictedRevenue: Number(detail.predictedRevenue ?? detail.predicted_revenue) || 0,
          scheduledAt: null,
          emailCustomization: emailCustomization === undefined ? undefined : emailCustomization,
        },
        salonId || undefined,
      );
      const mapped = campaignToRow(result as Record<string, unknown>);
      setSaved((prev) => [mapped, ...prev.filter((item) => item.id !== mapped.id)]);
      if (editingCampaignId === row.id) clearEditing();
      const note = typeof (result as { note?: unknown }).note === 'string' ? (result as { note: string }).note : null;
      toast({ title: 'Campaign sent', description: note || `${ids.length} customers · ${ch}` });
      setTab('history');
      void refreshCampaigns();
    } catch (error: any) {
      toast({
        title: 'Send failed',
        description: error?.message || 'Could not send this campaign.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  }

  async function submitCampaign(action: 'draft' | 'schedule' | 'blast') {
    if (busy) return;

    const isEmail = channel === 'Email';
    const plainFromEmail = isEmail ? htmlToPlainPreview(emailDraft.htmlBody) : '';
    const effectiveMessage = isEmail ? plainFromEmail || message.trim() : message.trim();

    if (isEmail) {
      if (!emailDraft.subject.trim()) {
        toast({ title: 'Subject required', description: 'Add an email subject line.', variant: 'destructive' });
        return;
      }
      if (!plainFromEmail) {
        toast({ title: 'Email body required', description: 'Write the promotional email body.', variant: 'destructive' });
        return;
      }
      // Button label + link are optional. Incomplete pairs are omitted on send.
      if (emailDraft.ctaUrl.trim() && !/^https?:\/\//i.test(emailDraft.ctaUrl.trim())) {
        toast({
          title: 'Invalid booking link',
          description: 'Button link must start with http:// or https://, or leave it blank.',
          variant: 'destructive',
        });
        return;
      }
    } else if (!effectiveMessage) {
      toast({ title: 'Message required', description: 'Write a promotion message first.', variant: 'destructive' });
      return;
    }

    if (!customerIds.length) {
      toast({
        title: undeliverableInSegment > 0 ? 'No deliverable recipients' : 'Empty audience',
        description:
          undeliverableInSegment > 0
            ? 'This segment has customers without linked accounts. Delivery needs a profile id — same rule as Customer Message.'
            : 'Pick an audience that includes at least one customer.',
        variant: 'destructive',
      });
      return;
    }
    if ((action === 'blast' || action === 'schedule') && !LIVE_CHANNELS.has(channel)) {
      toast({
        title: `${channel} is not connected`,
        description: 'WhatsApp / SMS are draft only. Switch to Email or In-app to blast or schedule.',
        variant: 'destructive',
      });
      return;
    }
    if (action === 'schedule' && !scheduleLocal) {
      toast({
        title: 'Schedule time required',
        description: 'Choose a date and time for the campaign.',
        variant: 'destructive',
      });
      return;
    }

    const payload = {
      action,
      channel,
      message: effectiveMessage,
      title: (isEmail ? emailDraft.subject.trim() : effectiveMessage).slice(0, 120),
      audienceKey: audience,
      customerIds,
      discountPercent: discount,
      expectedResponseRate: expectedRate,
      predictedRevenue: predicted,
      scheduledAt: action === 'schedule' ? new Date(scheduleLocal).toISOString() : null,
      emailCustomization: isEmail ? emailCustomizationPayload() : null,
    };

    setBusy(true);
    try {
      const result = editingCampaignId
        ? await api.updateInsightCampaign(editingCampaignId, payload, salonId || undefined)
        : await api.createInsightCampaign(payload, salonId || undefined);
      const row = campaignToRow(result as Record<string, unknown>);
      setSaved((prev) => [row, ...prev.filter((item) => item.id !== row.id)]);
      if (action === 'draft' && row.id) {
        setEditingCampaignId(String(row.id));
        setLockedCustomerIds(customerIds);
      } else {
        clearEditing();
      }
      const note = typeof (result as { note?: unknown }).note === 'string' ? (result as { note: string }).note : null;
      toast({
        title:
          action === 'blast'
            ? 'Campaign sent'
            : action === 'schedule'
              ? 'Campaign scheduled'
              : editingCampaignId
                ? 'Draft updated'
                : 'Draft saved',
        description: note || `${customerIds.length} customers · ${channel}`,
      });
      if (action !== 'draft') {
        setTab(action === 'schedule' ? 'scheduled' : 'history');
      } else {
        setTab('saved');
      }
      void refreshCampaigns();
    } catch (error: any) {
      toast({
        title: 'Campaign failed',
        description: error?.message || 'Could not save or send this campaign.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  }

  const historyStatuses = new Set(['Active', 'Sent', 'Sending', 'Failed', 'Cancelled']);
  const draftCount = saved.filter((row) => row.status === 'Draft' || row.status === 'Suggested').length;
  const scheduledCount = saved.filter((row) => row.status === 'Scheduled').length;
  const historyCount = saved.filter((row) => historyStatuses.has(row.status)).length;
  const tabCounts: Record<(typeof TAB_GUIDE)[number]['id'], number | null> = {
    builder: null,
    saved: draftCount,
    scheduled: scheduledCount,
    history: historyCount,
  };
  const activeTabGuide = TAB_GUIDE.find((item) => item.id === tab) || TAB_GUIDE[0];
  const audienceGuide = AUDIENCE_GUIDE[audience] || AUDIENCE_GUIDE.all;
  async function cancelCampaign(row: PromotionInsightRow) {
    if (!isPersistedCampaignId(row.id) || busy) return;
    if (row.status !== 'Scheduled' && row.status !== 'Draft') return;
    setBusy(true);
    try {
      const result = await api.cancelInsightCampaign(row.id, salonId || undefined);
      const mapped = campaignToRow(result as Record<string, unknown>);
      setSaved((prev) => [mapped, ...prev.filter((item) => item.id !== mapped.id)]);
      if (editingCampaignId === row.id) clearEditing();
      toast({ title: 'Campaign cancelled', description: 'Moved to History as Cancelled.' });
      setTab('history');
      void refreshCampaigns();
    } catch (error: any) {
      toast({
        title: 'Cancel failed',
        description: error?.message || 'Could not cancel this campaign.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  }

  const audienceOptions = [
    { id: 'all', label: `All customers · ${data.customers.length}` },
    { id: 'new', label: `New · ${data.customers.filter((row) => row.category === 'New').length}` },
    { id: 'loyal', label: `Loyal · ${data.customers.filter((row) => row.category === 'Loyal').length}` },
    { id: 'vip', label: `VIP · ${data.customers.filter((row) => row.category === 'VIP').length}` },
    {
      id: 'at-risk',
      label: `At-risk · ${data.customers.filter((row) => row.category === 'At-risk').length}`,
    },
  ];
  const listRows = saved.filter((row) => {
    if (tab === 'saved') return row.status === 'Draft' || row.status === 'Suggested';
    if (tab === 'scheduled') return row.status === 'Scheduled';
    return historyStatuses.has(row.status);
  });

  return (
    <div className="space-y-3">
      <div className={cn(PULSE.card, 'border-[var(--admin-blue)]/25 bg-[var(--admin-blue-soft)]/40 p-4')}>
        <p className="text-[12px] font-semibold text-[#0f172a]">How Promotions works</p>
        <ol className="mt-2 list-decimal space-y-1 pl-4 text-[12px] text-[var(--admin-muted)]">
          <li>
            <span className="font-medium text-[#0f172a]">Build</span> — choose an audience segment, set discount /
            response rate, write the message, then Blast, Schedule, or Save draft.
          </li>
          <li>
            <span className="font-medium text-[#0f172a]">Drafts</span> — reopen saved campaigns, edit, then send.
          </li>
          <li>
            <span className="font-medium text-[#0f172a]">Scheduled</span> — waiting for the send time you picked.
          </li>
          <li>
            <span className="font-medium text-[#0f172a]">History</span> — results after send (Sent / Failed).
          </li>
        </ol>
        <p className="mt-2 text-[11px] text-[var(--admin-muted)]">
          Live channels today: <span className="font-medium text-[#0f172a]">Email</span> and{' '}
          <span className="font-medium text-[#0f172a]">In-app</span>. WhatsApp / SMS are draft only (no
          blast or schedule). Audience chips match Customers (mutually exclusive). Sends go only to
          customers with a linked profile — same rule as Customer Message.
        </p>
      </div>

      <div className="border-b border-[var(--admin-border)]">
        <div className="flex flex-wrap gap-1 sm:gap-3">
          {TAB_GUIDE.map((item) => {
            const count = tabCounts[item.id];
            return (
              <button
                key={item.id}
                type="button"
                title={item.hint}
                onClick={() => setTab(item.id)}
                className={cn(
                  'border-b-2 px-1 pb-2 text-left text-[13px] transition-colors',
                  tab === item.id
                    ? 'border-[var(--admin-blue)] font-semibold text-[#0f172a]'
                    : 'border-transparent text-[var(--admin-muted)] hover:text-[#0f172a]'
                )}
              >
                {item.label}
                {count == null ? '' : ` (${count})`}
              </button>
            );
          })}
        </div>
        <p className="pb-2 pt-1.5 text-[11px] text-[var(--admin-muted)]">{activeTabGuide.hint}</p>
      </div>

      {tab === 'builder' ? (
        <div className="space-y-3">
          {editingCampaignId ? (
            <div className={cn(PULSE.card, 'flex flex-wrap items-center justify-between gap-2 p-3')}>
              <p className="text-[12px] text-[var(--admin-muted)]">
                Editing a saved campaign — Save / Schedule / Blast updates this draft instead of creating a new one.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearEditing();
                  const plain =
                    'A special offer, just for you — enjoy 10% off this week. Book now. Limited chairs available.';
                  setMessage(plain);
                  seedEmailFromPlain(plain);
                  setDiscount(10);
                  setExpectedRate(5);
                  setAudience('vip');
                  setChannel('Email');
                  setScheduleLocal(defaultScheduleLocal());
                }}
                className="rounded-full border border-[var(--admin-border)] px-3 py-1.5 text-[12px] disabled:opacity-60"
              >
                Cancel edit
              </button>
            </div>
          ) : null}

          <div className={cn(PULSE.card, 'p-4')}>
            <p className="text-[12px] font-semibold text-[#0f172a]">
              Step 1 — Who should receive this?{' '}
              <InfoTip text="Segments are calculated from live booking history under the Insights filters above." />
            </p>
            <p className="mt-1 text-[11px] text-[var(--admin-muted)]">
              Pick one audience. The selected group becomes your recipient list. Rules below match how Insights
              classifies each customer.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {audienceOptions.map((option) => (
                <PulsePill
                  key={option.id}
                  title={AUDIENCE_GUIDE[option.id]?.short}
                  active={audience === option.id && !lockedCustomerIds}
                  onClick={() => {
                    setAudience(option.id);
                    setLockedCustomerIds(null);
                  }}
                >
                  {option.label}
                </PulsePill>
              ))}
            </div>

            <div className="mt-3 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-medium text-[#0f172a]">
                    Selected: {audienceOptions.find((row) => row.id === audience)?.label || audience} ·{' '}
                    {audienceSize} deliverable
                    {segmentSize !== audienceSize ? ` · ${segmentSize} in segment` : ''}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--admin-muted)]">{audienceGuide.detail}</p>
                  {undeliverableInSegment > 0 ? (
                    <p className="mt-1 text-[11px] text-[#8A5A3C]">
                      {undeliverableInSegment} customer{undeliverableInSegment === 1 ? '' : 's'} in this
                      segment {undeliverableInSegment === 1 ? 'has' : 'have'} no linked account and will
                      not be messaged.
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  disabled={viewCustomerRows.length === 0}
                  onClick={() => {
                    setCustomersPage(1);
                    setCustomersOpen(true);
                  }}
                  className="shrink-0 rounded-full border border-[var(--admin-border)] bg-white px-3 py-1.5 text-[12px] font-medium text-[#0f172a] hover:border-[var(--admin-blue)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  View customers ({viewCustomerRows.length})
                </button>
              </div>
              <div className="mt-3 border-t border-[var(--admin-border)] pt-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--admin-muted)]">
                  How {audienceGuide.label} is calculated
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-[var(--admin-muted)]">
                  {audienceGuide.rules.map((rule) => (
                    <li key={rule}>
                      <span className="text-[#334155]">{rule}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(['new', 'loyal', 'vip', 'at-risk'] as const).map((key) => {
                const guide = AUDIENCE_GUIDE[key];
                const active = audience === key && !lockedCustomerIds;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setAudience(key);
                      setLockedCustomerIds(null);
                    }}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-left transition-colors',
                      active
                        ? 'border-[var(--admin-blue)] bg-[var(--admin-blue-soft)]/50'
                        : 'border-[var(--admin-border)] bg-white hover:border-[var(--admin-blue)]/50'
                    )}
                  >
                    <p className="text-[12px] font-semibold text-[#0f172a]">{guide.label}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--admin-muted)]">{guide.short}</p>
                  </button>
                );
              })}
            </div>

            {lockedCustomerIds?.length ? (
              <p className="mt-2 text-[11px] text-[var(--admin-muted)]">
                Using {lockedCustomerIds.length} recipients saved on this campaign. Click an audience pill to rebuild
                from live filters.
              </p>
            ) : null}
          </div>

          <div className={cn(PULSE.card, 'p-4')}>
            <p className="text-[12px] font-semibold">
              Step 2 — Estimate impact{' '}
              <InfoTip text="Planning numbers only — they do not change pricing or charge customers." />
            </p>
            <p className="mt-1 text-[11px] text-[var(--admin-muted)]">
              Optional planning math. Adjust response rate and discount to see predicted responses and revenue before
              you send.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="text-[12px] text-[var(--admin-muted)]">
                Expected response rate (%)
                <input
                  type="number"
                  value={expectedRate}
                  onChange={(event) => setExpectedRate(Number(event.target.value) || 0)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
                />
              </label>
              <label className="text-[12px] text-[var(--admin-muted)]">
                Discount offered (%)
                <input
                  type="number"
                  value={discount}
                  onChange={(event) => setDiscount(Number(event.target.value) || 0)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
                />
              </label>
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-y-2 text-[13px] sm:grid-cols-2">
              <div className="flex justify-between border-b border-[var(--admin-border)] py-1.5 sm:col-span-2">
                <dt className="text-[var(--admin-muted)]">Deliverable audience</dt>
                <dd>{audienceSize} customers</dd>
              </div>
              <div className="flex justify-between border-b border-[var(--admin-border)] py-1.5 sm:col-span-2">
                <dt className="text-[var(--admin-muted)]">Expected responses</dt>
                <dd>{expectedResponsesLabel} customers</dd>
              </div>
              <div className="flex justify-between border-b border-[var(--admin-border)] py-1.5 sm:col-span-2">
                <dt className="text-[var(--admin-muted)]">Estimated discount on expected responses</dt>
                <dd>{formatCurrency(convertFromUSD(estimatedCost))}</dd>
              </div>
              <div className="flex justify-between border-b border-[var(--admin-border)] py-1.5 sm:col-span-2">
                <dt className="text-[var(--admin-muted)]">Discount offered</dt>
                <dd>{discount}%</dd>
              </div>
              <div className="flex justify-between border-b border-[var(--admin-border)] py-1.5 sm:col-span-2">
                <dt className="text-[var(--admin-muted)]">Estimated ticket per customer (after discount)</dt>
                <dd>{formatCurrency(convertFromUSD(ticketAfter))}</dd>
              </div>
              <div className="flex justify-between py-1.5 sm:col-span-2">
                <dt className="font-semibold">Total predicted revenue</dt>
                <dd className="font-semibold">{formatCurrency(convertFromUSD(predicted))}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[11px] text-[var(--admin-muted)]">
              Estimate only — based on this audience&apos;s historical average ticket and your stated response rate.
            </p>
          </div>

          <div className={cn(PULSE.card, 'p-4')}>
            <p className="text-[12px] font-semibold">
              Step 3 — Write the message{' '}
              <InfoTip text="Email and In-app can blast or schedule now. WhatsApp and SMS are draft only until connected." />
            </p>
            <p className="mt-1 text-[11px] text-[var(--admin-muted)]">
              Choose a channel, then compose. Email opens the full branded editor; other channels use a short text
              message.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {CHANNELS.map((item) => (
                <PulsePill
                  key={item}
                  title={CHANNEL_GUIDE[item]}
                  active={channel === item}
                  onClick={() => {
                    if (item === 'Email' && channel !== 'Email') {
                      seedEmailFromPlain(message);
                    } else if (item !== 'Email' && channel === 'Email') {
                      const plain = htmlToPlainPreview(emailDraft.htmlBody);
                      if (plain) setMessage(plain.slice(0, 600));
                    }
                    setChannel(item);
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {item}
                    {!LIVE_CHANNELS.has(item) ? (
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]',
                          channel === item ? 'bg-white/20 text-white' : 'bg-[#F8F1DE] text-[#8A6A2A]'
                        )}
                      >
                        Upcoming
                      </span>
                    ) : null}
                  </span>
                </PulsePill>
              ))}
            </div>
            <p
              className={cn(
                'mt-2 text-[11px]',
                LIVE_CHANNELS.has(channel) ? 'text-[var(--admin-muted)]' : 'text-[#8A5A3C]'
              )}
            >
              {CHANNEL_GUIDE[channel]}
            </p>

            {channel === 'Email' ? (
              <PromoEmailComposer
                value={emailDraft}
                discountPercent={discount}
                onChange={(next) => {
                  setEmailDraft(next);
                  const plain = htmlToPlainPreview(next.htmlBody);
                  if (plain) setMessage(plain.slice(0, 4000));
                }}
              />
            ) : (
              <>
                <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]">
                  {channel} message
                </p>
                <textarea
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  rows={3}
                  maxLength={600}
                  className="mt-1 w-full rounded-xl border border-[var(--admin-border)] p-3 text-sm outline-none focus:border-[var(--admin-blue)]"
                />
                <p className="mt-1 text-right text-[11px] text-[var(--admin-muted)]">{message.length} / 600</p>
              </>
            )}
          </div>

          <div className={cn(PULSE.card, 'p-4')}>
            <p className="text-[12px] font-semibold">
              Step 4 — Send or save{' '}
              <InfoTip text="Blast sends immediately. Schedule waits for the date/time. Draft saves without sending." />
            </p>
            <p className="mt-1 text-[11px] text-[var(--admin-muted)]">
              Ready for {audienceSize} recipient{audienceSize === 1 ? '' : 's'} via {channel}
              {viewingAll ? ' · brand-wide audience' : ' · selected branch'}.
            </p>
            <label className="mt-3 block text-[12px] text-[var(--admin-muted)]">
              Schedule date &amp; time <span className="font-normal">(only needed for Schedule)</span>
              <input
                type="datetime-local"
                value={scheduleLocal}
                onChange={(event) => setScheduleLocal(event.target.value)}
                className="mt-1 h-9 w-full max-w-sm rounded-lg border border-[var(--admin-border)] px-3 text-sm text-[#0f172a]"
              />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !LIVE_CHANNELS.has(channel)}
                title={
                  LIVE_CHANNELS.has(channel)
                    ? 'Send this campaign to the selected audience right now'
                    : `${channel} can only be saved as a draft until the channel is connected`
                }
                onClick={() => void submitCampaign('blast')}
                className="rounded-full bg-[var(--admin-blue)] px-4 py-2 text-[13px] font-medium text-[#ffffff] disabled:opacity-60"
              >
                {busy ? 'Working…' : 'Blast now'}
              </button>
              <button
                type="button"
                disabled={busy || !LIVE_CHANNELS.has(channel)}
                title={
                  LIVE_CHANNELS.has(channel)
                    ? 'Queue this campaign for the date and time above'
                    : `${channel} can only be saved as a draft until the channel is connected`
                }
                onClick={() => void submitCampaign('schedule')}
                className="rounded-full border border-[var(--admin-border)] px-4 py-2 text-[13px] disabled:opacity-60"
              >
                Schedule
              </button>
              <button
                type="button"
                disabled={busy}
                title="Save without sending so you can edit later"
                onClick={() => void submitCampaign('draft')}
                className="rounded-full border border-[var(--admin-border)] px-4 py-2 text-[13px] disabled:opacity-60"
              >
                {editingCampaignId ? 'Update draft' : 'Save as draft'}
              </button>
            </div>
            <ul className="mt-2 space-y-0.5 text-[11px] text-[var(--admin-muted)]">
              <li>
                <span className="font-medium text-[#0f172a]">Blast now</span> — send immediately (Email / In-app only).
              </li>
              <li>
                <span className="font-medium text-[#0f172a]">Schedule</span> — send later at the date/time above
                (Email / In-app only).
              </li>
              <li>
                <span className="font-medium text-[#0f172a]">Save as draft</span> — keep working; nothing is sent yet
                (all channels, including WhatsApp / SMS).
              </li>
            </ul>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className={cn(PULSE.card, 'px-4 py-3')}>
            <p className="text-[12px] font-medium text-[#0f172a]">{activeTabGuide.label.replace(/^\d+\s·\s/, '')}</p>
            <p className="mt-0.5 text-[11px] text-[var(--admin-muted)]">{activeTabGuide.hint}</p>
            {tab === 'saved' ? (
              <p className="mt-1 text-[11px] text-[var(--admin-muted)]">
                Use <span className="font-medium text-[#0f172a]">Edit</span> to change a draft,{' '}
                <span className="font-medium text-[#0f172a]">Send now</span> to blast it, or{' '}
                <span className="font-medium text-[#0f172a]">Use in builder</span> for a suggested promo.
              </p>
            ) : null}
            {tab === 'scheduled' ? (
              <p className="mt-1 text-[11px] text-[var(--admin-muted)]">
                Scheduled campaigns send automatically at their time. You can Edit, Send now early, or Cancel
                schedule.
              </p>
            ) : null}
            {tab === 'history' ? (
              <p className="mt-1 text-[11px] text-[var(--admin-muted)]">
                <span className="font-medium text-[#0f172a]">Sent</span> means delivery finished.{' '}
                <span className="font-medium text-[#0f172a]">Failed</span> means every recipient failed (often invalid
                demo emails). <span className="font-medium text-[#0f172a]">Cancelled</span> means stopped before send.
              </p>
            ) : null}
          </div>

          {listRows.length === 0 ? (
            <div className={cn(PULSE.card, 'p-6 text-center')}>
              <p className="text-[13px] font-medium text-[#0f172a]">
                {tab === 'saved'
                  ? 'No drafts yet'
                  : tab === 'scheduled'
                    ? 'Nothing scheduled'
                    : 'No campaign history yet'}
              </p>
              <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
                {tab === 'saved'
                  ? 'Go to Build, compose a campaign, then click Save as draft.'
                  : tab === 'scheduled'
                    ? 'Go to Build, set a date/time, then click Schedule.'
                    : 'Go to Build and click Blast now to create your first send.'}
              </p>
              <button
                type="button"
                onClick={() => setTab('builder')}
                className="mt-3 rounded-full bg-[var(--admin-blue)] px-4 py-2 text-[12px] font-medium text-white"
              >
                Open Build
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {listRows.map((row) => {
                const isSuggested = row.status === 'Suggested';
                const canEditSend =
                  isPersistedCampaignId(row.id) && (row.status === 'Draft' || row.status === 'Scheduled');
                return (
                  <div key={row.id} className={cn(PULSE.card, 'p-4')}>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="rounded-full bg-[var(--admin-blue-soft)] px-2 py-0.5" title="Audience segment used">
                        Audience: {row.category}
                      </span>
                      <span title="Campaign status">{row.status}</span>
                    </div>
                    <h3 className="mt-2 font-semibold">{row.title}</h3>
                    <p className="mt-1 text-[13px] text-[var(--admin-muted)]">{row.description}</p>
                    <p className="mt-3 text-[13px]">
                      {row.discount}% · {formatCurrency(convertFromUSD(row.expected))} predicted
                      {row.target ? ` · ${row.target} customers` : ''}
                    </p>
                    {isSuggested || canEditSend ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {isSuggested ? (
                          <button
                            type="button"
                            disabled={busy}
                            title="Load this suggestion into the Build tab"
                            onClick={() => applySuggestionToBuilder(row)}
                            className="rounded-full bg-[var(--admin-blue)] px-3 py-1.5 text-[12px] font-medium text-[#ffffff] disabled:opacity-60"
                          >
                            Use in builder
                          </button>
                        ) : null}
                        {canEditSend ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              title="Open in Build to change audience, message, or timing"
                              onClick={() => void loadCampaignIntoBuilder(row)}
                              className="rounded-full border border-[var(--admin-border)] px-3 py-1.5 text-[12px] disabled:opacity-60"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              title="Send this campaign immediately"
                              onClick={() => void sendCampaignFromCard(row)}
                              className="rounded-full bg-[var(--admin-blue)] px-3 py-1.5 text-[12px] font-medium text-[#ffffff] disabled:opacity-60"
                            >
                              Send now
                            </button>
                            {row.status === 'Draft' ? (
                              <button
                                type="button"
                                disabled={busy}
                                title="Open in Build and set a future send time (Email / In-app)"
                                onClick={() => void loadCampaignIntoBuilder(row, { forSchedule: true })}
                                className="rounded-full border border-[var(--admin-border)] px-3 py-1.5 text-[12px] disabled:opacity-60"
                              >
                                Schedule
                              </button>
                            ) : null}
                            <button
                              type="button"
                              disabled={busy}
                              title={
                                row.status === 'Scheduled'
                                  ? 'Cancel this scheduled send'
                                  : 'Cancel this draft'
                              }
                              onClick={() => void cancelCampaign(row)}
                              className="rounded-full border border-[var(--admin-border)] px-3 py-1.5 text-[12px] text-[#8A5A3C] disabled:opacity-60"
                            >
                              {row.status === 'Scheduled' ? 'Cancel schedule' : 'Cancel draft'}
                            </button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <Dialog open={customersOpen} onOpenChange={setCustomersOpen}>
        <DialogContent
          allowOutsideClose
          className="max-h-[90vh] w-full max-w-3xl overflow-hidden border-[var(--admin-border)] bg-white p-0 sm:rounded-2xl"
        >
          <DialogHeader className="border-b border-[var(--admin-border)] px-5 py-4 text-left">
            <DialogTitle className="text-base font-semibold text-[#0f172a]">
              {audienceGuide.label} customers · {viewCustomerRows.length}
            </DialogTitle>
            <p className="text-[12px] text-[var(--admin-muted)]">{audienceGuide.short}</p>
            <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[11px] text-[var(--admin-muted)]">
              {audienceGuide.rules.map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
          </DialogHeader>

          <div className="max-h-[52vh] overflow-auto px-5 py-3">
            {viewCustomerRows.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-[var(--admin-muted)]">
                No customers in this segment for the current Insights filters.
              </p>
            ) : (
              <table className="w-full min-w-[640px] border-collapse text-left text-[12px]">
                <thead className="sticky top-0 bg-white text-[11px] uppercase tracking-[0.06em] text-[var(--admin-muted)]">
                  <tr className="border-b border-[var(--admin-border)]">
                    <th className="py-2 pr-3 font-semibold">Customer</th>
                    <th className="py-2 pr-3 font-semibold">Segment</th>
                    <th className="py-2 pr-3 font-semibold">Visits</th>
                    <th className="py-2 pr-3 font-semibold">Service LTV</th>
                    <th className="py-2 pr-3 font-semibold">Lifetime value</th>
                    <th className="py-2 pr-3 font-semibold">Last visit</th>
                    <th className="py-2 font-semibold">Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedCustomers.map((row) => (
                    <tr key={row.id} className="border-b border-[var(--admin-border)]/70 align-top">
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-[#0f172a]">{row.name || 'Customer'}</p>
                        <p className="text-[11px] text-[var(--admin-muted)]">
                          {row.referenceId || row.phone || '—'}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-[#334155]">
                        {row.category || row.segment || '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-[#334155]">{row.visits}</td>
                      <td className="py-2.5 pr-3 text-[#334155]">
                        {formatCurrency(convertFromUSD(row.serviceLifetimeValue || 0))}
                      </td>
                      <td className="py-2.5 pr-3 text-[#334155]">
                        {formatCurrency(convertFromUSD(row.lifetimeValue || 0))}
                      </td>
                      <td className="py-2.5 pr-3 text-[#334155]">
                        {row.lastVisit || '—'}
                        {row.daysSinceVisit != null ? (
                          <span className="block text-[11px] text-[var(--admin-muted)]">
                            {row.daysSinceVisit}d ago
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 text-[#334155]">
                        {row.health === 'critical'
                          ? 'Critical'
                          : row.health === 'at_risk'
                            ? 'At-risk'
                            : row.health === 'watch'
                              ? 'Watch'
                              : 'Healthy'}
                        <span className="block text-[11px] text-[var(--admin-muted)]">
                          score {Math.round(row.riskScore || 0)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--admin-border)] px-5 py-3">
            <p className="text-[11px] text-[var(--admin-muted)]">
              Showing{' '}
              {viewCustomerRows.length === 0
                ? '0'
                : `${(Math.min(customersPage, customersPageCount) - 1) * CUSTOMERS_PAGE_SIZE + 1}–${Math.min(
                    Math.min(customersPage, customersPageCount) * CUSTOMERS_PAGE_SIZE,
                    viewCustomerRows.length
                  )}`}{' '}
              of {viewCustomerRows.length} · {CUSTOMERS_PAGE_SIZE} per page
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={customersPage <= 1}
                onClick={() => setCustomersPage((page) => Math.max(1, page - 1))}
                className="rounded-full border border-[var(--admin-border)] px-3 py-1.5 text-[12px] disabled:opacity-40"
              >
                Previous
              </button>
              <span className="text-[12px] text-[#0f172a]">
                Page {Math.min(customersPage, customersPageCount)} / {customersPageCount}
              </span>
              <button
                type="button"
                disabled={customersPage >= customersPageCount}
                onClick={() => setCustomersPage((page) => Math.min(customersPageCount, page + 1))}
                className="rounded-full border border-[var(--admin-border)] px-3 py-1.5 text-[12px] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
