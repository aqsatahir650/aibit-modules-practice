'use client';

import { useEffect, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Calendar,
  Clock,
  Edit2,
  Eye,
  EyeOff,
  Loader2,
  Power,
  Star,
  User,
  UserCheck,
} from 'lucide-react';
import { Professional, WorkSchedule } from '@/lib/database.types';
import { api, fetchAllPages, fetchPaymentsForAppointmentIds } from '@/lib/api-client';
import { useCurrency } from '@/lib/currency-context';
import {
  buildRescheduleMaps,
  collectChainPaymentRecords,
  expandPaymentLookupIds,
  getPaymentAmountBadges,
  paymentBadgesNeedStack,
} from '@/lib/revenue-metrics';
import { PaymentAmountBadges } from '@/components/payments/PaymentAmountBadges';
import {
  fetchDealContext,
  getDealVisitInfo,
  type DealContext,
} from '@/lib/offer-display';
import { DealVisitAmountCell } from '@/components/appointments/DealParentBlock';
import { format } from 'date-fns';

type ReviewRow = {
  id: string;
  rating: number;
  review_text: string | null;
  reviewer_name: string | null;
  created_at: string;
  reference_id: string | null;
  is_hidden: boolean | null;
};

type AppointmentRow = {
  id: string;
  reference_id: string | null;
  appointment_date: string;
  appointment_time: string | null;
  start_time: string | null;
  status: string;
  total_amount: number;
  notes: string | null;
  offer_id: string | null;
  group_booking_id: string | null;
  customerLabel: string;
  servicesLabel: string;
};

type PaymentTxn = {
  appointment_id: string;
  amount_usd: number;
  direction: string;
  payment_type: string;
};

export type ProfessionalDetailsSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  professional: Professional | null;
  specializationNames: string[];
  schedules: WorkSchedule[];
  ratingAverage: number | null;
  ratingCount: number;
  reviews: ReviewRow[];
  toggling?: boolean;
  onEdit: (professional: Professional) => void;
  onManageSchedule: (professionalId: string) => void;
  onToggleActive: (professional: Professional) => void;
  onToggleReviewVisibility?: (reviewId: string, currentlyHidden: boolean) => void;
};

function statusBadgeClass(status: string) {
  const s = String(status || '').toLowerCase();
  if (s === 'completed') return 'bg-emerald-100 text-emerald-800';
  if (s === 'cancelled') return 'bg-slate-200 text-slate-700';
  if (s === 'missed' || s === 'no_show') return 'bg-red-100 text-red-800';
  if (s === 'confirmed') return 'bg-blue-100 text-blue-800';
  return 'bg-amber-100 text-amber-800';
}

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

function customerLabel(appt: any): string {
  const profile = appt?.profiles;
  if (profile) {
    const name = `${profile.first_name || ''} ${profile.last_name || ''}`.trim();
    if (name) return name;
  }
  const walkin = appt?.walkin_contact;
  if (walkin) {
    const parsed = typeof walkin === 'string' ? (() => {
      try {
        return JSON.parse(walkin);
      } catch {
        return null;
      }
    })() : walkin;
    const name = `${parsed?.first_name || ''} ${parsed?.last_name || ''}`.trim();
    if (name) return name;
  }
  return 'Customer';
}

function getDayName(dayOfWeek: number): string {
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  return days[dayOfWeek] || 'Day';
}


function formatTime(time: string): string {
  if (!time) return '—';
  const [hours, minutes] = String(time).slice(0, 5).split(':');
  const hour = parseInt(hours, 10);
  if (Number.isNaN(hour)) return String(time).slice(0, 5);
  const ampm = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 || 12;
  return `${displayHour}:${minutes || '00'} ${ampm}`;
}

