'use client';

import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { CharCount } from '@/components/ui/char-count';
import { FORM_LIMITS, clampText } from '@/lib/form-limits';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerName?: string | null;
  amountLabel?: string | null;
  submitting?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
};

const REASON_MAX = FORM_LIMITS.cancelReason.max;

/**
 * Themed waive-reason dialog (replaces window.prompt).
 */
export function WaiveOutstandingFeesDialog({
  open,
  onOpenChange,
  customerName,
  amountLabel,
  submitting = false,
  onConfirm,
}: Props) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setReason('');
      setError(null);
    }
  }, [open]);

  async function handleConfirm() {
    const trimmed = reason.trim();
    if (!trimmed) {
      setError('Please enter a reason for waiving these dues.');
      return;
    }
    setError(null);
    await onConfirm(trimmed);
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (submitting) return;
        onOpenChange(next);
      }}
    >
      <AlertDialogContent className="max-w-md border-slate-200 bg-white z-[90]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-base text-slate-900">
            Waive outstanding dues
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-1 text-sm text-slate-600">
              <p>
                This permanently clears unpaid cancel / reschedule / missed fees
                {customerName ? (
                  <>
                    {' '}
                    for <span className="font-semibold text-slate-800">{customerName}</span>
                  </>
                ) : null}
                {amountLabel ? (
                  <>
                    {' '}
                    (<span className="font-semibold text-slate-800">{amountLabel}</span>)
                  </>
                ) : null}
                . They will not count as revenue.
              </p>
              <p className="text-xs text-slate-500">
                A reason is required and will appear on payment and appointment history.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="space-y-2 py-1">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="waive-outstanding-reason" className="text-sm text-slate-700">
              Reason <span className="text-red-500">*</span>
            </Label>
            <CharCount length={reason.length} max={REASON_MAX} />
          </div>
          <Textarea
            id="waive-outstanding-reason"
            value={reason}
            maxLength={REASON_MAX}
            disabled={submitting}
            onChange={(e) => {
              setReason(clampText(e.target.value, REASON_MAX));
              if (error) setError(null);
            }}
            placeholder="e.g. Goodwill gesture, admin error, management approval…"
            className="min-h-[96px] resize-y text-sm"
          />
          {error ? <p className="text-xs text-red-600">{error}</p> : null}
        </div>

        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel className="h-8 px-4 text-xs" disabled={submitting}>
            Cancel
          </AlertDialogCancel>
          <Button
            type="button"
            className="h-8 px-4 text-xs bg-amber-900 hover:bg-amber-800 text-white"
            disabled={submitting}
            onClick={(e) => {
              e.preventDefault();
              void handleConfirm();
            }}
          >
            {submitting ? 'Waiving…' : 'Waive dues'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
