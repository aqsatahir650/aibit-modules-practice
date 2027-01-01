'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { InfoTip, PulseRiskBadge } from '@/components/insights/pulse/theme';
import {
  DEFAULT_PROMO_EMAIL,
  PromoEmailComposer,
  htmlToPlainPreview,
  type PromoEmailDraft,
} from '@/components/insights/pulse/PromoEmailComposer';
import { useCurrency } from '@/lib/currency-context';
import { useToast } from '@/hooks/use-toast';
import { FORM_LIMITS } from '@/lib/form-limits';
import type { InsightsComputed, ProfessionalInsightRow } from '@/lib/insights/types';
import { cn } from '@/lib/utils';

type ProTab = 'overview' | 'clients' | 'ratings' | 'message';
type MessageChannel = 'email' | 'inapp' | 'whatsapp' | 'sms';

const CHANNELS: Array<{
  id: MessageChannel;
  label: string;
  live: boolean;
  badge?: string;
  guide: string;
}> = [
  {
    id: 'email',
    label: 'Email',
    live: true,
    guide:
      'Branded email template for this professional — subject, preheader, headline, rich body, and optional booking button.',
  },
  {
    id: 'inapp',
    label: 'In-App',
    live: true,
    guide: 'Push-style notification draft for this professional (title + body). Delivery uses the staff inbox path when linked.',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp',
    live: false,
    badge: 'Upcoming',
    guide: 'Compose now — WhatsApp delivery is Upcoming until the Business API is connected.',
  },
  {
    id: 'sms',
    label: 'SMS',
    live: false,
    badge: 'Upcoming',
    guide: 'Compose now — SMS delivery is Upcoming until the gateway is connected.',
  },
];

function MetricCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">{label}</p>
      <div className="mt-1.5 text-[22px] font-semibold leading-none text-[#0f172a]">{children}</div>
    </div>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="text-[var(--admin-blue)]" aria-label={`${value} stars`}>
      {Array.from({ length: 5 }).map((_, index) => (
        <span key={index} className={index < Math.round(value) ? undefined : 'text-[var(--admin-border)]'}>
          ★
        </span>
      ))}
    </span>
  );
}

function riskPoints(pro: ProfessionalInsightRow) {
  const utilPts =
    pro.utilization >= 90 ? 4 : pro.utilization >= 75 ? 8 : pro.utilization >= 45 ? 18 : 40;
  const ratingPts = pro.rating >= 4.5 ? 5 : pro.rating >= 4 ? 15 : pro.rating >= 3.5 ? 35 : 55;
  const prior = pro.priorRevenue || 0;
  const trendPts =
    prior <= 0
      ? 10
      : pro.revenue >= prior
        ? 8
        : Math.min(40, Math.round(((prior - pro.revenue) / prior) * 60));
  const avoidancePts = Math.max(0, Math.round(100 - pro.repeatRate) > 70 ? 20 : 0);
  const total = Math.min(
    100,
    Math.round(utilPts * 0.25 + ratingPts * 0.35 + trendPts * 0.3 + avoidancePts * 0.1)
  );
  return {
    utilization: utilPts,
    rating: ratingPts,
    trend: trendPts,
    avoidance: avoidancePts,
    total,
  };
}