function appointmentInvolvesProfessional(appt: any, professionalId: string): boolean {
  if (appt?.professional_id === professionalId) return true;
  const raw = appt?.services;
  const items = Array.isArray(raw)
    ? raw
    : raw?.items && Array.isArray(raw.items)
      ? raw.items
      : [];
  return items.some((svc: any) => {
    const ids = [
      svc?.professional_id,
      svc?.selectedProfessional?.id,
      svc?.finalizedProfessional?.id,
      svc?.professional?.id,
    ].filter(Boolean);
    return ids.includes(professionalId);
  });
}

export function ProfessionalDetailsSheet({
  open,
  onOpenChange,
  professional,
  specializationNames,
  schedules,
  ratingAverage,
  ratingCount,
  reviews,
  toggling = false,
  onEdit,
  onManageSchedule,
  onToggleActive,
  onToggleReviewVisibility,
}: ProfessionalDetailsSheetProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();
  const [loadingAppts, setLoadingAppts] = useState(false);
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [paymentTransactionsMap, setPaymentTransactionsMap] = useState<Record<string, PaymentTxn[]>>({});
  const [dealContext, setDealContext] = useState<DealContext>({
    offersById: {},
    siblingsByGroupId: {},
  });
  const [showHiddenReviews, setShowHiddenReviews] = useState(false);

  useEffect(() => {
    if (!open || !professional?.id) {
      setAppointments([]);
      setPaymentTransactionsMap({});
      setDealContext({ offersById: {}, siblingsByGroupId: {} });
      return;
    }

    let cancelled = false;
    (async () => {
      setLoadingAppts(true);
      try {
        const historyStart = new Date();
        historyStart.setFullYear(historyStart.getFullYear() - 1);
        const from = historyStart.toISOString().slice(0, 10);
        const data = await fetchAllPages<any>((page, pageSize) =>
          api.appointments({ page, pageSize, from, professionalId: professional.id })
        );
        const error = null;
        if (error) throw error;
        if (cancelled) return;

        const mapped: AppointmentRow[] = (data || [])
          .filter((a: any) => appointmentInvolvesProfessional(a, professional.id))
          .map((a: any) => ({
            id: a.id,
            reference_id: a.reference_id,
            appointment_date: a.appointment_date,
            appointment_time: a.appointment_time,
            start_time: a.start_time,
            status: a.status || '',
            total_amount: Number(a.total_amount || 0),
            notes: a.notes || null,
            offer_id: a.offer_id || null,
            group_booking_id: a.group_booking_id || null,
            customerLabel: customerLabel(a),
            servicesLabel: parseServiceLabels(a.services),
          }));
        setAppointments(mapped);

        let nextDealContext: DealContext = { offersById: {}, siblingsByGroupId: {} };
        try {
          nextDealContext = await fetchDealContext(mapped);
        } catch {
          nextDealContext = { offersById: {}, siblingsByGroupId: {} };
        }
        if (cancelled) return;
        setDealContext(nextDealContext);

        const appointmentIds = mapped.map((a) => a.id);
        const siblingIds = Object.values(nextDealContext.siblingsByGroupId)
          .flat()
          .map((sibling) => sibling.id);
        const chainLookupIds = expandPaymentLookupIds(
          appointmentIds,
          buildRescheduleMaps(mapped as any[])
        );
        const paymentIds = [...new Set([...chainLookupIds, ...siblingIds])];

        if (paymentIds.length > 0) {
          const paymentTxns = await fetchPaymentsForAppointmentIds(paymentIds);
          if (cancelled) return;
          const txnMap: Record<string, PaymentTxn[]> = {};
          (paymentTxns || []).forEach((pt: any) => {
            const row: PaymentTxn = {
              appointment_id: pt.appointment_id || pt.appointmentId,
              amount_usd: pt.amount_usd || pt.amountUsd,
              direction: pt.direction,
              payment_type: pt.payment_type || pt.paymentType,
            };
            if (!row.appointment_id) return;
            if (!txnMap[row.appointment_id]) txnMap[row.appointment_id] = [];
            txnMap[row.appointment_id].push(row);
          });
          setPaymentTransactionsMap(txnMap);
        } else {
          setPaymentTransactionsMap({});
        }
      } catch {
        if (!cancelled) {
          setAppointments([]);
          setPaymentTransactionsMap({});
          setDealContext({ offersById: {}, siblingsByGroupId: {} });
        }
      } finally {
        if (!cancelled) setLoadingAppts(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, professional?.id]);

  const counts = appointments.reduce(
    (acc, a) => {
      const s = String(a.status || '').toLowerCase();
      acc.total += 1;
      if (s === 'completed') acc.completed += 1;
      else if (s === 'cancelled') acc.cancelled += 1;
      else if (s === 'missed' || s === 'no_show') acc.missed += 1;
      else acc.upcoming += 1;
      if (s === 'completed') acc.revenue += a.total_amount;
      return acc;
    },
    { total: 0, upcoming: 0, completed: 0, cancelled: 0, missed: 0, revenue: 0 }
  );

  const visibleReviews = showHiddenReviews
    ? reviews
    : reviews.filter((r) => !r.is_hidden);

  const sortedSchedules = [...schedules].sort(
    (a, b) => Number((a as any).day_of_week) - Number((b as any).day_of_week)
  );

  if (!professional) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" className="w-full sm:max-w-xl overflow-y-auto p-0" />
      </Sheet>
    );
  }

  const referenceId = (professional as any).reference_id || null;
  const isActive = !!professional.is_active;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-xl overflow-y-auto p-0 border-l border-[var(--admin-border)]"
      >
        <SheetHeader className="px-5 pt-5 pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)] to-white text-left space-y-1">
          <SheetTitle className="text-slate-900 tracking-tight">Professional details</SheetTitle>
          <SheetDescription className="text-xs text-slate-500">
            Profile, schedule, reviews, and appointments
          </SheetDescription>
        </SheetHeader>

        <div className="px-5 py-5 space-y-5">
          {/* Identity */}
          <div className="flex items-start gap-3">
            <div className="h-16 w-16 rounded-full bg-[var(--admin-blue-soft)] overflow-hidden flex items-center justify-center shrink-0 ring-1 ring-[var(--admin-blue)]/15">
              {professional.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={professional.image_url}
                  alt={professional.name}
                  className="h-16 w-16 object-cover"
                />
              ) : (
                <User className="h-8 w-8 text-[var(--admin-blue)]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-bold text-slate-900 truncate">
                  {professional.name}
                </h3>
                <Badge
                  variant="secondary"
                  className={`text-[10px] font-semibold ${
                    isActive
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {isActive ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {professional.role ? (
                  <Badge
                    variant="secondary"
                    className="rounded-md text-xs font-medium bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)] border border-[var(--admin-border)]"
                  >
                    {professional.role}
                  </Badge>
                ) : null}
                {referenceId ? (
                  <Badge
                    variant="outline"
                    className="rounded-md text-[10px] font-mono font-normal border-[var(--admin-border)] text-slate-500"
                  >
                    {referenceId}
                  </Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5 mt-2 text-sm text-slate-700">
                <Star className="h-4 w-4 text-amber-500" />
                <span className="font-semibold">
                  {ratingAverage != null ? ratingAverage.toFixed(1) : '—'}
                </span>
                <span className="text-slate-500 text-xs">
                  {ratingCount} review{ratingCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Button
              type="button"
              variant="outline"
              className="justify-start gap-2 h-9 rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
              onClick={() => onEdit(professional)}
            >
              <Edit2 className="h-4 w-4" />
              Edit profile
            </Button>
            <Button
              type="button"
              variant="outline"
              className="justify-start gap-2 h-9 rounded-lg border-[var(--admin-border)] hover:bg-[var(--admin-blue-soft)] hover:text-[var(--admin-blue-strong)] hover:border-[var(--admin-blue)]/35"
              onClick={() => onManageSchedule(professional.id)}
            >
              <Clock className="h-4 w-4" />
              Schedule
            </Button>
            <Button
              type="button"
              variant="outline"
              className={`justify-start gap-2 h-9 rounded-lg ${
                isActive
                  ? 'text-orange-700 border-orange-200 hover:bg-orange-50'
                  : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
              }`}
              disabled={toggling}
              onClick={() => onToggleActive(professional)}
            >
              {toggling ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isActive ? (
                <Power className="h-4 w-4" />
              ) : (
                <UserCheck className="h-4 w-4" />
              )}
              {isActive ? 'Deactivate' : 'Activate'}
            </Button>
          </div>

          {/* Bio */}
          <section className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-canvas)]/60 p-4 space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              About
            </h4>
            <p className="text-sm text-slate-700 whitespace-pre-wrap">
              {professional.bio?.trim() || 'No bio added yet.'}
            </p>
            {professional.created_at ? (
              <p className="text-xs text-slate-500 flex items-center gap-1.5 pt-1">
                <Calendar className="h-3.5 w-3.5" />
                Joined {format(new Date(professional.created_at), 'MMM d, yyyy')}
              </p>
            ) : null}
          </section>

          {/* Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: 'Bookings', value: String(counts.total) },
              { label: 'Upcoming', value: String(counts.upcoming) },
              { label: 'Completed', value: String(counts.completed) },
              {
                label: 'Revenue',
                value: formatCurrency(convertFromUSD(counts.revenue)),
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2.5 shadow-sm"
              >
                <p className="text-[10px] uppercase tracking-wide text-slate-500 font-semibold">
                  {item.label}
                </p>
                <p className="text-sm font-bold text-slate-900 mt-0.5 truncate tabular-nums">
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          {/* Specializations */}
          <section className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Specializations
            </h4>
            {specializationNames.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {specializationNames.map((name) => (
                  <Badge
                    key={name}
                    variant="outline"
                    className="text-xs border-[var(--admin-border)] bg-[var(--admin-blue-soft)] text-[var(--admin-blue-strong)]"
                  >
                    {name}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No specializations assigned.</p>
            )}
          </section>

          {/* Schedule */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Work schedule
              </h4>
              <Button
                type="button"
                variant="default"
                size="sm"
                className="h-8 gap-1.5 px-2.5 text-xs font-semibold rounded-lg bg-[var(--admin-blue)] text-white hover:bg-[var(--admin-blue-strong)]"
                onClick={() => onManageSchedule(professional.id)}
              >
                <Clock className="h-3.5 w-3.5" />
                Manage
              </Button>
            </div>
            {sortedSchedules.length > 0 ? (
              <div className="rounded-xl border border-[var(--admin-border)] divide-y divide-[var(--admin-border)] overflow-hidden bg-white">
                {sortedSchedules.map((ws: any) => (
                  <div
                    key={`${ws.day_of_week}-${ws.start_time}`}
                    className="flex items-center justify-between px-3 py-2.5 text-sm"
                  >
                    <span className="font-semibold text-slate-800">
                      {getDayName(Number(ws.day_of_week))}
                    </span>
                    <span className="text-slate-600 tabular-nums">
                      {formatTime(ws.start_time)} – {formatTime(ws.end_time)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No working days configured.</p>
            )}
          </section>

          {/* Reviews */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Recent reviews
              </h4>
              {reviews.some((r) => r.is_hidden) ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => setShowHiddenReviews((v) => !v)}
                >
                  {showHiddenReviews ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      Hide hidden
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      Show hidden
                    </>
                  )}
                </Button>
              ) : null}
            </div>
            {visibleReviews.length === 0 ? (
              <p className="text-sm text-slate-500">No reviews yet.</p>
            ) : (
              <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                {visibleReviews.map((review) => (
                  <div
                    key={review.id}
                    className={`rounded-xl border px-3 py-2 ${
                      review.is_hidden
                        ? 'border-[var(--admin-border)] bg-slate-50 opacity-70'
                        : 'border-[var(--admin-border)] bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {review.reviewer_name || 'Customer'}
                        </p>
                        <div className="flex items-center gap-1 mt-0.5">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <Star
                              key={i}
                              className={`h-3 w-3 ${
                                i < review.rating
                                  ? 'text-amber-500 fill-amber-500'
                                  : 'text-slate-300'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] text-slate-400">
                          {review.created_at
                            ? format(new Date(review.created_at), 'MMM d, yyyy')
                            : ''}
                        </span>
                        {onToggleReviewVisibility ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title={review.is_hidden ? 'Unhide review' : 'Hide review'}
                            onClick={() =>
                              onToggleReviewVisibility(review.id, !!review.is_hidden)
                            }
                          >
                            {review.is_hidden ? (
                              <Eye className="h-3.5 w-3.5" />
                            ) : (
                              <EyeOff className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        ) : null}
                      </div>
                    </div>
                    {review.review_text ? (
                      <p className="text-xs text-slate-600 mt-1.5 line-clamp-3">
                        {review.review_text}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Appointments */}
          <section className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Recent appointments
            </h4>
            {loadingAppts ? (
              <p className="text-sm text-slate-500 py-4 text-center">Loading appointments…</p>
            ) : appointments.length === 0 ? (
              <p className="text-sm text-slate-500 py-4 text-center">No appointments found</p>
            ) : (
              <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                {(() => {
                  const rescheduleMaps = buildRescheduleMaps(appointments as any[]);
                  return appointments.map((appt) => {
                  const time = (appt.appointment_time || appt.start_time || '').slice(0, 5);
                  return (
                    <div
                      key={appt.id}
                      className="rounded-xl border border-[var(--admin-border)] bg-white px-3 py-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">
                            {appt.customerLabel}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 truncate">
                            {appt.servicesLabel}
                          </p>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {appt.appointment_date}
                            {time ? ` · ${time}` : ''}
                            {appt.reference_id ? ` · ${appt.reference_id}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <Badge className={`text-[10px] ${statusBadgeClass(appt.status)}`}>
                            {appt.status || 'upcoming'}
                          </Badge>
                          {(() => {
                            const formatMoney = (usd: number) =>
                              formatCurrency(convertFromUSD(usd));
                            const deal = getDealVisitInfo(appt, dealContext);
                            const amountAppointmentId =
                              deal?.visitIncluded && deal.chargedAppointmentId
                                ? deal.chargedAppointmentId
                                : appt.id;
                            const amountApt =
                              amountAppointmentId === appt.id
                                ? appt
                                : { ...appt, id: amountAppointmentId };
                            const badges = getPaymentAmountBadges(
                              amountApt as any,
                              paymentTransactionsMap,
                              rescheduleMaps
                            );
                            if (paymentBadgesNeedStack(badges)) {
                              return (
                                <div className="mt-1">
                                  <PaymentAmountBadges
                                    badges={badges}
                                    formatMoney={formatMoney}
                                    size="sm"
                                  />
                                </div>
                              );
                            }
                            if (deal) {
                              return (
                                <div className="mt-1">
                                  <DealVisitAmountCell
                                    included={deal.visitIncluded}
                                    visitAmountUSD={deal.visitAmountUSD}
                                    formatMoney={formatMoney}
                                  />
                                </div>
                              );
                            }
                            const fallbackCharge = collectChainPaymentRecords(
                              amountAppointmentId,
                              rescheduleMaps.targetToSource,
                              paymentTransactionsMap
                            )
                              .filter(
                                (p) =>
                                  p.direction === 'charge' &&
                                  (p.payment_type === 'booking_charge' ||
                                    p.payment_type === 'reschedule_fee')
                              )
                              .reduce((sum, p) => sum + Number(p.amount_usd || 0), 0);
                            const displayAmount =
                              appt.total_amount > 0.009 ? appt.total_amount : fallbackCharge;
                            return (
                              <p className="text-xs font-semibold text-slate-900 mt-1">
                                {formatMoney(displayAmount)}
                              </p>
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  );
                });
                })()}
              </div>
            )}
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
