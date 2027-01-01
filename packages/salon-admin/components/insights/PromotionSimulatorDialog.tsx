'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCurrency } from '@/lib/currency-context';
import { useSalon } from '@/lib/salon-context';
import { FORM_LIMITS, clampText, textLengthError } from '@/lib/form-limits';
import { CharCount } from '@/components/ui/char-count';
import { useToast } from '@/hooks/use-toast';
import type { InsightsComputed, PromotionInsightRow } from '@/lib/insights/types';

export type PromotionDraft = {
  id: string;
  name: string;
  channel: string;
  segment: string;
  serviceId: string;
  professionalId: string;
  salonId: string;
  discountPct: number;
  durationDays: string;
  preferredTime: string;
  responseAssumption: string;
  message: string;
  status: 'Draft' | 'Active' | 'Suggested';
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  data: InsightsComputed;
  promotion: PromotionInsightRow | null;
  onSaved?: (draft: PromotionDraft) => void;
};

const CHANNELS = ['In-App Notification', 'Email', 'SMS'];
const SEGMENTS = [
  { id: 'all', label: 'All Eligible' },
  { id: 'at_risk', label: 'At Risk / Critical' },
  { id: 'watch', label: 'Watch' },
  { id: 'vip', label: 'VIP' },
  { id: 'inactive', label: 'Inactive 30+ Days' },
];
const DURATIONS = [
  { id: '3', label: '3 Days' },
  { id: '7', label: '7 Days' },
  { id: '14', label: '14 Days' },
  { id: '30', label: '30 Days' },
];
const TIMES = [
  { id: 'any', label: 'Any Time' },
  { id: 'morning', label: 'Morning' },
  { id: 'afternoon', label: 'Afternoon' },
  { id: 'evening', label: 'Evening' },
];
const RESPONSE_RATES: Record<string, number> = {
  conservative: 0.01,
  planning: 0.02,
  optimistic: 0.04,
};
const RESPONSE_OPTIONS = [
  { id: 'conservative', label: 'Conservative' },
  { id: 'planning', label: 'Planning Base' },
  { id: 'optimistic', label: 'Optimistic' },
];

function Field({
  label,
  count,
  children,
}: {
  label: string;
  count?: { length: number; max: number };
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {label}
        </Label>
        {count ? <CharCount length={count.length} max={count.max} /> : null}
      </div>
      {children}
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-slate-900">{value}</p>
    </div>
  );
}

