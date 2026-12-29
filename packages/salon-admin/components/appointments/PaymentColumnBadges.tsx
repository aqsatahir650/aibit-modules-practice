'use client';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Banknote, CheckCircle2, ChevronDown, Clock3, CreditCard, Ban, RotateCcw, Smartphone } from 'lucide-react';
import {
  getPaymentMethodLabel,
  getPaymentStatusOnlyLabel,
  getPaymentStatusBadgeClasses,
  getPaymentStatusTooltip,
} from '@/lib/payment-status';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  APPOINTMENT_META_TAG_SCALE,
  appointmentMetaTagClass,
} from '@/components/appointments/appointmentMetaTag';

/** Cash unpaid visit that can be marked Paid (collect) after start — not cancelled/missed. */
export function canMarkCashPaymentPaid(appt: {
  payment_method?: string | null;
  payment_status?: string | null;
  status?: string | null;
} | null | undefined, opts: { beforeStart: boolean }): boolean {
  if (!appt || opts.beforeStart) return false;
  if (String(appt.payment_method || '').toLowerCase() !== 'cash') return false;
  if (String(appt.payment_status || '').toLowerCase() === 'paid') return false;
  if (['cancelled', 'no_show'].includes(String(appt.status || '').toLowerCase())) return false;
  return true;
}

/** Matches Status / Branch pills via shared scale. */
const compactBadge = appointmentMetaTagClass('shadow-none');

/** Same width as ChevronDown so Pending (dropdown) and Collected stay optically centered. */
function PaymentChevronSlot({ visible }: { visible: boolean }) {
  return (
    <ChevronDown
      className={cn(
        APPOINTMENT_META_TAG_SCALE.icon,
        'flex-shrink-0',
        visible ? 'text-current opacity-70' : 'opacity-0 pointer-events-none',
      )}
      aria-hidden
    />
  );
}

function PaymentMethodIcon({ method }: { method: string }) {
  const iconClass = cn(APPOINTMENT_META_TAG_SCALE.icon, 'text-slate-600 flex-shrink-0');
  switch (method) {
    case 'card':
      return <CreditCard className={iconClass} aria-hidden />;
    case 'cash':
      return <Banknote className={iconClass} aria-hidden />;
    case 'other':
      return <Smartphone className={iconClass} aria-hidden />;
    default:
      return null;
  }
}

function PaymentStatusIcon({ label }: { label: string }) {
  const iconClass = cn(APPOINTMENT_META_TAG_SCALE.icon, 'flex-shrink-0');
  const normalized = label.toLowerCase();
  if (normalized.includes('pending')) return <Clock3 className={iconClass} aria-hidden />;
  if (normalized.includes('void')) return <Ban className={iconClass} aria-hidden />;
  if (normalized.includes('refund')) return <RotateCcw className={iconClass} aria-hidden />;
  if (normalized.includes('paid') || normalized.includes('collected')) {
    return <CheckCircle2 className={iconClass} aria-hidden />;
  }
  return null;
}

export function PaymentMethodBadge({
  method,
  className,
}: {
  method: string | null | undefined;
  className?: string;
}) {
  const label = getPaymentMethodLabel(method);
  const normalized = (method || '').toLowerCase().trim();

  if (label === '—') {
    return <span className={cn('text-xs text-slate-400', className)}>—</span>;
  }

  return (
    <span className={cn('inline-flex items-center gap-1.5 text-xs text-slate-700', className)}>
      <PaymentMethodIcon method={normalized} />
      {label}
    </span>
  );
}

export function PaymentStatusBadge({
  paymentState,
  paymentMethod,
  className,
}: {
  paymentState: string | null | undefined;
  paymentMethod: string | null | undefined;
  className?: string;
}) {
  const label = getPaymentStatusOnlyLabel(paymentState, paymentMethod);
  const tooltip = getPaymentStatusTooltip(paymentState, paymentMethod);
  const toneClass = getPaymentStatusBadgeClasses(paymentState, paymentMethod);

  if (label === '—') {
    return (
      <span className="inline-flex w-full items-center justify-center">
        <Badge
          variant="outline"
          className={cn(compactBadge, 'text-slate-500 cursor-inherit hover:bg-transparent', className)}
        >
          —
        </Badge>
      </span>
    );
  }

  const badge = (
    <Badge className={cn(toneClass, compactBadge, 'cursor-inherit hover:bg-transparent', className)}>
      <PaymentStatusIcon label={label} />
      <span className="min-w-0 truncate">{label}</span>
      {/* Invisible chevron keeps width/center aligned with editable Pending pills */}
      <PaymentChevronSlot visible={false} />
    </Badge>
  );

  if (!tooltip) {
    return <span className="inline-flex w-full items-center justify-center">{badge}</span>;
  }

  return (
    <TooltipProvider delayDuration={400}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex w-full items-center justify-center" onClick={(e) => e.stopPropagation()}>
            {badge}
          </span>
        </TooltipTrigger>
        <TooltipContent className="bg-slate-900 text-white text-xs max-w-[260px] p-2 leading-snug">
          {tooltip}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * Payment badge with optional Pending → Paid dropdown for cash collect.
 * Paid runs collect-cash via onMarkPaid (same as Collect cash).
 */
export function PaymentStatusCell({
  paymentState,
  paymentMethod,
  className,
  editable = false,
  open,
  onOpenChange,
  onMarkPaid,
  busy = false,
}: {
  paymentState: string | null | undefined;
  paymentMethod: string | null | undefined;
  className?: string;
  editable?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onMarkPaid?: () => void;
  busy?: boolean;
}) {
  const label = getPaymentStatusOnlyLabel(paymentState, paymentMethod);
  const toneClass = getPaymentStatusBadgeClasses(paymentState, paymentMethod);

  if (!editable || !onMarkPaid) {
    return (
      <PaymentStatusBadge
        paymentState={paymentState}
        paymentMethod={paymentMethod}
        className={className}
      />
    );
  }

  return (
    <div className="inline-flex w-full items-center justify-center">
      <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            className={cn(
              'h-auto p-0 hover:bg-transparent hover:text-inherit focus-visible:ring-0 focus-visible:ring-offset-0',
              busy ? 'opacity-50 cursor-not-allowed' : '',
            )}
            disabled={busy}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
            onMouseDown={(e) => e.stopPropagation()}
            data-row-action="true"
          >
            <Badge
              className={cn(
                toneClass,
                compactBadge,
                'cursor-pointer hover:bg-transparent',
                className,
              )}
            >
              <PaymentStatusIcon label={label} />
              <span className="min-w-0 truncate">{label}</span>
              <PaymentChevronSlot visible />
            </Badge>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="center"
          onCloseAutoFocus={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <DropdownMenuItem disabled className="bg-slate-100">
            Pending
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={busy}
            onSelect={(e) => {
              e.preventDefault();
              if (busy) return;
              onMarkPaid();
            }}
          >
            Paid
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
