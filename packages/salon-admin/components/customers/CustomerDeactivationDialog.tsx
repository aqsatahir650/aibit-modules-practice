'use client';

import { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertTriangle, Calendar, Clock, User, CreditCard, Banknote, RefreshCw } from 'lucide-react';
import { api, asList, fetchAllPages } from '@/lib/api-client';

function asDialogList(payload: unknown) {
  return asList<any>(payload);
}
import { getAdminSalonId } from '@/lib/salon-scope';
import { useCurrency } from '@/lib/currency-context';
import { adminCancelAppointments } from '@/lib/admin-cancel-appointments';
import {
  fullRefundCalculation,
  mapCancelPreviewToRefundCalculation,
  RefundCalculation,
} from '@/components/appointments/CancellationRefundCalculator';
import { format } from 'date-fns';

/* ─── Types ──────────────────────────────────────────────────────────────── */

interface ActiveAppointment {
  id: string;
  reference_id: string | null;
  appointment_date: string;
  appointment_time: string | null;
  start_time: string | null;
  total_amount: number;
  payment_method: string | null;
  payment_status: string | null;
  payment_intent_id: string | null;
  notes: string | null;
  status: string;
  salon_id?: string | null;
  group_booking_id?: string | null;
  offer_id?: string | null;
  package_manage_mode?: string | null;
  services: string;   // display string
}

interface AppointmentProcessState {
  overridePolicy: boolean; // true = full refund (no fee)
}

interface PolicyRow {
  fee_policy_enabled: boolean | null;
  fee_percentage: number | null;
  fee_window_hours: number | null;
  cutoff_policy_enabled: boolean | null;
  cutoff_hours_before: number | null;
}

export interface CustomerDeactivationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  /** Called when all appointments have been cancelled and the customer deactivated */
  onDeactivated: () => void;
}

/* ─── Helpers ────────────────────────────────────────────────────────────── */

function getTimeString(appt: ActiveAppointment): string {
  const t = appt.appointment_time || appt.start_time || '00:00:00';
  return t.slice(0, 5); // HH:mm
}

function policyLabel(calc: RefundCalculation): { text: string; color: string } {
  switch (calc.policy) {
    case 'free':       return { text: 'Free Cancellation', color: 'bg-green-100 text-green-800' };
    case 'within24hours': return { text: 'Within Window', color: 'bg-amber-100 text-amber-800' };
    case 'lastminute': return { text: 'Late Cancellation', color: 'bg-orange-100 text-orange-800' };
    case 'noshow':     return { text: 'No-show', color: 'bg-red-100 text-red-800' };
    default:           return { text: 'Standard', color: 'bg-slate-100 text-slate-800' };
  }
}

/* ─── Component ──────────────────────────────────────────────────────────── */