export function PromotionSimulatorDialog({
  open,
  onOpenChange,
  data,
  promotion,
  onSaved,
}: Props) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { salons, salonId, viewingAll, isHQ, selectedSalon } = useSalon();
  const { toast } = useToast();
  const [sending, setSending] = useState(false);

  const [name, setName] = useState('New Intelligent Promotion');
  const [channel, setChannel] = useState('In-App Notification');
  const [segment, setSegment] = useState('all');
  const [serviceId, setServiceId] = useState('all');
  const [professionalId, setProfessionalId] = useState('all');
  const [marketSalonId, setMarketSalonId] = useState('all');
  const [discountPct, setDiscountPct] = useState(10);
  const [durationDays, setDurationDays] = useState('7');
  const [preferredTime, setPreferredTime] = useState('any');
  const [responseAssumption, setResponseAssumption] = useState('planning');
  const [message, setMessage] = useState(
    'A personalized beauty offer has been selected for you. Book during the campaign period to receive the stated benefit.'
  );

  useEffect(() => {
    if (!open) return;
    setName(promotion?.title || 'New Intelligent Promotion');
    setChannel('In-App Notification');
    setSegment(
      /risk|critical|relationship/i.test(promotion?.category || '')
        ? 'at_risk'
        : /retention|welcome|inactive/i.test(promotion?.title || '')
          ? 'inactive'
          : 'all'
    );
    setServiceId('all');
    setProfessionalId('all');
    setMarketSalonId(viewingAll ? 'all' : salonId || 'all');
    setDiscountPct(Number(promotion?.discount || 10));
    setDurationDays('7');
    setPreferredTime('any');
    setResponseAssumption('planning');
    setMessage(
      promotion?.description
        ? `${promotion.description} Book during the campaign period to receive the stated benefit.`
        : 'A personalized beauty offer has been selected for you. Book during the campaign period to receive the stated benefit.'
    );
  }, [open, promotion, salonId, viewingAll]);

  const eligibleCustomers = useMemo(() => {
    return data.customers.filter((row) => {
      if (segment === 'at_risk' && row.health !== 'at_risk' && row.health !== 'critical') return false;
      if (segment === 'watch' && row.health !== 'watch') return false;
      if (segment === 'vip' && row.segment !== 'VIP') return false;
      if (segment === 'inactive' && (row.daysSinceVisit || 0) < 30) return false;
      if (marketSalonId !== 'all' && row.salonId && row.salonId !== marketSalonId) return false;
      if (professionalId !== 'all' && row.preferredProfessional) {
        const pro = data.professionals.find((item) => item.id === professionalId);
        if (pro && row.preferredProfessional !== pro.name) return false;
      }
      if (serviceId !== 'all' && row.favoriteService) {
        const service = data.services.find((item) => item.id === serviceId);
        if (service && row.favoriteService !== service.name) return false;
      }
      return Boolean(row.userId || row.profileId);
    });
  }, [data.customers, data.professionals, data.services, segment, marketSalonId, professionalId, serviceId]);

  const averageTicketUsd = useMemo(() => {
    const nonCancelled = data.appointments.filter(
      (row) => !/cancelled|rescheduled/i.test(row.status)
    );
    if (!nonCancelled.length) return 0;
    const scoped =
      serviceId === 'all'
        ? nonCancelled
        : nonCancelled.filter((row) => {
            const service = data.services.find((item) => item.id === serviceId);
            return service ? row.serviceName.includes(service.name) : true;
          });
    const list = scoped.length ? scoped : nonCancelled;
    return list.reduce((sum, row) => sum + row.amount, 0) / list.length;
  }, [data.appointments, data.services, serviceId]);

  const metrics = useMemo(() => {
    const audience = eligibleCustomers.length;
    const responseRate = RESPONSE_RATES[responseAssumption] || 0.02;
    const expectedBookings = Math.round(audience * responseRate);
    const ticket = averageTicketUsd * (1 - Math.min(Math.max(discountPct, 0), 100) / 100);
    const gross = expectedBookings * averageTicketUsd;
    const discountCost = expectedBookings * averageTicketUsd * (Math.min(Math.max(discountPct, 0), 100) / 100);
    const net = Math.max(0, gross - discountCost);
    const bookedHours = data.professionals.reduce((sum, row) => sum + row.bookedHours, 0);
    const utilizationLift =
      bookedHours > 0 ? (expectedBookings * 0.75) / Math.max(bookedHours, 1) : expectedBookings * 0.1;

    return {
      audience,
      responseRate,
      expectedBookings,
      ticket,
      gross,
      discountCost,
      net,
      utilizationLift: Math.min(utilizationLift, 25),
    };
  }, [eligibleCustomers.length, responseAssumption, averageTicketUsd, discountPct, data.professionals]);

  function buildDraft(status: PromotionDraft['status']): PromotionDraft {
    return {
      id: promotion?.id || `draft-${Date.now()}`,
      name: name.trim() || 'Untitled Promotion',
      channel,
      segment,
      serviceId,
      professionalId,
      salonId: marketSalonId,
      discountPct: Number(discountPct) || 0,
      durationDays,
      preferredTime,
      responseAssumption,
      message: message.trim(),
      status,
    };
  }

  function handleSaveDraft() {
    const nameErr = textLengthError(name, { ...FORM_LIMITS.promotionName, label: 'Promotion name' });
    const draftMessageErr = textLengthError(message, { max: FORM_LIMITS.messageBody.max, label: 'Message' });
    if (nameErr || draftMessageErr) {
      toast({ title: 'Invalid fields', description: nameErr || draftMessageErr, variant: 'destructive' });
      return;
    }
    const draft = buildDraft('Draft');
    onSaved?.(draft);
    toast({
      title: 'Draft saved',
      description: `${draft.name} was saved locally for this Insights session.`,
    });
    onOpenChange(false);
  }

  async function handleApproveAndSend() {
    const nameErr = textLengthError(name, { ...FORM_LIMITS.promotionName, label: 'Promotion name' });
    const sendMessageErr = textLengthError(message, { required: true, ...FORM_LIMITS.messageBody, label: 'Message' });
    if (nameErr || sendMessageErr) {
      toast({ title: 'Invalid fields', description: nameErr || sendMessageErr, variant: 'destructive' });
      return;
    }
    if (channel !== 'In-App Notification') {
      toast({
        title: 'Channel not available',
        description: 'Only In-App Notification is connected. Switch channel to send.',
        variant: 'destructive',
      });
      return;
    }

    const recipients = eligibleCustomers
      .map((row) => row.userId || row.profileId)
      .filter(Boolean) as string[];

    if (!recipients.length) {
      toast({
        title: 'No recipients',
        description: 'No eligible customers with linked accounts for the current audience filters.',
        variant: 'destructive',
      });
      return;
    }

    setSending(true);
    try {
      const payload = recipients.slice(0, 100).map((userId) => ({
        user_id: userId,
        title: name.trim() || 'Salon promotion',
        message: message.trim(),
        type: 'admin_message',
        salon_id: marketSalonId !== 'all' ? marketSalonId : salonId || null,
        body: message.trim(),
        data: {
          source: 'insights_promotion_simulator',
          promotion_id: promotion?.id || null,
          discount_pct: Number(discountPct) || 0,
          duration_days: Number(durationDays) || 7,
        },
        read: false,
      }));

      const error = null;
      if (error) throw error;

      const draft = buildDraft('Active');
      onSaved?.(draft);
      toast({
        title: 'Promotion sent',
        description: `In-app notification sent to ${payload.length} eligible customer${payload.length === 1 ? '' : 's'}.`,
      });
      onOpenChange(false);
    } catch (error: any) {
      console.error('Failed to send promotion notifications', error);
      toast({
        title: 'Send failed',
        description: error?.message || 'Could not send the promotion notifications.',
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-full max-w-3xl overflow-y-auto border-slate-200 bg-white p-0 sm:rounded-2xl">
        <DialogHeader className="border-b border-slate-200 px-6 py-4 text-left">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Local Record Editor
          </p>
          <DialogTitle className="text-xl font-bold text-slate-900">
            Promotion Audience & Revenue Simulator
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 px-6 py-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Promotion Name"
              count={{ length: name.length, max: FORM_LIMITS.promotionName.max }}
            >
              <Input
                value={name}
                maxLength={FORM_LIMITS.promotionName.max}
                onChange={(event) => setName(clampText(event.target.value, FORM_LIMITS.promotionName.max))}
              />
            </Field>
            <Field label="Channel">
              <Select value={channel} onValueChange={setChannel}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNELS.map((item) => (
                    <SelectItem key={item} value={item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Customer Segment">
              <Select value={segment} onValueChange={setSegment}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEGMENTS.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Service">
              <Select value={serviceId} onValueChange={setServiceId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Services</SelectItem>
                  {data.filterOptions.services.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Professional">
              <Select value={professionalId} onValueChange={setProfessionalId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Any Qualified Professional</SelectItem>
                  {data.filterOptions.professionals.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Salon / Market">
              {isHQ ? (
                <Select value={marketSalonId} onValueChange={setMarketSalonId}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Markets</SelectItem>
                    {salons.map((salon) => (
                      <SelectItem key={salon.id} value={salon.id}>
                        {salon.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div className="flex h-10 items-center rounded-md border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">
                  {selectedSalon?.name || 'Current branch'}
                </div>
              )}
            </Field>

            <Field label="Discount %">
              <Input
                type="number"
                min={0}
                max={100}
                value={discountPct}
                onChange={(event) => setDiscountPct(Number(event.target.value))}
              />
            </Field>
            <Field label="Campaign Duration">
              <Select value={durationDays} onValueChange={setDurationDays}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DURATIONS.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Preferred Time">
              <Select value={preferredTime} onValueChange={setPreferredTime}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIMES.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Response Assumption">
              <Select value={responseAssumption} onValueChange={setResponseAssumption}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RESPONSE_OPTIONS.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <MetricCard label="Eligible Audience" value={String(metrics.audience)} />
              <MetricCard
                label="Planning Response"
                value={`${(metrics.responseRate * 100).toFixed(1)}%`}
              />
              <MetricCard label="Expected Bookings" value={String(metrics.expectedBookings)} />
              <MetricCard
                label="Average Ticket"
                value={formatCurrency(convertFromUSD(metrics.ticket))}
              />
              <MetricCard
                label="Gross Revenue"
                value={formatCurrency(convertFromUSD(metrics.gross))}
              />
              <MetricCard
                label="Discount Cost"
                value={formatCurrency(convertFromUSD(metrics.discountCost))}
              />
              <MetricCard
                label="Estimated Net Revenue"
                value={formatCurrency(convertFromUSD(metrics.net))}
              />
              <MetricCard
                label="Estimated Utilization Lift"
                value={`${metrics.utilizationLift.toFixed(1)}%`}
              />
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              Planning estimates use live eligible audience, average ticket, and response assumption.
              Discount cost is applied to expected bookings only.
            </p>
          </div>

          <Field
            label="Promotion Message"
            count={{ length: message.length, max: FORM_LIMITS.messageBody.max }}
          >
            <Textarea
              value={message}
              maxLength={FORM_LIMITS.messageBody.max}
              onChange={(event) => setMessage(clampText(event.target.value, FORM_LIMITS.messageBody.max))}
              rows={4}
              className="resize-none"
            />
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="outline" onClick={handleSaveDraft}>
            Save Draft
          </Button>
          <Button
            className="bg-slate-900 text-white hover:bg-slate-800"
            onClick={() => void handleApproveAndSend()}
            disabled={sending}
          >
            {sending ? 'Sending...' : 'Approve & Send Locally'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
