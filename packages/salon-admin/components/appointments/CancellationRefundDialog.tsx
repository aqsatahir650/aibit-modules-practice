'use client';

import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AlertTriangle, CheckCircle2, XCircle, Clock } from 'lucide-react';
import { calculateRefund, mapCancelPreviewToRefundCalculation, RefundCalculation } from './CancellationRefundCalculator';
import { useCurrency } from '@/lib/currency-context';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api-client';
import { FORM_LIMITS, clampText, textLengthError } from '@/lib/form-limits';
import { getAdminSalonId } from '@/lib/salon-scope';
import type { Database } from '@/lib/database.types';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { CharCount } from '@/components/ui/char-count';

type CancellationPolicyRow = Database['public']['Tables']['cancellation_policies']['Row'];

interface CancellationRefundDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (
    refundCalculation: RefundCalculation,
    options: {
      applyPolicy: boolean;
      adminComment: string;
    }
  ) => void;
  appointmentDate: string;
  appointmentTime: string;
  originalAmount: number;
  appointmentStatus: string; // To check if it's a no-show
  customerName?: string;
  /** UUID used for cancel-preview API */
  appointmentId?: string;
  /** Display-only reference (APT-…) */
  appointmentReferenceId?: string;
  /**
   * Admin cancel of card-paid appointments: always full refund (no cancel fee).
   * Hides the policy toggle and locks applyPolicy=false.
   */
  forceFullRefund?: boolean;
  /** Prefill admin comment / customer-visible cancel reason */
  initialAdminComment?: string;
  /**
   * Cash bookings: same cancel policy, but fee becomes outstanding dues (no Stripe refund).
   */
  paymentMethod?: 'cash' | 'card' | string | null;
  /**
   * Offer package / group cancel: use aggregated open-visit visit-share preview
   * (covers remaining-visit cancel after some days are already completed).
   */
  groupBookingId?: string | null;
}

