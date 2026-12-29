'use client';

import { useEffect, useMemo, useState } from 'react';
import { format, subMonths } from 'date-fns';
import { X } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { PulseRiskBadge } from '@/components/insights/pulse/theme';
import {
  DEFAULT_PROMO_EMAIL,
  PromoEmailComposer,
  htmlToPlainPreview,
  type PromoEmailDraft,
} from '@/components/insights/pulse/PromoEmailComposer';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';
import { api } from '@/lib/api-client';
import { FORM_LIMITS } from '@/lib/form-limits';
import type { InsightsComputed, ServiceInsightRow } from '@/lib/insights/types';
import { cn } from '@/lib/utils';

type ServiceTab = 'overview' | 'trend' | 'ratings' | 'message';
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
      'Sends the branded email to customers who saved this service as a favorite (via salon SMTP).',
  },
  {
    id: 'inapp',
    label: 'In-App',
    live: true,
    guide: 'Sends a push notification to customers who saved this service and have an account.',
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

function channelApiLabel(channel: MessageChannel): string {
  if (channel === 'inapp') return 'In-app';
  if (channel === 'whatsapp') return 'WhatsApp';
  if (channel === 'sms') return 'SMS';
  return 'Email';
}

function MetricCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">{label}</p>
      <div className="mt-1.5 text-[22px] font-semibold leading-none tracking-tight text-[#0f172a]">
        {children}
      </div>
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

export function ServiceDrawer({
  open,
  onOpenChange,
  service,
  data,
  initialTab = 'overview',
  onFindFavorites,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service: ServiceInsightRow | null;
  data: InsightsComputed;
  initialTab?: ServiceTab;
  onFindFavorites?: (serviceName: string) => void;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { salonId } = useSalon();
  const { toast } = useToast();
  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const [tab, setTab] = useState<ServiceTab>(initialTab);
  const [channel, setChannel] = useState<MessageChannel>('email');
  const [pushTitle, setPushTitle] = useState('');
  const [message, setMessage] = useState('');
  const [emailDraft, setEmailDraft] = useState<PromoEmailDraft>(DEFAULT_PROMO_EMAIL);
  const [sending, setSending] = useState(false);
  const [favoriterIds, setFavoriterIds] = useState<string[]>([]);
  const [favoritersLoading, setFavoritersLoading] = useState(false);

  const relatedAppointments = useMemo(() => {
    if (!service) return [];
    const needle = service.name.toLowerCase();
    return data.appointments.filter((row) =>
      row.serviceName
        .split(',')
        .map((part) => part.trim().toLowerCase())
        .includes(needle)
    );
  }, [service, data.appointments]);

  const performers = useMemo(() => {
    const counts = new Map<string, number>();
    relatedAppointments.forEach((row) => {
      if (!row.professionalName || row.professionalName === 'Unassigned') return;
      counts.set(row.professionalName, (counts.get(row.professionalName) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name]) => name);
  }, [relatedAppointments]);

  const bookedAlongside = useMemo(() => {
    if (!service) return [];
    const counts = new Map<string, number>();
    relatedAppointments.forEach((row) => {
      row.serviceName
        .split(',')
        .map((part) => part.trim())
        .filter((name) => name && name.toLowerCase() !== service.name.toLowerCase())
        .forEach((name) => counts.set(name, (counts.get(name) || 0) + 1));
    });
    if (counts.size === 0) {
      data.services
        .filter((row) => row.category === service.category && row.id !== service.id)
        .slice(0, 3)
        .forEach((row) => counts.set(row.name, 1));
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name);
  }, [relatedAppointments, service, data.services]);

  const monthlyTrend = useMemo(() => {
    if (!service) return [];
    const now = new Date();
    return Array.from({ length: 6 }).map((_, index) => {
      const date = subMonths(now, 5 - index);
      const key = format(date, 'yyyy-MM');
      const value = relatedAppointments.filter((row) => (row.date || '').startsWith(key)).length;
      return { label: `M-${5 - index}`, value };
    });
  }, [service, relatedAppointments]);

  const categoryAvgRevenuePerHour = useMemo(() => {
    if (!service) return 0;
    const peers = data.services.filter((row) => row.category === service.category);
    if (!peers.length) return service.revenuePerHour;
    return peers.reduce((sum, row) => sum + row.revenuePerHour, 0) / peers.length;
  }, [service, data.services]);

  const reviews = useMemo(() => {
    if (!service) return [];
    const needle = service.name.toLowerCase();
    return data.reviewFeed.filter((row) => row.serviceName.toLowerCase().includes(needle));
  }, [service, data.reviewFeed]);

  const averageRating = reviews.length
    ? reviews.reduce((sum, row) => sum + row.rating, 0) / reviews.length
    : 0;

  const savedCount = Math.max(service?.favorites || 0, favoriterIds.length);

  useEffect(() => {
    if (!open || !service) return;
    setTab(initialTab);
    setChannel('email');
    const subjectLine = `Your saved favorite: ${service.name}`;
    const bodyPlain = `You saved ${service.name} as a favorite — book this week and enjoy 10% off.`;
    setPushTitle(subjectLine);
    setMessage(bodyPlain);
    setEmailDraft({
      subject: subjectLine,
      preheader: 'Limited chairs this week — book while the offer lasts.',
      headline: subjectLine,
      greeting: 'Hi {{first_name}},',
      htmlBody: `<p>${bodyPlain}</p>`,
      ctaLabel: '',
      ctaUrl: '',
    });
  }, [open, service, initialTab]);

  useEffect(() => {
    if (!open || !service) return;
    let cancelled = false;
    (async () => {
      setFavoritersLoading(true);
      try {
        const result = await api.serviceFavoriters(service.id, salonId || undefined);
        if (cancelled) return;
        setFavoriterIds(Array.isArray(result?.userIds) ? result.userIds.map(String) : []);
      } catch (error) {
        console.error('Failed to load service favoriters', error);
        if (!cancelled) setFavoriterIds([]);
      } finally {
        if (!cancelled) setFavoritersLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, service, salonId]);

  async function handleSend() {
    if (!service) return;
    const meta = CHANNELS.find((item) => item.id === channel);
    const isLive = Boolean(meta?.live);
    const isEmail = channel === 'email';
    const audience = favoriterIds;

    if (!audience.length) {
      toast({
        title: 'No favorites yet',
        description: `No customers have saved ${service.name} as a favorite in this salon scope.`,
        variant: 'destructive',
      });
      return;
    }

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
      const plainFromEmail = isEmail ? htmlToPlainPreview(emailDraft.htmlBody) : '';
      const label = emailDraft.ctaLabel.trim();
      const url = emailDraft.ctaUrl.trim();
      const hasCta = Boolean(label && url);
      const result = await api.createInsightCampaign(
        {
          action: isLive ? 'blast' : 'draft',
          channel: channelApiLabel(channel),
          message: isEmail ? plainFromEmail : message.trim(),
          title: (isEmail ? emailDraft.subject : pushTitle).trim().slice(0, 120),
          audienceKey: 'service_favorites',
          customerIds: audience,
          discountPercent: 10,
          expectedResponseRate: 0,
          predictedRevenue: 0,
          scheduledAt: null,
          emailCustomization: isEmail
            ? {
                subject: emailDraft.subject.trim(),
                preheader: emailDraft.preheader.trim(),
                headline: emailDraft.headline.trim(),
                htmlBody: emailDraft.htmlBody,
                ctaLabel: hasCta ? label : '',
                ctaUrl: hasCta ? url : '',
                greeting: emailDraft.greeting.trim() || 'Hi {{first_name}},',
              }
            : null,
        },
        salonId || undefined
      );
      const note = typeof (result as { note?: unknown }).note === 'string' ? (result as { note: string }).note : null;
      if (!isLive) {
        toast({
          title: `${meta?.label} draft saved`,
          description:
            note ||
            `${meta?.label} delivery is Upcoming. Draft saved for ${audience.length} favoriter${
              audience.length === 1 ? '' : 's'
            } of ${service.name}.`,
        });
      } else {
        toast({
          title: isEmail ? 'Email sent to favorites' : 'Push sent to favorites',
          description:
            note ||
            `${audience.length} customer${audience.length === 1 ? '' : 's'} who saved ${service.name}.`,
        });
      }
    } catch (error: unknown) {
      const errMessage = error instanceof Error ? error.message : 'Could not message favorites.';
      toast({ title: 'Send failed', description: errMessage, variant: 'destructive' });
    } finally {
      setSending(false);
    }
  }

  if (!service) return null;

  const last = monthlyTrend[monthlyTrend.length - 1]?.value || 0;
  const prev = monthlyTrend[monthlyTrend.length - 2]?.value || 0;
  const delta = last - prev;
  const aboveCategory = service.revenuePerHour >= categoryAvgRevenuePerHour;
  const activeChannel = CHANNELS.find((item) => item.id === channel) || CHANNELS[0];

  const tabs: Array<{ id: ServiceTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'trend', label: 'Trend & Analysis' },
    { id: 'ratings', label: 'Ratings' },
    { id: 'message', label: 'Message favorites' },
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
                  {service.name}
                </SheetTitle>
                <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
                  {[
                    service.category,
                    money(service.priceFrom),
                    `${service.duration || 0} min`,
                    `${savedCount} favorites`,
                  ].join(' · ')}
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
                  <MetricCard label="Price">{money(service.priceFrom)}</MetricCard>
                  <MetricCard label="Duration">{service.duration || 0} min</MetricCard>
                  <MetricCard label="Revenue / hour">{money(service.revenuePerHour)}</MetricCard>
                  <MetricCard label="Status">
                    <div className="pt-1">
                      <PulseRiskBadge risk={service.health} />
                    </div>
                  </MetricCard>
                </div>

                <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-blue-soft)]/70 px-3 py-3 text-[13px] leading-5 text-[#475569]">
                  {service.category} catalogue item.{' '}
                  {savedCount > 0
                    ? `${savedCount} customer${savedCount === 1 ? '' : 's'} saved this as a favorite.`
                    : 'No customers have saved this as a favorite yet.'}
                  {service.savedNotBooked > 0
                    ? ` ${service.savedNotBooked} cancelled booking${service.savedNotBooked === 1 ? '' : 's'} in the current window.`
                    : ''}
                </div>

                <div>
                  <h3 className="text-[14px] font-semibold text-[#0f172a]">Performed by</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(performers.length ? performers : ['—']).map((name) => (
                      <span
                        key={name}
                        className="rounded-full bg-[var(--admin-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--admin-muted)]"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-[14px] font-semibold text-[#0f172a]">Often booked alongside</h3>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(bookedAlongside.length ? bookedAlongside : ['—']).map((name) => (
                      <span
                        key={name}
                        className="rounded-full bg-[var(--admin-blue-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--admin-muted)]"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            ) : null}

            {tab === 'trend' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--admin-border)] bg-white p-3">
                  <div className="h-40 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyTrend} barSize={28}>
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 10, fill: 'var(--admin-muted)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          contentStyle={{ borderRadius: 12, borderColor: 'var(--admin-border)', fontSize: 12 }}
                        />
                        <Bar dataKey="value" fill="var(--admin-blue)" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-1 text-center text-[11px] text-[var(--admin-muted)]">
                    Monthly booking count, last 6 months.
                  </p>
                </div>

                <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-blue-soft)]/80 px-3 py-3 text-[13px] leading-5 text-[#475569]">
                  {delta >= 0
                    ? `Momentum is positive — up ${delta} booking${delta === 1 ? '' : 's'} last month vs. the month before.`
                    : `Momentum is soft — down ${Math.abs(delta)} booking${
                        Math.abs(delta) === 1 ? '' : 's'
                      } last month vs. the month before.`}
                </div>

                <p className="text-[13px] leading-6 text-[#475569]">
                  This service earns {money(service.revenuePerHour)}/hr vs. a {service.category} category average of{' '}
                  {money(categoryAvgRevenuePerHour)}/hr — {aboveCategory ? 'above' : 'below'} average for its category.
                </p>

                <button
                  type="button"
                  onClick={() => {
                    onFindFavorites?.(service.name);
                    onOpenChange(false);
                  }}
                  className="w-full rounded-full bg-[var(--admin-blue)] px-4 py-3 text-[13px] font-semibold text-white hover:opacity-90"
                >
                  Find customers whose favorite is this service →
                </button>
              </div>
            ) : null}

            {tab === 'ratings' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2.5">
                  <MetricCard label="Average rating">
                    {reviews.length ? (
                      <span className="flex items-center gap-2 text-[18px]">
                        {averageRating.toFixed(1)} <Stars value={averageRating} />
                      </span>
                    ) : (
                      '—'
                    )}
                  </MetricCard>
                  <MetricCard label="Total reviews">{reviews.length}</MetricCard>
                </div>

                <div className="space-y-0 divide-y divide-[var(--admin-border)]">
                  {reviews.length === 0 ? (
                    <p className="py-8 text-center text-[13px] text-[var(--admin-muted)]">No reviews recorded yet.</p>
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
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}

            {tab === 'message' ? (
              <div className="space-y-4">
                <p className="text-[12px] text-[var(--admin-muted)]">
                  Message customers who saved <span className="font-medium text-[#0f172a]">{service.name}</span> as a
                  favorite
                  {favoritersLoading
                    ? '…'
                    : ` (${savedCount} recipient${savedCount === 1 ? '' : 's'})`}.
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
                    discountPercent={10}
                    previewFirstName="Sara"
                    previewFullName="Sara Khan"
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
                        In-App delivers as a <span className="font-semibold text-[#0f172a]">push notification</span> to
                        each favoriter’s app inbox.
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
                  </div>
                )}

                <button
                  type="button"
                  disabled={sending || favoritersLoading}
                  onClick={() => void handleSend()}
                  className={cn(
                    'w-full rounded-xl px-4 py-3 text-sm font-semibold text-white transition',
                    'bg-[#3A2F4A] hover:bg-[#2F253C] disabled:opacity-60'
                  )}
                >
                  {sending
                    ? 'Sending…'
                    : channel === 'email'
                      ? `Send email to ${savedCount} favorites`
                      : channel === 'inapp'
                        ? `Send push to ${savedCount} favorites`
                        : `Save ${activeChannel.label} draft for ${savedCount} · Upcoming`}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
