'use client';

import type { ReactNode } from 'react';
import { RefreshCcw } from 'lucide-react';
import type { ReschedulePairRole } from '@/lib/reschedule-link';
import { cn } from '@/lib/utils';
import { AppointmentBranchLabel } from '@/components/appointments/AppointmentBranchLabel';

export function RescheduleConnector({
  role,
}: {
  role: ReschedulePairRole | null;
}) {
  if (!role) return null;

  return (
    <>
      {role === 'start' && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 top-1/2 -bottom-px w-px -translate-x-1/2 bg-violet-300/80"
        />
      )}
      {role === 'end' && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 -top-px bottom-1/2 w-px -translate-x-1/2 bg-violet-300/80"
        />
      )}
      {role === 'middle' && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 -top-px -bottom-px w-px -translate-x-1/2 bg-violet-300/80"
        />
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute left-2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-400 ring-[2px] ring-white"
      />
    </>
  );
}

function RelatedIdChip({
  id,
  onClick,
}: {
  id: string;
  onClick?: () => void;
}) {
  const chipClass =
    'inline-flex max-w-full items-center rounded-md bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-violet-700 ring-1 ring-inset ring-violet-200/80 break-all';

  if (onClick) {
    return (
      <button
        type="button"
        data-row-action="true"
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
        className={chipClass}
      >
        {id}
      </button>
    );
  }

  return <span className={chipClass}>{id}</span>;
}

/** Kept for mobile / payments compact callouts. */
export function RescheduleRelationLabel({
  rescheduledToId,
  createdFromId,
  toLabel = 'Rescheduled to',
  fromLabel = 'Rescheduled from',
  onRescheduledToClick,
  onCreatedFromClick,
}: {
  rescheduledToId?: string | null;
  createdFromId?: string | null;
  toLabel?: string;
  fromLabel?: string;
  onRescheduledToClick?: () => void;
  onCreatedFromClick?: () => void;
}) {
  if (!rescheduledToId && !createdFromId) return null;

  return (
    <div className="mt-1 space-y-1">
      {rescheduledToId && (
        <p className="flex items-start gap-1 text-[11px] leading-snug text-violet-600">
          <RefreshCcw className="mt-0.5 h-3 w-3 flex-shrink-0 text-violet-500" aria-hidden />
          <span className="min-w-0">
            {toLabel} <RelatedIdChip id={rescheduledToId} onClick={onRescheduledToClick} />
          </span>
        </p>
      )}
      {createdFromId && (
        <p className="flex items-start gap-1 text-[11px] leading-snug text-violet-600">
          <RefreshCcw className="mt-0.5 h-3 w-3 flex-shrink-0 text-violet-500" aria-hidden />
          <span className="min-w-0">
            {fromLabel} <RelatedIdChip id={createdFromId} onClick={onCreatedFromClick} />
          </span>
        </p>
      )}
    </div>
  );
}

export type AppointmentHistoryItem = {
  id: string;
  label: string;
};

/** Linked multi-day / by-service sibling APT ids under the primary appointment id. */
export function GroupSiblingIdsLabel({
  siblings,
  currentAppointmentId,
  onSiblingClick,
}: {
  siblings: Array<{ id: string; reference_id?: string | null }>;
  currentAppointmentId: string;
  onSiblingClick?: (appointmentId: string) => void;
}) {
  const others = siblings.filter((s) => s.id && s.id !== currentAppointmentId);
  if (!others.length) return null;

  return (
    <div className="mt-0.5 space-y-px">
      {others.map((sibling) => {
        const label = sibling.reference_id || sibling.id.slice(0, 8);
        return (
          <p key={sibling.id} className="text-[9px] leading-tight text-slate-400">
            {onSiblingClick ? (
              <button
                type="button"
                data-row-action="true"
                onClick={(event) => {
                  event.stopPropagation();
                  onSiblingClick(sibling.id);
                }}
                className="font-mono text-violet-600"
              >
                {label}
              </button>
            ) : (
              <span className="font-mono text-slate-500">{label}</span>
            )}
          </p>
        );
      })}
    </div>
  );
}

/**
 * Compact Appointment column: ID + booking-source badge.
 * Type (SING-/BUN-) and Rescheduled status live on the ID / Status column —
 * not duplicated under the ID. Expand chevron covers nested visits.
 */
export function AppointmentIdWithRescheduleLink({
  displayId,
  fallbackId,
  pairRole,
  className,
  packagePairRole,
  inlineBadge,
  branchName,
}: {
  displayId: string;
  fallbackId?: string;
  pairRole: ReschedulePairRole | null;
  rescheduledToId?: string | null;
  createdFromId?: string | null;
  className?: string;
  onRescheduledToClick?: () => void;
  onCreatedFromClick?: () => void;
  groupSiblingIds?: Array<{ id: string; reference_id?: string | null }>;
  onGroupSiblingClick?: (appointmentId: string) => void;
  /** @deprecated Unused — type is implied by ID prefix (SING-/BUN-). */
  visitLabel?: string | null;
  packageSiblingIds?: Array<{ id: string; reference_id?: string | null }>;
  onPackageSiblingClick?: (appointmentId: string) => void;
  packagePairRole?: ReschedulePairRole | null;
  inlineBadge?: ReactNode;
  historyItems?: AppointmentHistoryItem[];
  onHistoryItemClick?: (appointmentId: string) => void;
  /** Branch / salon display name for this visit. */
  branchName?: string | null;
}) {
  const isFallback = Boolean(fallbackId) && displayId === fallbackId?.slice(0, 8);
  const indented = Boolean(pairRole || packagePairRole);

  return (
    <div
      className={cn(
        'group relative min-w-0 w-full flex flex-col gap-1.5',
        indented && 'pl-3.5',
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-center gap-2 min-w-0">
        <span
          className={cn(
            'font-mono text-[13px] font-bold tracking-tight break-all leading-none',
            isFallback ? 'text-slate-400' : 'text-[var(--admin-blue)]'
          )}
          title={fallbackId && isFallback ? fallbackId : undefined}
        >
          {displayId}
        </span>
        {inlineBadge}
      </div>
      {branchName ? (
        <AppointmentBranchLabel name={branchName} className="max-w-[12rem] mx-auto" />
      ) : null}
    </div>
  );
}
