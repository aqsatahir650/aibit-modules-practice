'use client';

import { useEffect, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Mail, Phone, Calendar, Hash, User } from 'lucide-react';
import { api, fetchAllPages } from '@/lib/api-client';
import { useCurrency } from '@/lib/currency-context';
import { format } from 'date-fns';
import { formatDisplayPhone } from '@/lib/phone-utils';
import { CustomerAvatar } from '@/components/customers/CustomerAvatar';
import { useToast } from '@/hooks/use-toast';
import { WaiveOutstandingFeesDialog } from '@/components/customers/WaiveOutstandingFeesDialog';

type CustomerProfile = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  mobile: string | null;
  country_code: string | null;
  email: string | null;
  date_of_birth: string | null;
  gender: string | null;
  profile_image_url: string | null;
  created_at: string | null;
  account_status: string | null;
  reference_id?: string | null;
  _displayFirstName?: string | null;
  _displayLastName?: string | null;
};

type AppointmentRow = {
  id: string;
  reference_id: string | null;
  appointment_date: string;
  appointment_time: string | null;
  start_time: string | null;
  status: string;
  payment_status: string | null;
  payment_method: string | null;
  total_amount: number;
  servicesLabel: string;
  professionalLabel: string;
};

function parseServiceLabels(rawServices: any): string {
  const arr: any[] = Array.isArray(rawServices)
    ? rawServices
    : rawServices?.items && Array.isArray(rawServices.items)
      ? rawServices.items
      : [];
  if (arr.length === 0) return 'No services';
  return arr
    .map((s: any) => s?.service_name || s?.name || s?.title || 'Service')
    .filter(Boolean)
    .join(', ');
}

function parseProfessional(raw: any): string {
  const fromData =
    raw?.professional_data?.primary?.name ||
    raw?.professional?.name ||
    '';
  if (fromData) return fromData;
  const arr: any[] = Array.isArray(raw?.services) ? raw.services : [];
  const names = arr
    .map(
      (s: any) =>
        s?.professional_name ||
        s?.professional?.name ||
        s?.selectedProfessional?.name ||
        ''
    )
    .filter(Boolean);
  return names.length ? Array.from(new Set(names)).join(', ') : '—';
}

function statusBadgeClass(status: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'completed') return 'bg-emerald-100 text-emerald-800';
  if (s === 'cancelled') return 'bg-slate-200 text-slate-700';
  if (s === 'missed' || s === 'no_show') return 'bg-red-100 text-red-800';
  return 'bg-blue-100 text-blue-800';
}