export function CancellationRefundDialog({
  open,
  onOpenChange,
  onConfirm,
  appointmentDate,
  appointmentTime,
  originalAmount,
  appointmentStatus,
  customerName,
  appointmentId,
  appointmentReferenceId,
  forceFullRefund = false,
  initialAdminComment = '',
  paymentMethod = 'card',
  groupBookingId = null,
}: CancellationRefundDialogProps) {
  const { convertFromUSD, formatCurrency } = useCurrency();

  const [policyRow, setPolicyRow] = useState<CancellationPolicyRow | null>(null);
  const [policyLoading, setPolicyLoading] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [applyPolicy, setApplyPolicy] = useState(!forceFullRefund);
  const [adminComment, setAdminComment] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  const [previewCalc, setPreviewCalc] = useState<RefundCalculation | null>(null);
  const isNoShow = appointmentStatus === 'no_show';
  const isCash = String(paymentMethod || '').toLowerCase() === 'cash';
  const effectiveApplyPolicy = forceFullRefund ? false : applyPolicy;
  const groupId = String(groupBookingId || '').trim();

  // Server cancel-preview is authoritative (visit share for offer packages).
  // Package / remaining-visit cancel uses aggregated group preview.
  useEffect(() => {
    if (!open || (!appointmentId && !groupId)) {
      setPreviewCalc(null);
      setPreviewError(appointmentId || groupId ? null : 'Missing appointment id for fee preview');
      setPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    (async () => {
      try {
        const preview = groupId
          ? await api.cancelGroupPreview(groupId)
          : await api.cancelPreview(appointmentId!);
        if (cancelled || !preview) return;
        setPreviewCalc(
          mapCancelPreviewToRefundCalculation(preview as any, originalAmount, isNoShow)
        );
      } catch (err: any) {
        console.warn('cancel-preview failed', err);
        if (!cancelled) {
          setPreviewCalc(null);
          setPreviewError(err?.message || 'Could not load cancel fee from server');
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, appointmentId, groupId, originalAmount, isNoShow]);

  // Load cancellation policy (cutoff banner only — fee math comes from preview)
  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    async function loadPolicy() {
      try {
        setPolicyLoading(true);
        const salonId = getAdminSalonId();
        const policies = (await api.policies(salonId || undefined).catch(() => null)) as any;
        const data = policies?.cancellation || null;
        if (cancelled) return;
        setPolicyRow((data || null) as CancellationPolicyRow | null);
      } catch (error) {
        if (!cancelled) {
          console.error('Failed to load cancellation policy:', error);
          setPolicyRow(null);
        }
      } finally {
        if (!cancelled) setPolicyLoading(false);
      }
    }

    loadPolicy();

    return () => {
      cancelled = true;
    };
  }, [open]);

  const refundCalculation = useMemo(() => {
    if (previewCalc) return previewCalc;
    // Fail closed for display — do not invent fees locally
    return calculateRefund(appointmentDate, appointmentTime, originalAmount, new Date(), undefined, isNoShow);
  }, [previewCalc, appointmentDate, appointmentTime, originalAmount, isNoShow]);

  // Cutoff gate comes from cancel-preview only (not local policy math).
  // Full-refund admin cancels ignore cutoff (same as policy override).
  const isBlockedByCutoff =
    effectiveApplyPolicy && Boolean(refundCalculation.cutoffBlocked);
  const cutoffHours = policyRow?.cutoff_hours_before ?? null;

  const formatAmount = (usdAmount: number) => formatCurrency(convertFromUSD(usdAmount));

  useEffect(() => {
    if (!open) return;
    setApplyPolicy(!forceFullRefund);
    setAdminComment(clampText(String(initialAdminComment || '').trim(), FORM_LIMITS.cancelReason.max));
    setCommentError(null);
  }, [open, appointmentId, forceFullRefund, initialAdminComment]);

  const canConfirm = Boolean(previewCalc) && !previewLoading && !policyLoading;

  const effectiveRefundAmount = effectiveApplyPolicy
    ? refundCalculation.refundAmount
    : refundCalculation.originalAmount;
  const effectiveChargeAmount = effectiveApplyPolicy ? refundCalculation.chargeAmount : 0;

  const isConfirmDisabled =
    !canConfirm ||
    adminComment.trim().length === 0 ||
    (isBlockedByCutoff && effectiveApplyPolicy);

  const handleConfirm = () => {
    const trimmed = adminComment.trim();
    if (!trimmed) {
      setCommentError('Please add a comment for this cancellation.');
      return;
    }
    const reasonErr = textLengthError(trimmed, { required: true, ...FORM_LIMITS.cancelReason, label: 'Comment' });
    if (reasonErr) {
      setCommentError(reasonErr);
      return;
    }
    if (!previewCalc) {
      setCommentError('Wait for server fee preview before confirming.');
      return;
    }
    setCommentError(null);
    onConfirm(previewCalc, {
      applyPolicy: effectiveApplyPolicy,
      adminComment: trimmed,
    });
    onOpenChange(false);
  };
  
  const getPolicyIcon = () => {
    switch (refundCalculation.policy) {
      case 'free':
        return <CheckCircle2 className="h-4 w-4 text-green-600" />;
      case 'within24hours':
        return <Clock className="h-4 w-4 text-yellow-600" />;
      case 'lastminute':
      case 'noshow':
        return <AlertTriangle className="h-4 w-4 text-red-600" />;
      default:
        return <XCircle className="h-4 w-4 text-slate-600" />;
    }
  };

  const getPolicyBadge = () => {
    switch (refundCalculation.policy) {
      case 'free':
        return { text: 'Free Cancellation', color: 'bg-green-100 text-green-800' };
      case 'within24hours':
        return { text: 'Within 24 Hours', color: 'bg-yellow-100 text-yellow-800' };
      case 'lastminute':
        return { text: 'Last Minute', color: 'bg-orange-100 text-orange-800' };
      case 'noshow':
        return { text: 'No-Show', color: 'bg-red-100 text-red-800' };
      default:
        return { text: 'Standard', color: 'bg-slate-100 text-slate-800' };
    }
  };

  const policyBadge = getPolicyBadge();

  const hasHeaderMeta = Boolean(customerName || appointmentReferenceId);
  
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] w-[95vw] max-w-[520px] flex-col gap-0 overflow-hidden rounded-xl p-0">
        <DialogHeader className="shrink-0 border-b border-slate-100 px-4 py-3 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2 text-base font-semibold text-slate-900">
            {getPolicyIcon()}
            <span>
              {forceFullRefund
                ? 'Cancel & Full Refund'
                : isCash
                  ? 'Cancellation Policy (Cash)'
                  : 'Cancellation Refund Policy'}
            </span>
          </DialogTitle>
          {hasHeaderMeta && (
            <DialogDescription className="mt-0.5 text-[11px] text-slate-500">
              {customerName && <span className="font-medium text-slate-700">{customerName}</span>}
              {customerName && appointmentReferenceId ? ' · ' : null}
              {appointmentReferenceId ? (
                <span className="font-mono text-slate-600">{appointmentReferenceId}</span>
              ) : null}
            </DialogDescription>
          )}
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 py-3">
          {forceFullRefund ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/90 px-2.5 py-2">
              <p className="text-xs font-medium text-emerald-950">Full refund</p>
              <p className="mt-0.5 text-[11px] leading-snug text-emerald-900/90">
                Admin cancellation of a paid card booking refunds the full amount. Cancellation
                fees and cutoff rules are not applied.
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-900">Apply cancellation policy</span>
                    <span className="text-[10px] text-slate-400">
                      {applyPolicy ? 'On' : 'Overridden'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
                    {applyPolicy
                      ? isCash
                        ? 'Fee follows configured charges and cutoff rules (added to outstanding dues).'
                        : 'Refund follows configured charges and cutoff rules.'
                      : isCash
                        ? 'Override ON — no cancellation fee; cutoff is skipped.'
                        : 'Override ON — full refund; cutoff and fees are skipped.'}
                  </p>
                </div>
                <Switch checked={applyPolicy} onCheckedChange={setApplyPolicy} />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">
                {forceFullRefund ? 'Reason for cancellation' : 'Admin comment'}
              </Label>
              <div className="flex items-center gap-2 shrink-0">
                <CharCount length={adminComment.length} max={FORM_LIMITS.cancelReason.max} />
                <span className="text-[10px] text-slate-400">Required</span>
              </div>
            </div>
            <Textarea
              value={adminComment}
              maxLength={FORM_LIMITS.cancelReason.max}
              onChange={(e) => setAdminComment(clampText(e.target.value, FORM_LIMITS.cancelReason.max))}
              rows={2}
              className="min-h-[3.25rem] resize-none text-sm"
              placeholder={
                forceFullRefund
                  ? 'Enter the reason (visible to the customer)'
                  : 'Why you are cancelling and how the refund is handled…'
              }
            />
            {commentError ? <p className="text-[11px] text-red-500">{commentError}</p> : null}
          </div>

          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
            {previewLoading ? (
              <p className="text-[11px] text-slate-500">Loading fee from server…</p>
            ) : previewError ? (
              <p className="text-[11px] text-red-600">{previewError}</p>
            ) : (
              <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600">Original</span>
              <span className="text-xs font-semibold">{formatAmount(refundCalculation.originalAmount)}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-600">Charge</span>
              <div className="flex items-center gap-1.5">
                <Badge className={`${policyBadge.color} text-[10px] px-1.5 py-0`}>{policyBadge.text}</Badge>
                <span className="text-xs font-semibold text-red-600">
                  -{formatAmount(effectiveChargeAmount)}
                </span>
              </div>
            </div>
            {isCash ? (
              <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2">
                <span className="text-xs font-semibold text-amber-900">Outstanding dues</span>
                <span className="text-sm font-bold text-amber-800">
                  {formatAmount(effectiveChargeAmount)}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2">
                <span className="text-xs font-semibold text-slate-700">Refund</span>
                <span className="text-sm font-bold text-green-600">{formatAmount(effectiveRefundAmount)}</span>
              </div>
            )}
            <p className="text-[11px] leading-snug text-slate-500">
              <Clock className="mr-1 inline h-3 w-3 -mt-px" />
              {refundCalculation.hoursUntilAppointment >= 0
                ? `${refundCalculation.hoursUntilAppointment.toFixed(1)}h until appointment`
                : 'Appointment time has passed'}
              {' · '}
              {isCash
                ? effectiveChargeAmount > 0.009
                  ? 'Fee will be recorded as outstanding dues (collect or waive on Customers).'
                  : 'No cancellation fee in the current policy window.'
                : refundCalculation.message}
            </p>
              </>
            )}
          </div>

          {isBlockedByCutoff ? (
            <Alert variant="destructive" className="border-red-300 py-2">
              <AlertDescription className="text-[11px] leading-snug">
                {cutoffHours != null ? (
                  <>
                    Inside the last <strong>{cutoffHours}h</strong> — customers cannot cancel. Turn policy{' '}
                    <strong>OFF</strong> above to override and proceed.
                  </>
                ) : (
                  <>
                    Server cutoff is blocking customer cancel. Turn policy <strong>OFF</strong> above to
                    override and proceed.
                  </>
                )}
              </AlertDescription>
            </Alert>
          ) : policyLoading ? (
            <p className="text-[11px] text-slate-500">Loading policy…</p>
          ) : policyRow ? (
            <p className="text-[11px] leading-snug text-slate-500">
              {policyRow.fee_policy_enabled && policyRow.fee_window_hours != null && policyRow.fee_percentage != null
                ? `Late cancel: ${policyRow.fee_percentage}% after ${policyRow.fee_window_hours}h. `
                : 'No cancellation fee configured. '}
              {policyRow.cutoff_policy_enabled && policyRow.cutoff_hours_before != null
                ? `Cutoff: ${policyRow.cutoff_hours_before}h before appointment.`
                : 'No cutoff configured.'}
            </p>
          ) : (
            <p className="text-[11px] leading-snug text-slate-500">
              No custom policy — full refund for card cancellations unless rules are added.
            </p>
          )}
        </div>

        <DialogFooter className="shrink-0 gap-2 border-t border-slate-100 px-4 py-3">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            size="sm"
            onClick={handleConfirm}
            variant="default"
            disabled={isConfirmDisabled}
            className={isConfirmDisabled ? '' : 'bg-red-600 hover:bg-red-700'}
          >
            {forceFullRefund
              ? 'Confirm full refund'
              : isCash
                ? effectiveApplyPolicy
                  ? 'Confirm & Apply Policy'
                  : 'Override & Cancel'
                : effectiveApplyPolicy
                  ? 'Confirm & Refund'
                  : 'Override & Cancel'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

