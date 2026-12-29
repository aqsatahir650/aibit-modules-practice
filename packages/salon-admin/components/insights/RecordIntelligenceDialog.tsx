'use client';

import { useEffect, useMemo, useState } from 'react';
import { format, getISOWeek } from 'date-fns';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { PillFilters, RiskBadge, TableSearch, matchesQuery } from '@/components/insights/shared';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { useToast } from '@/hooks/use-toast';
import { api, fetchAllPages } from '@/lib/api-client';
import { FORM_LIMITS, clampText, textLengthError } from '@/lib/form-limits';
import { CharCount } from '@/components/ui/char-count';
import { cn } from '@/lib/utils';
import {
  DEFAULT_PROMO_EMAIL,
  PromoEmailComposer,
  htmlToPlainPreview,
  type PromoEmailDraft,
} from '@/components/insights/pulse/PromoEmailComposer';
import { getAppointmentStatusLabel, getRescheduleHints } from '@/lib/payment-status';
import type {
  AlertInsightRow,
  AppointmentInsightRow,
  CustomerInsightRow,
  InsightsComputed,
} from '@/lib/insights/types';

export type RecordTabKey = 'overview' | 'history' | 'trend' | 'alerts' | 'message';

type MessageChannel = 'email' | 'inapp' | 'whatsapp' | 'sms';

const MESSAGE_CHANNELS: Array<{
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
      'Delivers to this customer’s email via configured SMTP. Branded template with optional booking button.',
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

function historyStatusLabel(raw: string, notes?: string | null, hints?: ReturnType<typeof getRescheduleHints>): string {
  return getAppointmentStatusLabel(raw, notes, hints);
}

export type RecordIntelligenceTarget = {
  entityType: 'customer' | 'professional' | 'appointment' | 'support';
  entityId: string;
  userId?: string | null;
  profileId?: string | null;
  professionalId?: string | null;
  appointmentId?: string | null;
  customerName?: string;
  titleHint?: string;
  reason?: string;
  sourceId?: string;
  appointment?: AppointmentInsightRow | null;
};

type HistoryRow = {
  id: string;
  date: string;
  year: number;
  month: number;
  week: number;
  service: string;
  professional: string;
  listPrice: number;
  offeredPct: number;
  status: string;
};

type TrendRow = {
  year: number;
  month: string;
  period: string;
  visits: number;
  spend: number;
  risk: number;
  discounts: number;
};

function getServicesArray(services: unknown): any[] {
  if (Array.isArray(services)) return services;
  if (services && typeof services === 'object' && Array.isArray((services as any).items)) {
    return (services as any).items;
  }
  return [];
}

function resolveProfessionalName(appt: any): string {
  if (appt?.professionals?.name) return appt.professionals.name;
  if (appt?.professional_name) return appt.professional_name;

  let proData = appt?.professional_data;
  if (typeof proData === 'string') {
    try {
      proData = JSON.parse(proData);
    } catch {
      proData = null;
    }
  }
  if (proData?.primary?.name) return proData.primary.name;
  if (proData?.original?.name) return proData.original.name;

  const items = getServicesArray(appt?.services);
  const fromServices = items
    .map(
      (item: any) =>
        item?.professional_name ||
        item?.professional?.name ||
        item?.selectedProfessional?.name ||
        item?.finalizedProfessional?.name ||
        ''
    )
    .filter(Boolean);
  if (fromServices.length) return Array.from(new Set(fromServices)).join(', ');

  return '—';
}

function OverviewCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-1 text-sm font-semibold text-slate-900">{children}</div>
    </div>
  );
}

export function targetFromAlert(alert: AlertInsightRow): RecordIntelligenceTarget {
  return {
    entityType: alert.entityType,
    entityId: alert.entityId,
    userId: alert.userId,
    profileId: alert.profileId,
    professionalId: alert.professionalId,
    appointmentId: alert.appointmentId,
    customerName: alert.customerName,
    titleHint: alert.alert,
    reason: alert.reason,
    sourceId: alert.id,
  };
}

export function targetFromAppointment(appointment: AppointmentInsightRow): RecordIntelligenceTarget {
  return {
    entityType: 'appointment',
    entityId: appointment.customerId || appointment.id,
    userId: appointment.userId,
    profileId: appointment.profileId,
    appointmentId: appointment.id,
    customerName: appointment.customerName,
    titleHint: appointment.customerName,
    appointment,
  };
}