export function CustomerDetailsDialog({
  open,
  onOpenChange,
  customer,
  salonId,
  onOutstandingChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: CustomerProfile | null;
  salonId?: string | null;
  onOutstandingChanged?: () => void;
}) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [outstanding, setOutstanding] = useState<{
    totalUsd: number;
    openAppointmentCount: number;
    softLimit: number;
    blocksNewBooking: boolean;
    fees: Array<{
      id: string;
      payment_type: string;
      amount_usd: number;
      appointment_reference?: string | null;
    }>;
  } | null>(null);
  const [busyAction, setBusyAction] = useState<'collect' | 'waive' | null>(null);
  const [waiveDialogOpen, setWaiveDialogOpen] = useState(false);

  const first =
    customer?.first_name || customer?._displayFirstName || '';
  const last = customer?.last_name || customer?._displayLastName || '';
  const fullName = `${first} ${last}`.trim() || 'Customer';
  const isInactive = customer?.account_status === 'inactive';

  useEffect(() => {
    if (!open || !customer?.id) {
      setAppointments([]);
      setOutstanding(null);
      return;
    }

    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [data, dues] = await Promise.all([
          api.appointments({ page: 1, pageSize: 20, userId: customer.id }).then((payload) =>
            (Array.isArray(payload) ? payload : (payload as { items?: any[] })?.items || []).slice(0, 20),
          ),
          api
            .outstandingFees(
              {
                userId: customer.id,
                ...(salonId ? { salonId } : {}),
              },
              salonId || undefined
            )
            .catch(() => null),
        ]);
        if (cancelled) return;
        const mapped: AppointmentRow[] = (data || []).map((a: any) => ({
          id: a.id,
          reference_id: a.reference_id,
          appointment_date: a.appointment_date,
          appointment_time: a.appointment_time,
          start_time: a.start_time,
          status: a.status || '',
          payment_status: a.payment_status,
          payment_method: a.payment_method,
          total_amount: Number(a.total_amount || 0),
          servicesLabel: parseServiceLabels(a.services),
          professionalLabel: parseProfessional(a),
        }));
        setAppointments(mapped);
        if (dues && Number((dues as any).totalUsd || 0) > 0.009) {
          setOutstanding(dues as any);
        } else {
          setOutstanding(null);
        }
      } catch {
        if (!cancelled) {
          setAppointments([]);
          setOutstanding(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, customer?.id, salonId]);

  async function collectDues() {
    if (!customer?.id) return;
    setBusyAction('collect');
    try {
      await api.collectOutstandingFees({ userId: customer.id }, salonId || undefined);
      toast({ title: 'Outstanding fees collected' });
      setOutstanding(null);
      onOutstandingChanged?.();
    } catch (error: any) {
      toast({
        title: 'Could not collect',
        description: error.message || 'Failed to collect outstanding fees',
        variant: 'destructive',
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function confirmWaiveDues(reason: string) {
    if (!customer?.id) return;
    setBusyAction('waive');
    try {
      await api.waiveOutstandingFees(
        { userId: customer.id, reason: reason.trim() },
        salonId || undefined
      );
      toast({ title: 'Outstanding fees waived' });
      setOutstanding(null);
      setWaiveDialogOpen(false);
      onOutstandingChanged?.();
    } catch (error: any) {
      toast({
        title: 'Could not waive',
        description: error.message || 'Failed to waive outstanding fees',
        variant: 'destructive',
      });
    } finally {
      setBusyAction(null);
    }
  }

  const counts = appointments.reduce(
    (acc, a) => {
      const s = String(a.status || '').toLowerCase();
      acc.total += 1;
      if (s === 'completed') acc.completed += 1;
      else if (s === 'cancelled') acc.cancelled += 1;
      else if (s === 'missed' || s === 'no_show') acc.missed += 1;
      else acc.upcoming += 1;
      if (s !== 'cancelled') acc.spent += a.total_amount;
      return acc;
    },
    { total: 0, upcoming: 0, completed: 0, cancelled: 0, missed: 0, spent: 0 }
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl h-full flex flex-col p-0 overflow-hidden border-l border-[var(--admin-border)]"
      >
        <SheetHeader className="px-5 pt-5 pb-3 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white text-left shrink-0 space-y-1">
          <SheetTitle className="text-slate-900 tracking-tight">Customer details</SheetTitle>
          <p className="text-xs text-slate-500 font-normal">
            Profile, contact, dues, and recent appointments
          </p>
        </SheetHeader>

        {!customer ? null : (
          <div className="px-5 py-5 flex-1 flex flex-col min-h-0 space-y-5 overflow-hidden">
            <div className="space-y-5 shrink-0">
              <div className="flex items-start gap-3">
                <CustomerAvatar
                  src={customer.profile_image_url}
                  alt={fullName}
                  className="h-14 w-14 shrink-0"
                  iconClassName="h-7 w-7"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-bold text-slate-900 truncate">{fullName}</h3>
                    <Badge
                      variant="secondary"
                      className={`text-[10px] font-semibold ${
                        isInactive
                          ? 'bg-slate-100 text-slate-600 border border-slate-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      {isInactive ? 'Deactivated' : 'Active'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 font-mono">
                    {customer.reference_id || customer.id.slice(0, 8)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)]/50 p-3">
                <div className="flex items-center gap-2 text-slate-700 min-w-0">
                  <Mail className="h-4 w-4 text-[var(--admin-blue)] shrink-0" />
                  <span className="truncate">{customer.email || 'No email'}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-700">
                  <Phone className="h-4 w-4 text-[var(--admin-blue)] shrink-0" />
                  <span>
                    {formatDisplayPhone(customer.country_code, customer.mobile) || 'No phone'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-700">
                  <User className="h-4 w-4 text-[var(--admin-blue)] shrink-0" />
                  <span>{customer.gender || 'Gender not specified'}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-700">
                  <Calendar className="h-4 w-4 text-[var(--admin-blue)] shrink-0" />
                  <span>
                    {customer.date_of_birth
                      ? format(new Date(customer.date_of_birth), 'MMM d, yyyy')
                      : 'DOB not specified'}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-700 sm:col-span-2">
                  <Hash className="h-4 w-4 text-slate-400 shrink-0" />
                  <span>
                    Member since{' '}
                    {customer.created_at
                      ? format(new Date(customer.created_at), 'MMM d, yyyy')
                      : '—'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: 'Appointments', value: String(counts.total) },
                  { label: 'Completed', value: String(counts.completed) },
                  { label: 'Cancelled', value: String(counts.cancelled) },
                  { label: 'Spent', value: formatCurrency(convertFromUSD(counts.spent)) },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2.5 shadow-sm"
                  >
                    <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">
                      {item.label}
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                      {item.value}
                    </p>
                  </div>
                ))}
              </div>

              {outstanding && outstanding.totalUsd > 0.009 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-amber-950">
                        Outstanding dues {formatCurrency(convertFromUSD(outstanding.totalUsd))}
                      </p>
                      <p className="text-xs text-amber-900/80 mt-0.5">
                        Unpaid cash cancel/reschedule fees on{' '}
                        {outstanding.openAppointmentCount} appointment
                        {outstanding.openAppointmentCount === 1 ? '' : 's'}
                        {outstanding.blocksNewBooking
                          ? ` — booking blocked until collected (limit ${outstanding.softLimit}).`
                          : ` — soft limit ${outstanding.softLimit} appointments.`}
                      </p>
                    </div>
                  </div>
                  {outstanding.fees?.length ? (
                    <ul className="text-xs text-amber-950/90 space-y-1">
                      {outstanding.fees.slice(0, 6).map((fee) => (
                        <li key={fee.id} className="flex justify-between gap-2">
                          <span className="truncate">
                            {fee.payment_type === 'cancellation_fee'
                              ? 'Cancel'
                              : fee.payment_type === 'missed_fee'
                                ? 'Missed'
                                : 'Reschedule'}
                            {fee.appointment_reference
                              ? ` · ${fee.appointment_reference}`
                              : ''}
                          </span>
                          <span className="shrink-0 font-medium">
                            {formatCurrency(convertFromUSD(fee.amount_usd))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      className="h-8 bg-amber-900 hover:bg-amber-800 text-white"
                      disabled={busyAction !== null}
                      onClick={() => void collectDues()}
                    >
                      {busyAction === 'collect' ? 'Collecting…' : 'Collect cash'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 border-amber-300 text-amber-950 hover:bg-amber-100"
                      disabled={busyAction !== null}
                      onClick={() => setWaiveDialogOpen(true)}
                    >
                      {busyAction === 'waive' ? 'Waiving…' : 'Waive'}
                    </Button>
                  </div>
                </div>
              ) : null}

              <WaiveOutstandingFeesDialog
                open={waiveDialogOpen}
                onOpenChange={setWaiveDialogOpen}
                customerName={fullName}
                amountLabel={
                  outstanding && outstanding.totalUsd > 0.009
                    ? formatCurrency(convertFromUSD(outstanding.totalUsd))
                    : null
                }
                submitting={busyAction === 'waive'}
                onConfirm={confirmWaiveDues}
              />
            </div>

            <div className="flex-1 flex flex-col min-h-0">
              <h4 className="text-sm font-semibold text-slate-900 mb-2 shrink-0">Recent appointments</h4>
              {loading ? (
                <p className="text-sm text-slate-500 py-4 text-center shrink-0">Loading appointments...</p>
              ) : appointments.length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center shrink-0">No appointments found</p>
              ) : (
                <div className="space-y-2 flex-1 min-h-0 overflow-y-auto pr-1">
                  {appointments.map((appt) => {
                    const time = (appt.appointment_time || appt.start_time || '').slice(0, 5);
                    return (
                      <div
                        key={appt.id}
                        className="rounded-lg border border-slate-200 px-3 py-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">
                              {appt.servicesLabel}
                            </p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {appt.appointment_date}
                              {time ? ` at ${time}` : ''}
                              {appt.professionalLabel !== '—'
                                ? ` • ${appt.professionalLabel}`
                                : ''}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <Badge className={`text-[10px] ${statusBadgeClass(appt.status)}`}>
                              {appt.status || 'upcoming'}
                            </Badge>
                            <p className="text-xs font-semibold text-slate-900 mt-1">
                              {formatCurrency(convertFromUSD(appt.total_amount))}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