export function CustomerDeactivationDialog({
  open,
  onOpenChange,
  customerId,
  customerName,
  onDeactivated,
}: CustomerDeactivationDialogProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();

  const [loading, setLoading] = useState(true);
  const [appointments, setAppointments] = useState<ActiveAppointment[]>([]);
  const [policy, setPolicy] = useState<PolicyRow | null>(null);
  const [previewById, setPreviewById] = useState<Record<string, RefundCalculation>>({});
  const [globalOverride, setGlobalOverride] = useState(false);
  const [perAppt, setPerAppt] = useState<{ [id: string]: AppointmentProcessState }>({});
  const [adminComment, setAdminComment] = useState('');
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  /* ── Load appointments + policy on open ── */
  useEffect(() => {
    if (!open) return;
    setErrors([]);
    setGlobalOverride(false);
    setAdminComment('');
    setProgress(null);
    setPreviewById({});

    async function load() {
      setLoading(true);
      try {
        const today = format(new Date(), 'yyyy-MM-dd');

        const apptData = asDialogList(
          await api.appointments({ page: 1, pageSize: 50, from: today, userId: customerId, status: 'confirmed,pending,no_show' }),
        ).filter((a: any) =>
          ['confirmed', 'pending', 'no_show'].includes(String(a.status || '').toLowerCase())
        );

        const parseServiceLabels = (rawServices: any): string => {
          const arr: any[] = Array.isArray(rawServices)
            ? rawServices
            : rawServices?.items && Array.isArray(rawServices.items)
            ? rawServices.items
            : [];
          if (arr.length === 0) return 'No services';
          return arr
            .map((s: any) => {
              const name = s?.service_name || s?.name || s?.title || 'Service';
              const pro =
                s?.professional_name ||
                s?.professional?.name ||
                s?.selectedProfessional?.name ||
                s?.finalizedProfessional?.name || '';
              return pro ? `${name} — ${pro}` : name;
            })
            .join(', ');
        };

        const mapped: ActiveAppointment[] = (apptData || []).map((a: any) => ({
          id: a.id,
          reference_id: a.reference_id,
          appointment_date: a.appointment_date,
          appointment_time: a.appointment_time,
          start_time: a.start_time,
          total_amount: Number(a.total_amount || 0),
          payment_method: a.payment_method,
          payment_status: a.payment_status,
          payment_intent_id: a.payment_intent_id,
          notes: a.notes || null,
          status: a.status,
          salon_id: a.salon_id ?? null,
          group_booking_id: a.group_booking_id ?? a.groupBookingId ?? null,
          offer_id: a.offer_id ?? a.offerId ?? null,
          package_manage_mode: a.package_manage_mode ?? a.packageManageMode ?? null,
          services: parseServiceLabels(a.services),
        }));

        setAppointments(mapped);
        setPerAppt(
          mapped.reduce((acc, a) => {
            acc[a.id] = { overridePolicy: false };
            return acc;
          }, {} as { [id: string]: AppointmentProcessState })
        );

        // Server cancel-preview for each appointment (authoritative fee display)
        const previews: Record<string, RefundCalculation> = {};
        await Promise.all(
          mapped.map(async (a) => {
            try {
              const preview = await api.cancelPreview(a.id);
              previews[a.id] = mapCancelPreviewToRefundCalculation(
                preview as any,
                a.total_amount,
                a.status === 'no_show'
              );
            } catch {
              previews[a.id] = fullRefundCalculation(
                a.total_amount,
                'Preview unavailable — fee will be set by cancel API'
              );
            }
          })
        );
        setPreviewById(previews);

        const salonId = getAdminSalonId();
        const policies = (await api.policies(salonId || undefined).catch(() => null)) as any;
        setPolicy(policies?.cancellation ?? null);
      } catch (err: any) {
        setErrors([err.message || 'Failed to load appointments']);
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [open, customerId]);

  /* ── Keep per-appt overrides in sync with global toggle ── */
  useEffect(() => {
    setPerAppt((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((id) => {
        next[id] = { ...next[id], overridePolicy: globalOverride };
      });
      return next;
    });
  }, [globalOverride]);

  function calcForAppt(appt: ActiveAppointment): RefundCalculation {
    const override = perAppt[appt.id]?.overridePolicy ?? false;
    if (override) {
      return fullRefundCalculation(appt.total_amount, 'Policy overridden — full refund');
    }
    return (
      previewById[appt.id] ||
      fullRefundCalculation(appt.total_amount, 'Waiting for server cancel-preview…')
    );
  }

  /* ── Process all cancellations then deactivate ── */
  async function handleConfirm() {
    if (processing || appointments.length === 0) return;
    setProcessing(true);
    setErrors([]);
    setProgress({ done: 0, total: appointments.length });

    const reason = adminComment
      ? `Customer deactivated. ${adminComment}`
      : 'Customer account deactivated by admin.';

    try {
      // Offer packages → cancelGroup once; singles → cancelAppointment
      const { cancelled, errors: cancelErrors } = await adminCancelAppointments(
        appointments,
        reason,
        {
          applyPolicy: (appt) => !(perAppt[appt.id]?.overridePolicy ?? false),
          onProgress: (done, total) => setProgress({ done, total }),
        }
      );

      // Deactivate when everything cancelled, or when at least some visits closed
      // (admin sees remaining errors in the dialog).
      const shouldDeactivate =
        cancelErrors.length === 0 || cancelled > 0;

      if (shouldDeactivate) {
        try {
          await api.setCustomerStatus(customerId, 'inactive');
        } catch (err: any) {
          cancelErrors.push(
            `Deactivate failed: ${err?.message || 'Could not set customer inactive'}`
          );
        }
      }

      if (cancelErrors.length > 0) {
        setErrors(cancelErrors);
      } else {
        onDeactivated();
        onOpenChange(false);
      }
    } catch (err: any) {
      setErrors([err?.message || 'Failed to cancel appointments']);
    } finally {
      setProcessing(false);
    }
  }

  /* ─── Render ──────────────────────────────────────────────────────────── */

  const totalRefund = appointments.reduce((sum, a) => sum + calcForAppt(a).refundAmount, 0);
  const cardRefund = appointments
    .filter((a) => (a.payment_method || '').toLowerCase() === 'card' && (a.payment_status || '').toLowerCase() === 'paid')
    .reduce((sum, a) => sum + calcForAppt(a).refundAmount, 0);

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!processing) onOpenChange(v); }}>
      <DialogContent className="max-w-xl w-full p-0 gap-0 overflow-hidden max-h-[90vh] flex flex-col">

        {/* ── Header ── */}
        <div className="px-5 pt-5 pb-4 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2.5 mb-1">
            <div className="flex items-center justify-center h-8 w-8 rounded-full bg-orange-100 shrink-0">
              <AlertTriangle className="h-4 w-4 text-orange-600" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 leading-tight">Deactivate Customer</h2>
              <p className="text-[11px] text-slate-500 leading-tight mt-0.5">{customerName}</p>
            </div>
          </div>
          {!loading && (
            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
              This customer has{' '}
              <span className="font-semibold text-orange-700">{appointments.length}</span>{' '}
              active appointment{appointments.length !== 1 ? 's' : ''} that will be cancelled.
              Review refund details and confirm.
            </p>
          )}
        </div>

        {/* ── Scrollable body ── */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 min-h-0">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-sm text-slate-400 animate-pulse">
              Loading appointments…
            </div>
          ) : (
            <>
              {/* Policy banner */}
              {policy?.fee_policy_enabled && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 space-y-1">
                  <p className="text-xs font-semibold text-amber-800">Active Cancellation Policy</p>
                  <p className="text-[11px] text-amber-700">
                    {policy.fee_percentage}% fee retained if cancelled within {policy.fee_window_hours}h of the appointment.
                    {policy.cutoff_policy_enabled ? ` Hard cutoff: ${policy.cutoff_hours_before}h before.` : ''}
                  </p>
                </div>
              )}

              {/* Global override */}
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-800 leading-snug">Override all policies</p>
                  <p className="text-[11px] text-slate-500 leading-snug mt-0.5">Issue full refunds on all appointments below</p>
                </div>
                <Switch checked={globalOverride} onCheckedChange={setGlobalOverride} disabled={processing} />
              </div>

              {/* Appointments list */}
              {appointments.length === 0 ? (
                <div className="text-center py-6 text-sm text-slate-400">No active appointments found.</div>
              ) : (
                <div className="space-y-3">
                  {appointments.map((appt) => {
                    const calc = calcForAppt(appt);
                    const override = perAppt[appt.id]?.overridePolicy ?? false;
                    const { text: policyText, color: policyColor } = policyLabel(calc);
                    const isCard = (appt.payment_method || '').toLowerCase() === 'card';
                    const isPaidCard = isCard && (appt.payment_status || '').toLowerCase() === 'paid';
                    const displayRefund = override ? appt.total_amount : calc.refundAmount;
                    const displayFee = override ? 0 : calc.chargeAmount;
                    const timeStr = getTimeString(appt);
                    let displayTime = timeStr;
                    try { displayTime = format(new Date(`2000-01-01T${timeStr}`), 'h:mm a'); } catch { /* noop */ }

                    return (
                      <div key={appt.id} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                        {/* Appointment header */}
                        <div className="px-4 py-3 border-b border-slate-100">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                {appt.reference_id && (
                                  <span className="font-mono text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded leading-none">
                                    {appt.reference_id}
                                  </span>
                                )}
                                <span className={`inline-flex items-center text-[9px] font-medium px-1.5 py-0.5 rounded leading-none ${policyColor}`}>
                                  {policyText}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] text-slate-600">
                                <span className="flex items-center gap-1">
                                  <Calendar className="h-3 w-3 shrink-0" />
                                  {format(new Date(appt.appointment_date), 'EEE, MMM d yyyy')}
                                </span>
                                <span className="flex items-center gap-1">
                                  <Clock className="h-3 w-3 shrink-0" />
                                  {displayTime}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 leading-snug truncate max-w-xs">{appt.services}</p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {isCard ? (
                                <CreditCard className="h-3 w-3 text-[var(--admin-blue)]" />
                              ) : (
                                <Banknote className="h-3 w-3 text-green-500" />
                              )}
                              <span className="text-[10px] capitalize text-slate-500">{appt.payment_method || 'N/A'}</span>
                            </div>
                          </div>
                        </div>

                        {/* Amount breakdown */}
                        <div className="grid grid-cols-3 divide-x divide-slate-100 bg-slate-50/60">
                          <div className="px-3 py-2.5 text-center">
                            <p className="text-[9px] uppercase tracking-wide text-slate-400 mb-1">Original</p>
                            <p className="text-xs font-semibold text-slate-700">
                              {formatCurrency(convertFromUSD(appt.total_amount))}
                            </p>
                          </div>
                          <div className="px-3 py-2.5 text-center">
                            <p className="text-[9px] uppercase tracking-wide text-red-400 mb-1">Fee Retained</p>
                            <p className="text-xs font-semibold text-red-600">
                              {displayFee > 0 ? formatCurrency(convertFromUSD(displayFee)) : '—'}
                            </p>
                          </div>
                          <div className="px-3 py-2.5 text-center">
                            <p className={`text-[9px] uppercase tracking-wide mb-1 ${isPaidCard ? 'text-emerald-500' : 'text-slate-400'}`}>
                              Refund
                            </p>
                            <p className={`text-xs font-semibold ${isPaidCard ? 'text-emerald-600' : 'text-slate-400'}`}>
                              {isPaidCard
                                ? formatCurrency(convertFromUSD(displayRefund))
                                : (appt.payment_method || '').toLowerCase() === 'cash'
                                ? 'Cash'
                                : '—'}
                            </p>
                          </div>
                        </div>

                        {/* Per-appointment override */}
                        <div className="flex items-center justify-between px-4 py-2.5 bg-white border-t border-slate-100">
                          <p className="text-[10px] text-slate-500 leading-snug max-w-[60%]">
                            {override ? '✓ Full refund — policy overridden' : calc.message}
                          </p>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] text-slate-400">Override</span>
                            <Switch
                              checked={override}
                              onCheckedChange={(v) =>
                                setPerAppt((prev) => ({
                                  ...prev,
                                  [appt.id]: { ...prev[appt.id], overridePolicy: v },
                                }))
                              }
                              disabled={processing}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Summary row */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-2">Summary</p>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Appointments to cancel</span>
                    <span className="font-semibold text-slate-800">{appointments.length}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Card refunds</span>
                    <span className={`font-semibold ${cardRefund > 0 ? 'text-emerald-700' : 'text-slate-400'}`}>
                      {cardRefund > 0 ? formatCurrency(convertFromUSD(cardRefund)) : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Admin comment */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-700">Admin Note <span className="font-normal text-slate-400">(optional)</span></Label>
                <Textarea
                  placeholder="Reason for deactivating this customer…"
                  value={adminComment}
                  onChange={(e) => setAdminComment(e.target.value)}
                  rows={2}
                  className="text-sm resize-none"
                  disabled={processing}
                />
              </div>

              {/* Errors */}
              {errors.length > 0 && (
                <Alert variant="destructive" className="border-red-200 bg-red-50">
                  <AlertTriangle className="h-4 w-4 text-red-600" />
                  <AlertDescription className="text-red-700">
                    <p className="font-medium text-xs mb-1">Some cancellations could not be processed:</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                      {errors.map((e, i) => <li key={i}>{e}</li>)}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}

              {/* Progress */}
              {processing && progress && (
                <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 rounded-md px-3 py-2 border border-slate-100">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>Cancelling appointment {progress.done} of {progress.total}…</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* ── Footer ── */}
        <div className="px-5 py-4 border-t border-slate-100 bg-slate-50/60 shrink-0 flex items-center justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={processing}
            className="h-8 px-4 text-xs"
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={handleConfirm}
            disabled={loading || processing || appointments.length === 0}
            className="h-8 px-4 text-xs"
          >
            {processing
              ? `Cancelling ${progress?.done ?? 0} / ${progress?.total ?? 0}…`
              : `Cancel ${appointments.length} Appointment${appointments.length !== 1 ? 's' : ''} & Deactivate`}
          </Button>
        </div>

      </DialogContent>
    </Dialog>
  );
}
