'use client';

import type { MouseEvent } from 'react';
import { Briefcase, CalendarRange, Scissors } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  isDealSiblingRescheduleSource,
  isOfferPackageManageAll,
} from '@/lib/offer-display';
import { cn } from '@/lib/utils';
import type { ReschedulePairRole } from '@/lib/reschedule-link';

/** Package pill — violet to match reference Service / Package column. */
export const PACKAGE_BADGE_CLASS =
  'bg-violet-50 text-violet-700 border border-violet-200';

export const SERVICE_BADGE_CLASS =
  'bg-sky-50 text-sky-700 border border-sky-200';

export const MULTI_DAY_BADGE_CLASS =
  'bg-amber-50 text-amber-800 border border-amber-200';

export type PackagePairRole = ReschedulePairRole;

type GroupableAppointment = {
  id: string;
  offer_id?: string | null;
  group_booking_id?: string | null;
  package_manage_mode?: 'all' | 'per_day' | null;
  status?: string | null;
  notes?: string | null;
  rescheduled_from_id?: string | null;
  rescheduled_to_id?: string | null;
  cancellation_reason?: string | null;
};

function samePackageGeneration(
  a: GroupableAppointment | null | undefined,
  b: GroupableAppointment | null | undefined
): boolean {
  if (!a || !b) return false;
  return isDealSiblingRescheduleSource(a) === isDealSiblingRescheduleSource(b);
}

/** Adjacent offer-package rows that share group_booking_id + generation → connector rail. */
export function getOfferPackageAdjacentRole(
  appointments: GroupableAppointment[],
  index: number
): PackagePairRole | null {
  const current = appointments[index];
  if (!current || !isOfferPackageManageAll(current)) return null;
  const groupId = current.group_booking_id;
  if (!groupId) return null;

  const prev = appointments[index - 1];
  const next = appointments[index + 1];
  const prevSame =
    Boolean(prev) &&
    isOfferPackageManageAll(prev) &&
    String(prev!.group_booking_id) === String(groupId) &&
    samePackageGeneration(current, prev);
  const nextSame =
    Boolean(next) &&
    isOfferPackageManageAll(next) &&
    String(next!.group_booking_id) === String(groupId) &&
    samePackageGeneration(current, next);

  if (prevSame && nextSame) return 'middle';
  if (nextSame) return 'start';
  if (prevSame) return 'end';
  return null;
}

export function PackageConnector({ role }: { role: PackagePairRole | null }) {
  if (!role) return null;

  return (
    <>
      {role === 'start' && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 top-1/2 -bottom-px w-px -translate-x-1/2 bg-fuchsia-300/90"
        />
      )}
      {role === 'end' && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 -top-px bottom-1/2 w-px -translate-x-1/2 bg-fuchsia-300/90"
        />
      )}
      {role === 'middle' && (
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 -top-px -bottom-px w-px -translate-x-1/2 bg-fuchsia-300/90"
        />
      )}
      <span
        aria-hidden
        className="pointer-events-none absolute left-2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-fuchsia-500 ring-[2px] ring-white"
      />
    </>
  );
}

export function PackageBadge({
  onClick,
  className,
  title,
}: {
  onClick?: (event: MouseEvent) => void;
  className?: string;
  title?: string;
}) {
  const classes = cn(
    PACKAGE_BADGE_CLASS,
    'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 font-medium w-fit rounded-full',
    onClick && 'cursor-pointer',
    className
  );

  const content = (
    <>
      <Briefcase className="h-2.5 w-2.5 flex-shrink-0" aria-hidden />
      Package
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        data-row-action="true"
        title={title || 'Open package overview'}
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          onClick(event);
        }}
        onMouseDown={(event) => event.stopPropagation()}
        className="inline-flex"
      >
        <Badge className={classes}>{content}</Badge>
      </button>
    );
  }

  return (
    <Badge className={classes} title={title}>
      {content}
    </Badge>
  );
}

export function ServiceTypeBadge({ className }: { className?: string }) {
  return (
    <Badge
      className={cn(
        SERVICE_BADGE_CLASS,
        'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 font-medium w-fit rounded-full',
        className
      )}
    >
      <Scissors className="h-2.5 w-2.5 flex-shrink-0" aria-hidden />
      Service
    </Badge>
  );
}

export function MultiDayServiceBadge({ className }: { className?: string }) {
  return (
    <Badge
      className={cn(
        MULTI_DAY_BADGE_CLASS,
        'inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 font-medium w-fit rounded-full whitespace-nowrap',
        className
      )}
    >
      <CalendarRange className="h-2.5 w-2.5 flex-shrink-0" aria-hidden />
      Multi-visit
    </Badge>
  );
}

/** Alias — preferred product label. */
export const MultiVisitBadge = MultiDayServiceBadge;

/** Sibling APT ids — revealed on hover of the ID cell. */
export function PackageSiblingIdsLabel({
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
      <p className="text-[9px] leading-tight text-slate-400">Also in this package</p>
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
                className="font-mono text-fuchsia-700"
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