export function targetFromCustomer(customer: CustomerInsightRow): RecordIntelligenceTarget {
  return {
    entityType: 'customer',
    entityId: customer.id,
    userId: customer.userId,
    profileId: customer.profileId,
    customerName: customer.name,
    titleHint: customer.name,
  };
}

export function targetFromProfessional(professional: {
  id: string;
  name: string;
}): RecordIntelligenceTarget {
  return {
    entityType: 'professional',
    entityId: professional.id,
    professionalId: professional.id,
    titleHint: professional.name,
  };
}

export function RecordIntelligenceDialog({
  open,
  onOpenChange,
  target,
  data,
  initialTab = 'overview',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: RecordIntelligenceTarget | null;
  data: InsightsComputed;
  initialTab?: RecordTabKey;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { salonId } = useSalon();
  const { toast } = useToast();
  const [tab, setTab] = useState<RecordTabKey>(initialTab);
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState('all');
  const [trendQuery, setTrendQuery] = useState('');
  const [trendFilter, setTrendFilter] = useState('all');
  const [historyRows, setHistoryRows] = useState<HistoryRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [subject, setSubject] = useState('Important salon update');
  const [message, setMessage] = useState('');
  const [channel, setChannel] = useState<MessageChannel>('inapp');
  const [emailDraft, setEmailDraft] = useState<PromoEmailDraft>(DEFAULT_PROMO_EMAIL);
  const [sending, setSending] = useState(false);

  const appointment = target?.appointment || null;

  const customer = useMemo(() => {
    if (!target) return null;
    if (target.entityType === 'customer' || target.entityType === 'appointment') {
      return (
        data.customers.find((row) => row.id === target.entityId) ||
        (target.customerName
          ? data.customers.find((row) => row.name === target.customerName) || null
          : null)
      );
    }
    if (target.customerName) {
      return data.customers.find((row) => row.name === target.customerName) || null;
    }
    return null;
  }, [target, data.customers]);

  const professional = useMemo(() => {
    if (!target || target.entityType !== 'professional') return null;
    return data.professionals.find((row) => row.id === target.entityId) || null;
  }, [target, data.professionals]);

  const title =
    customer?.name ||
    professional?.name ||
    target?.customerName ||
    target?.titleHint ||
    'Record';

  const relatedAlerts = useMemo(() => {
    if (!target) return [];
    return data.alerts.filter(
      (row) =>
        row.entityId === target.entityId ||
        (target.customerName && row.customerName === target.customerName) ||
        (target.appointmentId && row.appointmentId === target.appointmentId) ||
        row.id === target.sourceId
    );
  }, [target, data.alerts]);

  const periodAppointments: AppointmentInsightRow[] = useMemo(() => {
    if (!customer) return appointment ? [appointment] : [];
    return data.appointments.filter((row) => row.customerId === customer.id);
  }, [customer, data.appointments, appointment]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setHistoryQuery('');
    setHistoryFilter('all');
    setTrendQuery('');
    setTrendFilter('all');
    const name = customer?.name || target?.customerName || 'there';
    const first = String(name).split(/\s+/)[0] || 'there';
    setChannel('inapp');
    setSubject('Important salon update');
    setMessage(
      `Hello ${name}, we are reaching out regarding a recent salon insight and a recommended next step.`
    );
    setEmailDraft({
      ...DEFAULT_PROMO_EMAIL,
      subject: 'Important salon update',
      headline: 'A note from your salon',
      greeting: `Hi ${first},`,
      htmlBody: `<p>Hello ${name}, we are reaching out regarding a recent salon insight and a recommended next step.</p>`,
    });
  }, [open, initialTab, customer?.name, target?.customerName]);

  useEffect(() => {
    if (!open || (!customer && !appointment)) {
      setHistoryRows([]);
      return;
    }

    let cancelled = false;
    (async () => {
      setHistoryLoading(true);
      try {
        const userId =
          customer?.userId ||
          customer?.profileId ||
          target?.userId ||
          target?.profileId ||
          appointment?.userId ||
          appointment?.profileId;
        if (!userId) {
          setHistoryRows(
            periodAppointments.map((row) => ({
              id: row.id,
              date: row.date,
              year: row.year,
              month: row.month,
              week: row.week,
              service: row.serviceName,
              professional: row.professionalName,
              listPrice: row.listPrice,
              offeredPct: row.offeredDiscountPct,
              status: row.status,
            }))
          );
          return;
        }

        const rows = await fetchAllPages<any>((page, pageSize) =>
          api.appointments({ page, pageSize, userId }, salonId || undefined)
        );
        const error = null;
        if (error) throw error;
        if (cancelled) return;

        const mapped: HistoryRow[] = (rows || []).map((appt: any) => {
          const dateObj = new Date(`${appt.appointment_date}T00:00:00`);
          const items = getServicesArray(appt.services);
          const service =
            items
              .map((item: any) => item?.service_name || item?.name || item?.title)
              .filter(Boolean)
              .join(', ') || 'Service';
          const listPrice =
            items.reduce(
              (sum: number, item: any) => sum + Number(item?.price || item?.price_from || 0),
              0
            ) || Number(appt.total_amount || 0);
          const offeredPct = Math.max(
            0,
            ...items.map((item: any) => Number(item?.discount_percent || item?.discount || 0))
          );
          return {
            id: appt.id,
            date: appt.appointment_date,
            year: dateObj.getFullYear(),
            month: dateObj.getMonth() + 1,
            week: getISOWeek(dateObj),
            service,
            professional: resolveProfessionalName(appt),
            listPrice,
            offeredPct,
            status: historyStatusLabel(String(appt.status || ''), appt.notes, getRescheduleHints(appt)),
          };
        });
        setHistoryRows(mapped);
      } catch (error) {
        console.error('Failed to load record history', error);
        if (!cancelled) {
          setHistoryRows(
            periodAppointments.map((row) => ({
              id: row.id,
              date: row.date,
              year: row.year,
              month: row.month,
              week: row.week,
              service: row.serviceName,
              professional: row.professionalName,
              listPrice: row.listPrice,
              offeredPct: row.offeredDiscountPct,
              status: row.status,
            }))
          );
        }
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, customer, appointment, periodAppointments, target?.userId, target?.profileId, salonId]);

  const filteredHistory = useMemo(() => {
    return historyRows.filter((row) => {
      const status = row.status.toLowerCase();
      if (historyFilter === 'completed' && status !== 'completed' && status !== 'partially completed') {
        return false;
      }
      if (historyFilter === 'cancelled' && status !== 'cancelled') return false;
      if (historyFilter === 'rescheduled' && status !== 'rescheduled') return false;
      if (historyFilter === 'no-show' && status !== 'missed') return false;
      return matchesQuery([row.date, row.service, row.professional, row.status], historyQuery);
    });
  }, [historyRows, historyFilter, historyQuery]);

  const trendRows: TrendRow[] = useMemo(() => {
    const map = new Map<string, TrendRow>();
    historyRows.forEach((row) => {
      const monthLabel = format(new Date(row.year, row.month - 1, 1), 'MMM');
      const period = `${row.year}-${String(row.month).padStart(2, '0')}`;
      const current = map.get(period) || {
        year: row.year,
        month: monthLabel,
        period,
        visits: 0,
        spend: 0,
        risk: customer?.riskScore || 0,
        discounts: 0,
      };
      current.visits += 1;
      current.spend += row.listPrice;
      current.discounts += row.listPrice * (row.offeredPct / 100);
      map.set(period, current);
    });
    return Array.from(map.values()).sort((a, b) => a.period.localeCompare(b.period));
  }, [historyRows, customer?.riskScore]);

  const filteredTrend = useMemo(() => {
    const recentCutoff = trendRows.slice(-6).map((row) => row.period);
    return trendRows.filter((row) => {
      if (trendFilter === 'recent' && !recentCutoff.includes(row.period)) return false;
      if (trendFilter === 'risk' && row.risk < 25) return false;
      return matchesQuery([row.year, row.month, row.period, row.visits, row.spend, row.risk], trendQuery);
    });
  }, [trendRows, trendFilter, trendQuery]);

  async function sendRecordMessage() {
    const userId =
      customer?.userId ||
      customer?.profileId ||
      target?.userId ||
      target?.profileId ||
      appointment?.userId ||
      appointment?.profileId;
    const meta = MESSAGE_CHANNELS.find((item) => item.id === channel);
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
      const ctaUrl = emailDraft.ctaUrl.trim();
      if (ctaUrl && !/^https?:\/\//i.test(ctaUrl)) {
        toast({
          title: 'Invalid booking link',
          description: 'Button link must start with http:// or https://, or leave it blank.',
          variant: 'destructive',
        });
        return;
      }
      if (!customer?.email) {
        toast({
          title: 'No email on file',
          description: 'This customer has no email address — update their profile before sending.',
          variant: 'destructive',
        });
        return;
      }
    } else {
      const subjectErr = textLengthError(subject, { required: true, ...FORM_LIMITS.messageSubject, label: 'Title' });
      const messageErr = textLengthError(message, { required: true, ...FORM_LIMITS.messageBody, label: 'Message' });
      if (subjectErr || messageErr) {
        toast({
          title: 'Invalid fields',
          description: subjectErr || messageErr,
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
          action: isLive ? 'blast' : 'draft',
          channel: channelApiLabel(channel),
          message: isEmail ? plainFromEmail : message.trim(),
          title: (isEmail ? emailDraft.subject : subject).trim().slice(0, 120),
          audienceKey: 'customer',
          customerIds: [userId],
          discountPercent: 0,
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
      const displayName = customer?.name || title;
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
              ? `Branded email queued for ${displayName}${customer?.email ? ` (${customer.email})` : ''}.`
              : `In-app push delivered to ${displayName}.`),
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

  const canMessage = Boolean(
    customer?.userId ||
      customer?.profileId ||
      target?.userId ||
      target?.profileId ||
      appointment?.userId ||
      appointment?.profileId
  );
  const activeChannel = MESSAGE_CHANNELS.find((item) => item.id === channel) || MESSAGE_CHANNELS[1];

  const tabs: Array<{ id: RecordTabKey; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'history', label: 'History' },
    { id: 'trend', label: 'Trend' },
    { id: 'alerts', label: 'Alerts' },
    { id: 'message', label: 'Message' },
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto border-l border-slate-200 bg-white p-0 sm:max-w-xl md:max-w-2xl"
      >
        <SheetHeader className="border-b border-slate-200 px-5 py-4 text-left">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Record Intelligence
          </p>
          <SheetTitle className="text-2xl font-bold text-slate-900">{title}</SheetTitle>
        </SheetHeader>

        <div className="space-y-4 px-5 py-4">
          <div className="flex flex-wrap gap-2">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  'rounded-full px-3 py-1.5 text-xs font-semibold transition-colors',
                  tab === item.id
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {appointment ? (
                <>
                  <OverviewCard label="Appointment">
                    {appointment.parentReferenceId &&
                    appointment.parentReferenceId !== appointment.referenceId
                      ? `${appointment.parentReferenceId} · ${appointment.referenceId}`
                      : appointment.referenceId}
                  </OverviewCard>
                  <OverviewCard label="Status">
                    <span className="capitalize">{appointment.status}</span>
                  </OverviewCard>
                  <OverviewCard label="Service">{appointment.serviceName}</OverviewCard>
                  <OverviewCard label="Professional">{appointment.professionalName}</OverviewCard>
                  <OverviewCard label="Date">{appointment.date}</OverviewCard>
                  <OverviewCard label="Amount">
                    {formatCurrency(convertFromUSD(appointment.amount))}
                  </OverviewCard>
                  <OverviewCard label="Payment">{appointment.paymentLabel}</OverviewCard>
                  <OverviewCard label="Appointment Risk">
                    <RiskBadge risk={appointment.risk} />
                  </OverviewCard>
                  <OverviewCard label="Lead time">
                    {appointment.leadDays == null
                      ? '—'
                      : appointment.leadDays === 0
                        ? 'Same day'
                        : `${appointment.leadDays} day${appointment.leadDays === 1 ? '' : 's'} ahead`}
                  </OverviewCard>
                </>
              ) : null}

              {customer ? (
                <>
                  <OverviewCard label="Customer ID">{customer.referenceId}</OverviewCard>
                  <OverviewCard label="Health">
                    <RiskBadge risk={customer.health} />
                  </OverviewCard>
                  <OverviewCard label="Value Segment">{customer.valueSegment}</OverviewCard>
                  <OverviewCard label="Relationship">{customer.relationship}</OverviewCard>
                  <OverviewCard label="Lifetime Value">
                    {formatCurrency(convertFromUSD(customer.lifetimeValue))}
                  </OverviewCard>
                  <OverviewCard label="Service LTV">
                    {formatCurrency(convertFromUSD(customer.serviceLifetimeValue))}
                  </OverviewCard>
                  <OverviewCard label="Lifetime visits">{customer.visits}</OverviewCard>
                  <OverviewCard label="Received Services">{customer.receivedServices}</OverviewCard>
                  <OverviewCard label="Offered Discounts">
                    {formatCurrency(convertFromUSD(customer.offeredDiscounts))}
                  </OverviewCard>
                  <OverviewCard label="Obtained Discounts">
                    {formatCurrency(convertFromUSD(customer.obtainedDiscounts))}
                  </OverviewCard>
                  <OverviewCard label="Last Visit">{customer.lastVisit || '—'}</OverviewCard>
                  <OverviewCard label="Preferred Professional">
                    {customer.preferredProfessional}
                  </OverviewCard>
                  <OverviewCard label="Favorite Service">{customer.favoriteService}</OverviewCard>
                </>
              ) : professional ? (
                <>
                  <OverviewCard label="Professional ID">{professional.referenceId}</OverviewCard>
                  <OverviewCard label="Risk">
                    <RiskBadge risk={professional.risk} />
                  </OverviewCard>
                  <OverviewCard label="Role">{professional.role}</OverviewCard>
                  <OverviewCard label="Salon">{professional.salonName}</OverviewCard>
                  <OverviewCard label="Rating">{professional.rating.toFixed(1)}</OverviewCard>
                  <OverviewCard label="Utilization">{professional.utilization.toFixed(1)}%</OverviewCard>
                  <OverviewCard label="Occupancy">{professional.occupancy}</OverviewCard>
                  <OverviewCard label="Revenue">
                    {formatCurrency(convertFromUSD(professional.revenue))}
                  </OverviewCard>
                  <OverviewCard label="Repeat Rate">{professional.repeatRate.toFixed(0)}%</OverviewCard>
                  <OverviewCard label="Trend">{professional.trend}</OverviewCard>
                  <OverviewCard label="Booked Hours">{professional.bookedHours.toFixed(1)}</OverviewCard>
                  <OverviewCard label="Reviews">{professional.reviews}</OverviewCard>
                </>
              ) : !appointment ? (
                <div className="col-span-full rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  {target?.reason || 'No linked customer or professional record for this item.'}
                </div>
              ) : null}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-3">
              <TableSearch
                value={historyQuery}
                onChange={setHistoryQuery}
                placeholder="Search service history..."
              />
              <PillFilters
                value={historyFilter}
                onChange={setHistoryFilter}
                options={[
                  { id: 'all', label: 'All' },
                  { id: 'completed', label: 'Completed' },
                  { id: 'cancelled', label: 'Cancelled' },
                  { id: 'rescheduled', label: 'Rescheduled' },
                  { id: 'no-show', label: 'No-show' },
                ]}
              />
              <div className="rounded-xl border border-slate-200">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Year</TableHead>
                      <TableHead>Month</TableHead>
                      <TableHead>Week</TableHead>
                      <TableHead>Service</TableHead>
                      <TableHead>Professional</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>List Price</TableHead>
                      <TableHead>Offered</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historyLoading ? (
                      <TableRow>
                        <TableCell colSpan={9} className="py-8 text-center text-sm text-slate-500">
                          Loading history...
                        </TableCell>
                      </TableRow>
                    ) : filteredHistory.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={9} className="py-8 text-center text-sm text-slate-500">
                          No service history found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredHistory.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell>{row.date}</TableCell>
                          <TableCell>{row.year}</TableCell>
                          <TableCell>{row.month}</TableCell>
                          <TableCell>{row.week}</TableCell>
                          <TableCell>{row.service}</TableCell>
                          <TableCell>{row.professional}</TableCell>
                          <TableCell>{row.status}</TableCell>
                          <TableCell>{formatCurrency(convertFromUSD(row.listPrice))}</TableCell>
                          <TableCell>{row.offeredPct.toFixed(1)}%</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {tab === 'trend' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Trend values are generated from live appointment history for this record.
              </p>
              <TableSearch value={trendQuery} onChange={setTrendQuery} />
              <PillFilters
                value={trendFilter}
                onChange={setTrendFilter}
                options={[
                  { id: 'all', label: 'All' },
                  { id: 'recent', label: 'Recent' },
                  { id: 'risk', label: 'Risk Changes' },
                ]}
              />
              <div className="rounded-xl border border-slate-200">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Year</TableHead>
                      <TableHead>Month</TableHead>
                      <TableHead>Period</TableHead>
                      <TableHead>Visits</TableHead>
                      <TableHead>Spend</TableHead>
                      <TableHead>Risk</TableHead>
                      <TableHead>Discounts</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredTrend.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} className="py-8 text-center text-sm text-slate-500">
                          No trend data yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredTrend.map((row) => (
                        <TableRow key={row.period}>
                          <TableCell>{row.year}</TableCell>
                          <TableCell>{row.month}</TableCell>
                          <TableCell>{row.period}</TableCell>
                          <TableCell>{row.visits}</TableCell>
                          <TableCell>{formatCurrency(convertFromUSD(row.spend))}</TableCell>
                          <TableCell>{row.risk}</TableCell>
                          <TableCell>{formatCurrency(convertFromUSD(row.discounts))}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}

          {tab === 'alerts' && (
            <div className="space-y-3">
              {relatedAlerts.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
                  No related alerts for this record.
                </div>
              ) : (
                relatedAlerts.map((row) => (
                  <div key={row.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2">
                        <span className="mt-1.5 h-2 w-2 rounded-full bg-slate-900" />
                        <div>
                          <p className="font-semibold text-slate-900">{row.alert}</p>
                          <p className="mt-1 text-sm text-slate-600">{row.reason}</p>
                          <p className="mt-2 text-sm font-medium text-slate-800">
                            Recommended: {row.action}
                          </p>
                        </div>
                      </div>
                      <RiskBadge risk={row.severity} />
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'message' && (
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Recipient
                </p>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800">
                  Customer · {title}
                  {customer?.email ? ` · ${customer.email}` : ''}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Channel
                </p>
                <div className="flex flex-wrap gap-2">
                  {MESSAGE_CHANNELS.map((item) => (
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
                          if (emailDraft.subject.trim()) setSubject(emailDraft.subject.trim());
                        }
                        setChannel(item.id);
                      }}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-medium transition',
                        channel === item.id
                          ? 'border-[var(--admin-blue)] bg-[var(--admin-blue)] text-white'
                          : 'border-slate-200 bg-white text-slate-900 hover:border-[var(--admin-blue)]'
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
                    'mt-2 text-xs leading-relaxed',
                    activeChannel.live ? 'text-slate-500' : 'text-[#8A5A3C]'
                  )}
                >
                  {activeChannel.guide}
                </p>
              </div>

              {channel === 'email' ? (
                <PromoEmailComposer
                  value={emailDraft}
                  discountPercent={0}
                  onChange={(next) => {
                    setEmailDraft(next);
                    const plain = htmlToPlainPreview(next.htmlBody);
                    if (plain) setMessage(plain.slice(0, FORM_LIMITS.messageBody.max));
                    if (next.subject.trim()) setSubject(next.subject.trim());
                  }}
                />
              ) : (
                <>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Title</p>
                      <CharCount length={subject.length} max={FORM_LIMITS.messageSubject.max} />
                    </div>
                    <Input
                      value={subject}
                      maxLength={FORM_LIMITS.messageSubject.max}
                      onChange={(event) =>
                        setSubject(clampText(event.target.value, FORM_LIMITS.messageSubject.max))
                      }
                    />
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Message</p>
                      <CharCount length={message.length} max={FORM_LIMITS.messageBody.max} />
                    </div>
                    <Textarea
                      value={message}
                      maxLength={FORM_LIMITS.messageBody.max}
                      onChange={(event) =>
                        setMessage(clampText(event.target.value, FORM_LIMITS.messageBody.max))
                      }
                      rows={6}
                      className="resize-none"
                    />
                  </div>
                </>
              )}

              <Button
                className="w-full bg-slate-900 text-white hover:bg-slate-800"
                onClick={() => void sendRecordMessage()}
                disabled={sending || !canMessage}
              >
                {sending
                  ? 'Working…'
                  : activeChannel.live
                    ? channel === 'email'
                      ? 'Send email'
                      : 'Send In-App notification'
                    : `Save ${activeChannel.label} draft · Upcoming`}
              </Button>
              {!canMessage ? (
                <p className="text-xs text-[#8A5A3C]">
                  No linked customer account — delivery requires a profile id (same rule as Customers Message).
                </p>
              ) : null}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