export function ProfessionalDrawer({
  open,
  onOpenChange,
  professional,
  data,
  initialTab = 'overview',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  professional: ProfessionalInsightRow | null;
  data: InsightsComputed;
  initialTab?: ProTab;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { toast } = useToast();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const [tab, setTab] = useState<ProTab>(initialTab);
  const [channel, setChannel] = useState<MessageChannel>('email');
  const [pushTitle, setPushTitle] = useState('');
  const [message, setMessage] = useState('');
  const [emailDraft, setEmailDraft] = useState<PromoEmailDraft>(DEFAULT_PROMO_EMAIL);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open || !professional) return;
    setTab(initialTab);
    setChannel('email');
    const firstName = professional.name.split(' ')[0] || 'there';
    const idle = Math.max(0, professional.availableHours - professional.bookedHours);
    const subjectLine = `Open chair time this week, ${firstName}`;
    const bodyPlain = `You have about ${idle.toFixed(0)}h of open chair time this week (utilization ${professional.utilization.toFixed(1)}%). Want us to push a client offer to fill it?`;
    setPushTitle(subjectLine);
    setMessage(`Hi ${firstName},\n\n${bodyPlain}\n\n— Salon`);
    setEmailDraft({
      subject: subjectLine,
      preheader: 'We can help fill open chair time with a targeted client offer.',
      headline: subjectLine,
      greeting: `Hi ${firstName},`,
      htmlBody: `<p>${bodyPlain}</p>`,
      ctaLabel: '',
      ctaUrl: '',
    });
  }, [open, professional, initialTab]);

  const clients = useMemo(() => {
    if (!professional) return [];
    const map = new Map<
      string,
      { name: string; visits: number; spent: number; services: Set<string> }
    >();
    data.appointments
      .filter((row) => row.professionalName === professional.name)
      .forEach((row) => {
        const key = row.customerId || row.customerName;
        const current = map.get(key) || {
          name: row.customerName,
          visits: 0,
          spent: 0,
          services: new Set<string>(),
        };
        current.visits += 1;
        current.spent += row.amount;
        row.serviceName
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          .forEach((service) => current.services.add(service));
        map.set(key, current);
      });
    return Array.from(map.values())
      .map((row) => ({
        name: row.name,
        visits: row.visits,
        spent: row.spent,
        services: Array.from(row.services),
      }))
      .sort((a, b) => b.spent - a.spent);
  }, [professional, data.appointments]);

  const reviews = useMemo(() => {
    if (!professional) return [];
    return data.reviewFeed
      .filter((row) => row.professionalId === professional.id)
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [professional, data.reviewFeed]);

  async function handleSend() {
    if (!professional) return;
    const meta = CHANNELS.find((item) => item.id === channel);
    const isLive = Boolean(meta?.live);
    const isEmail = channel === 'email';

    if (isEmail) {
      const plain = htmlToPlainPreview(emailDraft.htmlBody);
      if (!emailDraft.subject.trim()) {
        toast({ title: 'Subject required', description: 'Add an email subject line.', variant: 'destructive' });
        return;
      }
      if (!plain) {
        toast({ title: 'Email body required', description: 'Write the email body before sending.', variant: 'destructive' });
        return;
      }
      const ctaUrl = emailDraft.ctaUrl.trim();
      if (ctaUrl && !/^https?:\/\//i.test(ctaUrl)) {
        toast({
          title: 'Invalid booking link',
          description: 'Button link must start with http:// or https://, or leave it blank.',
          variant: 'destructive',
        });
        return;
      }
    } else {
      if (pushTitle.trim().length < FORM_LIMITS.messageSubject.min) {
        toast({
          title: 'Title too short',
          description: `Use at least ${FORM_LIMITS.messageSubject.min} characters for the title.`,
          variant: 'destructive',
        });
        return;
      }
      if (message.trim().length < FORM_LIMITS.messageBody.min) {
        toast({
          title: 'Message too short',
          description: `Write at least ${FORM_LIMITS.messageBody.min} characters for the message.`,
          variant: 'destructive',
        });
        return;
      }
    }

    setSending(true);
    try {
      if (!isLive) {
        toast({
          title: `${meta?.label} draft saved`,
          description: `${meta?.label} delivery is Upcoming. Draft kept for ${professional.name} until the channel is connected.`,
        });
        return;
      }
      if (isEmail) {
        toast({
          title: 'Email draft ready',
          description: professional.email
            ? `Branded email prepared for ${professional.name} (${professional.email}).`
            : `Branded email prepared for ${professional.name}. Add a staff email on their profile to deliver later.`,
        });
        return;
      }
      toast({
        title: 'Push notification ready',
        description: `In-app push prepared for ${professional.name}.`,
      });
    } finally {
      setSending(false);
    }
  }

  if (!professional) return null;

  const points = riskPoints(professional);
  const idleHours = Math.max(0, professional.availableHours - professional.bookedHours);
  const firstName = professional.name.split(' ')[0] || 'there';
  const activeChannel = CHANNELS.find((item) => item.id === channel) || CHANNELS[0];
  const ratingTrend =
    professional.trend === 'Improving'
      ? 'Rising'
      : professional.trend === 'Declining'
        ? 'Falling'
        : 'Stable';

  const tabs: Array<{ id: ProTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'clients', label: 'Clients' },
    { id: 'ratings', label: 'Ratings' },
    { id: 'message', label: 'Message' },
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn(
          'w-full overflow-y-auto border-l border-[var(--admin-border)] bg-white p-0 [&>button]:hidden',
          tab === 'message' ? 'sm:max-w-3xl' : 'sm:max-w-md'
        )}
      >
        <div className="flex min-h-full flex-col">
          <div className="border-b border-[var(--admin-border)] px-5 pb-3 pt-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <SheetTitle className="font-serif text-[28px] font-semibold leading-tight tracking-tight text-[#0f172a]">
                  {professional.name}
                </SheetTitle>
                <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
                  {[
                    professional.band || professional.occupancy,
                    professional.role,
                    professional.salonName,
                    `${professional.uniqueCustomers} clients`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => onOpenChange(false)}
                className="rounded-md p-1 text-[var(--admin-muted)] transition hover:bg-[var(--admin-canvas)] hover:text-[#0f172a]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex gap-4 overflow-x-auto border-b border-[var(--admin-border)]">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'whitespace-nowrap border-b-2 pb-2.5 text-[13px] transition-colors',
                    tab === item.id
                      ? 'border-[#0f172a] font-semibold text-[#0f172a]'
                      : 'border-transparent text-[var(--admin-muted)] hover:text-[#0f172a]'
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-4 px-5 py-4">
            {tab === 'overview' ? (
              <>
                <div className="grid grid-cols-2 gap-2.5">
                  <MetricCard label="Revenue">{money(professional.revenue)}</MetricCard>
                  <MetricCard label="Revenue / hour">{money(professional.revenuePerHour)}</MetricCard>
                  <MetricCard label="Utilization">{professional.utilization.toFixed(1)}%</MetricCard>
                  <MetricCard label="Status">
                    <div className="pt-1">
                      <PulseRiskBadge risk={professional.risk} />
                    </div>
                  </MetricCard>
                </div>

                <p className="text-[13px] leading-6 text-[#475569]">
                  Scheduled {professional.availableHours.toFixed(0)}h · Booked {professional.bookedHours.toFixed(0)}h →{' '}
                  {idleHours.toFixed(0)}h idle ({money(professional.idleTimeLoss)} idle-time opportunity). Served{' '}
                  {professional.uniqueCustomers} customers across {professional.serviceCount} services in this window.
                </p>

                <div>
                  <h3 className="text-[14px] font-semibold text-[#0f172a]">
                    Risk breakdown <InfoTip text="Points contribute to the professional risk score." />
                  </h3>
                  <dl className="mt-2 space-y-1.5 text-[13px] text-[#475569]">
                    <div className="flex justify-between gap-3 border-b border-[var(--admin-border)] py-1.5">
                      <dt>Utilization ({professional.utilization.toFixed(1)}%)</dt>
                      <dd>{points.utilization} pts</dd>
                    </div>
                    <div className="flex justify-between gap-3 border-b border-[var(--admin-border)] py-1.5">
                      <dt>Rating ({professional.rating.toFixed(1)}/5)</dt>
                      <dd>{points.rating} pts</dd>
                    </div>
                    <div className="flex justify-between gap-3 border-b border-[var(--admin-border)] py-1.5">
                      <dt>
                        Revenue trend ({money(professional.revenue)} vs {money(professional.priorRevenue)} prior)
                      </dt>
                      <dd>{points.trend} pts</dd>
                    </div>
                    <div className="flex justify-between gap-3 border-b border-[var(--admin-border)] py-1.5">
                      <dt>Customer avoidance ({professional.repeatRate.toFixed(1)}% repeat)</dt>
                      <dd>{points.avoidance} pts</dd>
                    </div>
                    <div className="flex justify-between gap-3 py-1.5 font-semibold text-[#0f172a]">
                      <dt>Total risk score</dt>
                      <dd>{points.total} / 100</dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <h3 className="text-[14px] font-semibold text-[#0f172a]">Specializations</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(professional.specializations.length ? professional.specializations : ['General']).map((item) => (
                      <span
                        key={item}
                        className="rounded-full bg-[var(--admin-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--admin-muted)]"
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            ) : null}

            {tab === 'clients' ? (
              <div className="overflow-x-auto rounded-xl border border-[var(--admin-border)] bg-white">
                <table className="w-full min-w-[420px] text-left">
                  <thead>
                    <tr className="border-b border-[var(--admin-border)]">
                      {['Client', 'Visits w/ them', 'Spent w/ them', 'Services received'].map((label) => (
                        <th
                          key={label}
                          className="px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--admin-muted)]"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {clients.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-8 text-center text-[13px] text-[var(--admin-muted)]">
                          No clients in the current filter window.
                        </td>
                      </tr>
                    ) : (
                      clients.map((row) => (
                        <tr key={row.name} className="border-b border-[var(--admin-border)] last:border-0">
                          <td className="px-3 py-3 text-[13px] font-medium text-[#0f172a]">{row.name}</td>
                          <td className="px-3 py-3 text-[13px] text-[#475569]">{row.visits}</td>
                          <td className="px-3 py-3 text-[13px] text-[#475569]">{money(row.spent)}</td>
                          <td className="px-3 py-3 text-[12px] text-[var(--admin-muted)]">
                            {row.services.slice(0, 3).join(', ')}
                            {row.services.length > 3 ? ` +${row.services.length - 3}` : ''}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : null}

            {tab === 'ratings' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5">
                  <MetricCard label="Average rating">
                    <span className="flex items-center gap-2 text-[18px]">
                      {professional.rating.toFixed(1)} <Stars value={professional.rating} />
                    </span>
                  </MetricCard>
                  <MetricCard label="Trend">
                    <span className="flex items-center gap-1 text-[16px]">
                      {ratingTrend}
                      <InfoTip text="Compared with the prior period revenue trend signal." />
                    </span>
                  </MetricCard>
                </div>

                <div className="space-y-0 divide-y divide-[var(--admin-border)]">
                  {reviews.length === 0 ? (
                    <p className="py-8 text-center text-[13px] text-[var(--admin-muted)]">
                      No reviews for this professional yet.
                    </p>
                  ) : (
                    reviews.map((row) => (
                      <div key={row.id} className="py-3">
                        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--admin-muted)]">
                          <span>{row.date}</span>
                          <Stars value={row.rating} />
                          <span className="font-medium text-[#0f172a]">{row.reviewerName}</span>
                        </div>
                        {row.text ? (
                          <p className="mt-1.5 text-[13px] leading-5 text-[#475569]">&ldquo;{row.text}&rdquo;</p>
                        ) : null}
                        {row.serviceName ? (
                          <p className="mt-1 text-[12px] text-[var(--admin-muted)]">— for {row.serviceName}</p>
                        ) : null}
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}

            {tab === 'message' ? (
              <div className="space-y-4">
                <p className="text-[12px] text-[var(--admin-muted)]">
                  Choose a channel, then compose. Email opens the branded editor; In-App is a push notification draft;
                  WhatsApp and SMS stay selectable with an Upcoming tag.
                </p>

                <div className="flex flex-wrap gap-2">
                  {CHANNELS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      title={item.guide}
                      onClick={() => {
                        if (item.id === 'email' && channel !== 'email') {
                          const plain = message.trim();
                          if (plain && !htmlToPlainPreview(emailDraft.htmlBody)) {
                            setEmailDraft((prev) => ({
                              ...prev,
                              htmlBody: `<p>${plain.replace(/\n/g, '<br/>')}</p>`,
                            }));
                          }
                        } else if (item.id !== 'email' && channel === 'email') {
                          const plain = htmlToPlainPreview(emailDraft.htmlBody);
                          if (plain) setMessage(plain.slice(0, FORM_LIMITS.messageBody.max));
                          if (emailDraft.subject.trim()) setPushTitle(emailDraft.subject.trim());
                        }
                        setChannel(item.id);
                      }}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition',
                        channel === item.id
                          ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white'
                          : 'border-[var(--admin-border)] bg-white text-[#0f172a] hover:border-[var(--admin-blue)]'
                      )}
                    >
                      {item.label}
                      {item.badge ? (
                        <span
                          className={cn(
                            'rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em]',
                            channel === item.id ? 'bg-white/20 text-white' : 'bg-[#F8F1DE] text-[#8A6A2A]'
                          )}
                        >
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>

                <p
                  className={cn(
                    'text-[12px] leading-relaxed',
                    activeChannel.live ? 'text-[var(--admin-muted)]' : 'text-[#8A5A3C]'
                  )}
                >
                  {activeChannel.guide}
                </p>

                {channel === 'email' ? (
                  <PromoEmailComposer
                    value={emailDraft}
                    discountPercent={0}
                    previewFirstName={firstName}
                    previewFullName={professional.name}
                    previewHeightClass="h-[460px]"
                    splitAt="md"
                    onChange={(next) => {
                      setEmailDraft(next);
                      const plain = htmlToPlainPreview(next.htmlBody);
                      if (plain) setMessage(plain.slice(0, FORM_LIMITS.messageBody.max));
                    }}
                  />
                ) : (
                  <div className="space-y-3">
                    {channel === 'inapp' ? (
                      <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-2.5 text-[12px] text-[var(--admin-muted)]">
                        In-App delivers as a <span className="font-semibold text-[#0f172a]">push notification</span> draft
                        for <span className="font-semibold text-[#0f172a]">{professional.name}</span>.
                      </div>
                    ) : null}

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--admin-muted)]">
                          {channel === 'inapp' ? 'Push title' : 'Title'}
                        </label>
                        <span className="text-[11px] text-[var(--admin-muted)]">
                          {pushTitle.length} / {FORM_LIMITS.messageSubject.max}
                        </span>
                      </div>
                      <input
                        value={pushTitle}
                        onChange={(event) =>
                          setPushTitle(event.target.value.slice(0, FORM_LIMITS.messageSubject.max))
                        }
                        maxLength={FORM_LIMITS.messageSubject.max}
                        className="h-10 w-full rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 text-[13px] text-[#0f172a] outline-none focus:border-[var(--admin-blue)]"
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--admin-muted)]">
                          {channel === 'inapp' ? 'Push body' : `${activeChannel.label} message`}
                        </label>
                        <span className="text-[11px] text-[var(--admin-muted)]">
                          {message.length} / {FORM_LIMITS.messageBody.max}
                        </span>
                      </div>
                      <Textarea
                        value={message}
                        onChange={(event) =>
                          setMessage(event.target.value.slice(0, FORM_LIMITS.messageBody.max))
                        }
                        rows={6}
                        maxLength={FORM_LIMITS.messageBody.max}
                        className="resize-none rounded-xl border-[var(--admin-border)] bg-[var(--admin-canvas)] text-[13px] text-[#0f172a] focus-visible:ring-[var(--admin-blue)]"
                      />
                    </div>

                    {channel === 'inapp' ? (
                      <div className="rounded-xl border border-[var(--admin-border)] bg-white px-3 py-3">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--admin-muted)]">
                          Push preview
                        </p>
                        <p className="mt-2 text-[13px] font-semibold text-[#0f172a]">
                          {pushTitle.trim() || 'Notification title'}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--admin-muted)]">
                          {message.trim() || 'Notification body will appear here…'}
                        </p>
                      </div>
                    ) : null}
                  </div>
                )}

                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void handleSend()}
                  className={cn(
                    'w-full rounded-xl px-4 py-3 text-sm font-semibold text-white transition',
                    'bg-[#3A2F4A] hover:bg-[#2F253C] disabled:opacity-60'
                  )}
                >
                  {sending
                    ? 'Sending…'
                    : channel === 'email'
                      ? 'Prepare email draft'
                      : channel === 'inapp'
                        ? 'Prepare push notification'
                        : `Save ${activeChannel.label} draft · Upcoming`}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
