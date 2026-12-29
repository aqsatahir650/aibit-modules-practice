'use client';

import { useEffect, useMemo, useState } from 'react';
import { format, differenceInCalendarDays, differenceInYears, subMonths, startOfMonth } from 'date-fns';
import { AlertTriangle, ExternalLink, Star, X } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { PULSE, PulseRiskBadge } from '@/components/insights/pulse/theme';
import {
  DEFAULT_PROMO_EMAIL,
  PromoEmailComposer,
  htmlToPlainPreview,
  type PromoEmailDraft,
} from '@/components/insights/pulse/PromoEmailComposer';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';
import { api, asList } from '@/lib/api-client';
import { FORM_LIMITS } from '@/lib/form-limits';
import { cn } from '@/lib/utils';
import type {
  AppointmentInsightRow,
  CustomerInsightRow,
  InsightsComputed,
} from '@/lib/insights/types';

type TabKey = 'overview' | 'history' | 'trend' | 'ratings' | 'message';
type MessageChannel = 'email' | 'inapp' | 'whatsapp' | 'sms';

type RatingRow = {
  id: string;
  date: string;
  rating: number;
  service: string;
  professional: string;
  text: string;
};

const TABS: Array<{ id: TabKey; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'history', label: 'History' },
  { id: 'trend', label: 'Trend' },
  { id: 'ratings', label: 'Ratings Given' },
  { id: 'message', label: 'Message' },
];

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
      'Delivers to this customer’s email via salon SMTP. Full branded template — subject, preheader, headline, rich body, and optional booking button.',
  },
  {
    id: 'inapp',
    label: 'In-App',
    live: true,
    guide: 'Sends a push notification into the customer’s salon app inbox (requires a linked account).',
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

function customerMatchesAppointment(customer: CustomerInsightRow, row: AppointmentInsightRow): boolean {
  if (row.customerId === customer.id) return true;
  if (customer.userId) {
    if (row.userId === customer.userId) return true;
    if (row.customerId === `u:${customer.userId}` || row.customerId === `p:${customer.userId}`) return true;
  }
  if (customer.profileId) {
    if (row.profileId === customer.profileId) return true;
    if (row.customerId === `p:${customer.profileId}` || row.customerId === `u:${customer.profileId}`) return true;
  }
  return false;
}

function formatGenderLabel(gender: string | null | undefined): string {
  const raw = String(gender || '').trim().toLowerCase();
  if (raw === 'male' || raw === 'female' || raw === 'other') return raw;
  return '—';
}

function ageBand(dateOfBirth: string | null): string | null {
  if (!dateOfBirth) return null;
  const years = differenceInYears(new Date(), new Date(`${dateOfBirth}T00:00:00`));
  if (!Number.isFinite(years) || years < 0) return null;
  if (years < 18) return 'Under 18';
  if (years <= 24) return '18-24';
  if (years <= 34) return '25-34';
  if (years <= 44) return '35-44';
  if (years <= 54) return '45-54';
  return '55+';
}

function formatJoined(date: string | null): string {
  if (!date) return 'joined recently';
  try {
    return `joined ${format(new Date(`${date}T00:00:00`), 'MMM d, yyyy')}`;
  } catch {
    return 'joined recently';
  }
}

function isPaid(appt: AppointmentInsightRow): boolean {
  const state = (appt.paymentState || '').toUpperCase();
  const label = (appt.paymentLabel || '').toLowerCase();
  if (state === 'NOT_COLLECTED' || state === 'UNPAID') return false;
  if (label.includes('unpaid') || label.includes('outstanding') || label.includes('due')) return false;
  if (label.includes('paid') || label.includes('cash') || label.includes('card') || label.includes('stripe')) return true;
  return state === 'COLLECTED' || state === 'PAID' || state === 'SETTLED';
}

function MetricCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)] px-3 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">{label}</p>
      <div className="mt-1.5 text-[22px] font-semibold leading-none text-[#0f172a]">{children}</div>
    </div>
  );
}

function ProfileCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--admin-border)] bg-white px-3 py-3">
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--admin-muted)]">{label}</p>
      <div className="mt-1.5 text-sm font-medium text-[#0f172a]">{children}</div>
    </div>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <div className="flex items-center gap-0.5">
      {Array.from({ length: 5 }).map((_, index) => (
        <Star
          key={index}
          className={cn(
            'h-3.5 w-3.5',
            index < Math.round(rating) ? 'fill-[var(--admin-blue)] text-[var(--admin-blue)]' : 'text-[var(--admin-border)]'
          )}
        />
      ))}
    </div>
  );
}

export function CustomerInsightsDrawer({
  open,
  onOpenChange,
  customer,
  data,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: CustomerInsightRow | null;
  data: InsightsComputed;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { salonId } = useSalon();
  const { toast } = useToast();
  const [tab, setTab] = useState<TabKey>('overview');
  const [channel, setChannel] = useState<MessageChannel>('email');
  const [pushTitle, setPushTitle] = useState('');
  const [message, setMessage] = useState('');
  const [emailDraft, setEmailDraft] = useState<PromoEmailDraft>(DEFAULT_PROMO_EMAIL);
  const [sending, setSending] = useState(false);
  const [ratings, setRatings] = useState<RatingRow[]>([]);
  const [ratingsLoading, setRatingsLoading] = useState(false);

  const appointments = useMemo(() => {
    if (!customer) return [] as AppointmentInsightRow[];
    const source = data.lifetimeAppointments?.length ? data.lifetimeAppointments : data.appointments;
    return source
      .filter((row) => customerMatchesAppointment(customer, row))
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [customer, data.lifetimeAppointments, data.appointments]);

  const homeSalon = useMemo(() => {
    if (!customer) return '—';
    return appointments.find((row) => row.salonName)?.salonName || 'Home salon';
  }, [customer, appointments]);

  const joinedDate = useMemo(() => {
    if (!appointments.length) return null;
    return appointments.reduce((earliest, row) => (row.date < earliest ? row.date : earliest), appointments[0].date);
  }, [appointments]);

  const relatedAlerts = useMemo(() => {
    if (!customer) return [];
    return data.alerts.filter(
      (row) =>
        row.entityId === customer.id ||
        row.customerName === customer.name ||
        (customer.userId && row.userId === customer.userId) ||
        (customer.profileId && row.profileId === customer.profileId)
    );
  }, [customer, data.alerts]);

  const riskFactors = useMemo(() => {
    if (!customer) return [] as Array<{ label: string; points: number }>;
    const factors: Array<{ label: string; points: number }> = [];
    const days = customer.daysSinceVisit ?? 0;

    if (customer.visits >= 2 && days >= 45) {
      factors.push({
        label: 'Visit frequency is declining',
        points: Math.min(100, Math.round((days / 60) * 70)),
      });
    }
    if (relatedAlerts.some((row) => /rating|review/i.test(`${row.alert} ${row.reason}`))) {
      factors.push({ label: 'Left a low rating recently', points: 60 });
    }
    if (days > 0) {
      const cadence = Math.max(30, Math.round((customer.visits > 1 ? days : 60) * 0.9));
      if (days >= cadence * 0.9) {
        factors.push({
          label: 'Overdue for rebooking relative to their usual rhythm',
          points: Math.min(80, Math.round((days / cadence) * 34)),
        });
      }
    }
    if (customer.cancellationRate >= 20) {
      factors.push({
        label: 'Elevated cancellation rate',
        points: Math.min(70, Math.round(customer.cancellationRate)),
      });
    }
    if (!factors.length && (customer.health === 'at_risk' || customer.health === 'critical')) {
      factors.push({ label: 'Engagement signals below healthy range', points: customer.riskScore || 40 });
    }
    return factors.sort((a, b) => b.points - a.points).slice(0, 4);
  }, [customer, relatedAlerts]);

  const riskBanner = useMemo(() => {
    if (!customer) return null;
    const days = customer.daysSinceVisit;
    if (days == null) return null;
    const cadence = Math.max(30, customer.visits > 1 ? Math.round(days * 0.85) : 60);
    const multiple = cadence > 0 ? (days / cadence).toFixed(1) : '1.0';
    const label =
      customer.health === 'critical'
        ? 'Critical'
        : customer.health === 'at_risk'
          ? 'At-Risk'
          : customer.health === 'watch'
            ? 'Watch'
            : null;
    if (!label) return null;
    return `Usually rebooks every ~${cadence} days — it's been ${days} days (${multiple}x their rhythm). Flagged ${label}.`;
  }, [customer]);

  const trendSeries = useMemo(() => {
    const months = Array.from({ length: 6 }).map((_, index) => {
      const date = startOfMonth(subMonths(new Date(), 5 - index));
      return {
        key: format(date, 'yyyy-MM'),
        label: `M-${5 - index}`,
        value: 0,
        visits: 0,
      };
    });
    const byKey = Object.fromEntries(months.map((row) => [row.key, row]));
    appointments.forEach((appt) => {
      const key = appt.date.slice(0, 7);
      if (!byKey[key]) return;
      byKey[key].value += Number(appt.amount || appt.listPrice || 0);
      byKey[key].visits += 1;
    });
    return months;
  }, [appointments]);

  const visitFrequencyNote = useMemo(() => {
    if (!customer) return 'No visit history yet.';
    const now = new Date();
    const recent = appointments.filter((row) => {
      const days = differenceInCalendarDays(now, new Date(`${row.date}T00:00:00`));
      return days >= 0 && days <= 90;
    }).length;
    const prior = appointments.filter((row) => {
      const days = differenceInCalendarDays(now, new Date(`${row.date}T00:00:00`));
      return days > 90 && days <= 180;
    }).length;
    if (prior === 0 && recent === 0) return 'Visit frequency: No recent visits recorded.';
    if (prior === 0) return `Visit frequency: ${recent} visit${recent === 1 ? '' : 's'} in the last 90 days.`;
    const delta = Math.round(((recent - prior) / prior) * 100);
    const direction = delta < 0 ? 'Decreasing' : delta > 0 ? 'Increasing' : 'Stable';
    return `Visit frequency: ${direction} (${delta > 0 ? '+' : ''}${delta}%) — ${recent} visits in the last 90 days vs. ${prior} in the 90 days before that.`;
  }, [customer, appointments]);

  useEffect(() => {
    if (!open || !customer) return;
    setTab('overview');
    setChannel('email');
    const firstName = customer.name.split(' ')[0] || 'there';
    const serviceHint =
      customer.favoriteService && customer.favoriteService !== '—' && customer.favoriteService !== 'Unassigned'
        ? customer.favoriteService
        : 'next visit';
    const subjectLine = `We saved a spot for you, ${firstName}`;
    const bodyPlain = `We'd love to see you again. Book your favorite ${serviceHint} this week and enjoy 10% off.`;
    setPushTitle(subjectLine);
    setMessage(`Hi ${firstName},\n\n${bodyPlain}\n\nWarmly,\nThe salon team`);
    setEmailDraft({
      subject: subjectLine,
      preheader: 'Limited chairs this week — book while the offer lasts.',
      headline: subjectLine,
      greeting: `Hi ${firstName},`,
      htmlBody: `<p>${bodyPlain}</p>`,
      // Button is optional — leave blank to omit the CTA from the email.
      ctaLabel: '',
      ctaUrl: '',
    });
  }, [open, customer]);

  useEffect(() => {
    if (!open || !customer || tab !== 'ratings') return;
    let cancelled = false;
    (async () => {
      setRatingsLoading(true);
      try {
        const rows = asList<Record<string, unknown>>(await api.reviews(salonId || undefined));
        if (cancelled) return;
        const userId = customer.userId || customer.profileId;
        const filtered = rows
          .filter((row) => {
            if (row.is_hidden) return false;
            const uid = String(row.user_id || row.userId || '');
            return userId ? uid === userId : String(row.reviewer_name || '') === customer.name;
          })
          .map((row) => {
            const appt = appointments.find((item) => item.id === String(row.appointment_id || ''));
            return {
              id: String(row.id),
              date: String(row.created_at || '').slice(0, 10),
              rating: Number(row.rating || 0),
              service: appt?.serviceName || 'Service',
              professional: appt?.professionalName || 'Professional',
              text: String(row.review_text || '').trim() || 'No written feedback.',
            } satisfies RatingRow;
          })
          .sort((a, b) => b.date.localeCompare(a.date));
        setRatings(filtered);
      } catch (error) {
        console.error('Failed to load customer ratings', error);
        if (!cancelled) setRatings([]);
      } finally {
        if (!cancelled) setRatingsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, customer, tab, salonId, appointments]);

  async function sendMessage() {
    if (!customer) return;
    const userId = customer.userId || customer.profileId;
    const meta = CHANNELS.find((item) => item.id === channel);
    const isLive = Boolean(meta?.live);
    const isEmail = channel === 'email';

    if (!userId) {
      toast({
        title: 'No linked account',
        description: 'This customer has no profile id for delivery. Update their customer record first.',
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
      // Button label + link are optional. Only validate URL shape when a link is provided.
      const ctaUrl = emailDraft.ctaUrl.trim();
      if (ctaUrl && !/^https?:\/\//i.test(ctaUrl)) {
        toast({
          title: 'Invalid booking link',
          description: 'Button link must start with http:// or https://, or leave it blank.',
          variant: 'destructive',
        });
        return;
      }
      if (!customer.email) {
        toast({
          title: 'No email on file',
          description: 'This customer has no email address — update their profile before sending.',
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
      const result = await api.createInsightCampaign(
        {
          // WhatsApp / SMS stay fully usable as drafts; Email + In-App blast now.
          action: isLive ? 'blast' : 'draft',
          channel: channelApiLabel(channel),
          message: isEmail ? plainFromEmail : message.trim(),
          title: (isEmail ? emailDraft.subject : pushTitle).trim().slice(0, 120),
          audienceKey: 'customer',
          customerIds: [userId],
          discountPercent: 10,
          expectedResponseRate: 0,
          predictedRevenue: 0,
          scheduledAt: null,
          emailCustomization: isEmail
            ? (() => {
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
              })()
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
            `${meta?.label} delivery is Upcoming. Draft kept in Promotions so you can send when the channel is connected.`,
        });
      } else {
        toast({
          title: isEmail ? 'Email sent' : 'Push notification sent',
          description:
            note ||
            (isEmail
              ? `Branded email queued for ${customer.name}${customer.email ? ` (${customer.email})` : ''}.`
              : `In-app push delivered to ${customer.name}.`),
        });
      }
    } catch (error: unknown) {
      const errMessage = error instanceof Error ? error.message : 'Could not send this message.';
      toast({
        title: 'Send failed',
        description: errMessage,
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  }

  const money = (amount: number) => formatCurrency(convertFromUSD(amount));
  const genderLine = customer
    ? [formatGenderLabel(customer.gender) !== '—' ? formatGenderLabel(customer.gender) : null, ageBand(customer.dateOfBirth)]
        .filter(Boolean)
        .join(', ') || '—'
    : '—';
  const favoriteProfessional =
    customer?.preferredProfessional &&
    customer.preferredProfessional !== 'Unassigned' &&
    customer.preferredProfessional !== '—'
      ? customer.preferredProfessional
      : appointments.find((row) => row.professionalName && row.professionalName !== 'Unassigned')
          ?.professionalName || '—';
  const favoriteService =
    customer?.favoriteService && customer.favoriteService !== '—' && customer.favoriteService !== 'Unassigned'
      ? customer.favoriteService
      : appointments.find((row) => row.serviceName)?.serviceName || '—';
  const lifetimeVisitCount = useMemo(() => {
    const completed = appointments.filter((row) => /completed/i.test(row.status)).length;
    return completed > 0 ? completed : customer?.visits || 0;
  }, [appointments, customer?.visits]);
  const firstName = customer?.name.split(' ')[0] || 'there';
  const activeChannel = CHANNELS.find((item) => item.id === channel) || CHANNELS[0];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn(
          'w-full overflow-y-auto border-l border-[var(--admin-border)] bg-white p-0 [&>button]:hidden',
          tab === 'message' ? 'sm:max-w-3xl' : 'sm:max-w-md'
        )}
      >
        {customer ? (
          <div className="flex min-h-full flex-col">
            <div className="border-b border-[var(--admin-border)] px-5 pb-3 pt-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <SheetTitle className="font-serif text-[28px] font-semibold leading-tight tracking-tight text-[#0f172a]">
                    {customer.name}
                  </SheetTitle>
                  <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
                    {[customer.category || customer.segment, homeSalon, `${lifetimeVisitCount} visits`, formatJoined(joinedDate)]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  className="rounded-md p-1 text-[var(--admin-muted)] transition hover:bg-[var(--admin-canvas)] hover:text-[#0f172a]"
                  aria-label="Close"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 flex gap-4 overflow-x-auto border-b border-[var(--admin-border)]">
                {TABS.map((item) => (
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
              {tab === 'overview' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <MetricCard label="Lifetime Value">{money(customer.lifetimeValue)}</MetricCard>
                    <MetricCard label="Service LTV">{money(customer.serviceLifetimeValue)}</MetricCard>
                    <MetricCard label="Avg Ticket">{money(customer.avgTicket)}</MetricCard>
                    <MetricCard label="Total Visits">{lifetimeVisitCount}</MetricCard>
                    <MetricCard label="Risk Status">
                      <div className="pt-1">
                        <PulseRiskBadge risk={customer.health} />
                      </div>
                    </MetricCard>
                  </div>

                  {riskBanner ? (
                    <div className="flex items-start gap-2 rounded-xl border border-[var(--admin-border)] bg-[#F7F3ED] px-3 py-2.5 text-[12px] text-[#5C534A]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#B5523A]" />
                      <p>{riskBanner}</p>
                    </div>
                  ) : null}

                  {riskFactors.length > 0 ? (
                    <div>
                      <p className="mb-2 text-[13px] font-semibold text-[#0f172a]">
                        Why {customer.gender?.toLowerCase() === 'male' ? "he's" : "she's"} flagged{' '}
                        {customer.health === 'critical'
                          ? 'Critical'
                          : customer.health === 'at_risk'
                            ? 'At-Risk'
                            : 'Watch'}
                      </p>
                      <div className="space-y-2">
                        {riskFactors.map((factor) => (
                          <div
                            key={factor.label}
                            className="flex items-center justify-between gap-3 text-[13px] text-[#3D342C]"
                          >
                            <span>{factor.label}</span>
                            <span className="shrink-0 font-semibold text-[#0f172a]">{factor.points} pts</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-2 gap-2.5">
                    <ProfileCard label="Gender">{genderLine}</ProfileCard>
                    <ProfileCard label="Home Salon">{homeSalon}</ProfileCard>
                    <ProfileCard label="Favorite Service">{favoriteService}</ProfileCard>
                    <ProfileCard label="Favorite Professional">
                      <span className="inline-flex items-center gap-1">
                        {favoriteProfessional}
                        {favoriteProfessional !== '—' ? (
                          <ExternalLink className="h-3 w-3 text-[var(--admin-muted)]" />
                        ) : null}
                      </span>
                    </ProfileCard>
                  </div>
                </>
              )}

              {tab === 'history' && (
                <div className="space-y-0 divide-y divide-[var(--admin-border)]">
                  {appointments.length === 0 ? (
                    <p className="py-8 text-center text-sm text-[var(--admin-muted)]">No appointment history yet.</p>
                  ) : (
                    appointments.map((appt) => {
                      const paid = isPaid(appt);
                      const statusLabel = String(appt.status || '').trim() || (paid ? 'Completed' : 'Open');
                      return (
                        <div key={appt.id} className="flex items-start justify-between gap-3 py-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[13px] font-medium text-[#0f172a]">
                                {format(new Date(`${appt.date}T00:00:00`), 'MMM d, yyyy')}
                              </span>
                              <span className="rounded-full bg-[var(--admin-canvas)] px-2 py-0.5 text-[10px] font-semibold text-[var(--admin-muted)]">
                                {statusLabel}
                              </span>
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                                  paid
                                    ? 'bg-[#EAF6EE] text-[#2F7A4A]'
                                    : 'bg-[#F8E8E2] text-[#B5523A]'
                                )}
                              >
                                {paid ? 'Paid' : 'Unpaid'}
                              </span>
                            </div>
                            <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
                              {appt.serviceName} — with{' '}
                              {appt.professionalName && appt.professionalName !== 'Unassigned'
                                ? appt.professionalName
                                : '—'}
                            </p>
                          </div>
                          <p className="shrink-0 text-[13px] font-semibold text-[#0f172a]">
                            {money(Number(appt.amount || 0) > 0 ? appt.amount : appt.listPrice)}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {tab === 'trend' && (
                <div className="space-y-4">
                  <div>
                    <p className="mb-3 text-[13px] font-semibold text-[#0f172a]">Monthly spend, last 6 months</p>
                    <div className="h-44 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={trendSeries} barSize={26}>
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 11, fill: 'var(--admin-muted)' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis hide />
                          <Tooltip
                            formatter={(value: number) => [money(value), 'Spend']}
                            contentStyle={{ borderRadius: 12, borderColor: 'var(--admin-border)', fontSize: 12 }}
                          />
                          <Bar dataKey="value" fill="var(--admin-blue)" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <p className="text-[12px] leading-relaxed text-[var(--admin-muted)]">{visitFrequencyNote}</p>
                </div>
              )}

              {tab === 'ratings' && (
                <div className="space-y-0 divide-y divide-[var(--admin-border)]">
                  {ratingsLoading ? (
                    <p className="py-8 text-center text-sm text-[var(--admin-muted)]">Loading ratings…</p>
                  ) : ratings.length === 0 ? (
                    <p className="py-8 text-center text-sm text-[var(--admin-muted)]">No ratings given yet.</p>
                  ) : (
                    ratings.map((row) => (
                      <div key={row.id} className="py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-medium text-[#0f172a]">
                            {row.date
                              ? format(new Date(`${row.date}T00:00:00`), 'MMM d, yyyy')
                              : '—'}
                          </span>
                          <Stars rating={row.rating} />
                        </div>
                        <p className="mt-1 text-[12px] text-[var(--admin-muted)]">
                          {row.service} with {row.professional}.
                          {row.text ? ` “${row.text}”` : ''}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {tab === 'message' && (
                <div className="space-y-4">
                  <p className="text-[12px] text-[var(--admin-muted)]">
                    Choose a channel, then compose. Email opens the full branded editor; In-App sends a push notification;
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
                              channel === item.id
                                ? 'bg-white/20 text-white'
                                : 'bg-[#F8F1DE] text-[#8A6A2A]'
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
                      previewFirstName={firstName}
                      previewFullName={customer.name}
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
                          In-App delivers as a <span className="font-semibold text-[#0f172a]">push notification</span> to{' '}
                          <span className="font-semibold text-[#0f172a]">{customer.name}</span>
                          {customer.userId || customer.profileId
                            ? '’s app inbox.'
                            : ' — link a customer account first.'}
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
                          placeholder={channel === 'inapp' ? 'Notification title' : 'Message title'}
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
                    onClick={() => void sendMessage()}
                    disabled={sending}
                    className={cn(
                      'w-full rounded-xl px-4 py-3 text-sm font-semibold text-white transition',
                      'bg-[#3A2F4A] hover:bg-[#2F253C] disabled:opacity-60'
                    )}
                  >
                    {sending
                      ? 'Sending…'
                      : channel === 'email'
                        ? 'Send email'
                        : channel === 'inapp'
                          ? 'Send push notification'
                          : `Save ${activeChannel.label} draft · Upcoming`}
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className={cn(PULSE.muted, 'p-6 text-sm')}>Select a customer to view insights.</div>
        )}
      </SheetContent>
    </Sheet>
  );
}
