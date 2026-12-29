'use client';

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { appointmentMetaTagClass } from '@/components/appointments/appointmentMetaTag';

export {
  APPOINTMENT_ROW_META_TAG_CLASS,
  APPOINTMENT_META_TAG_SCALE,
  appointmentMetaTagClass,
} from '@/components/appointments/appointmentMetaTag';

/** Resolve display branch from appointment fields + optional salon catalog. */
export function resolveAppointmentBranchName(
  apt: { salon_name?: string | null; salon_id?: string | null } | null | undefined,
  salonNameById?: Map<string, string> | Record<string, string> | null
): string | null {
  if (!apt) return null;
  const fromRow = String(apt.salon_name || '').trim();
  if (fromRow) return fromRow;
  const salonId = String(apt.salon_id || '').trim();
  if (!salonId || !salonNameById) return null;
  if (salonNameById instanceof Map) {
    const mapped = salonNameById.get(salonId);
    return mapped ? String(mapped).trim() || null : null;
  }
  const mapped = salonNameById[salonId];
  return mapped ? String(mapped).trim() || null : null;
}

/**
 * Compact branch cue for list rows: truncated label + full name in tooltip.
 */
export function AppointmentBranchLabel({
  name,
  className,
  density = 'compact',
}: {
  name: string | null | undefined;
  className?: string;
  /** `compact` mobile/cards; `table` matches Payment/Status width; `header` detail top. */
  density?: 'compact' | 'table' | 'header';
}) {
  const branch = String(name || '').trim();
  if (!branch) return null;

  const isHeader = density === 'header';
  const isTable = density === 'table';

  return (
    <TooltipProvider delayDuration={250}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              'inline-flex min-w-0 cursor-default items-center rounded-full border border-[var(--admin-border)] bg-[var(--admin-blue-soft)] font-medium leading-none text-[var(--admin-blue-strong)]',
              isHeader
                ? 'mt-2 max-w-full px-2.5 py-1 text-xs whitespace-nowrap'
                : isTable
                  ? appointmentMetaTagClass()
                  : 'max-w-full px-2 py-0.5 text-[10px] whitespace-nowrap',
              className
            )}
            onClick={(event) => event.stopPropagation()}
          >
            <span className="min-w-0 truncate">{branch}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent
          side="top"
          align="start"
          className="max-w-xs border-[var(--admin-border)] bg-white px-3 py-2 text-slate-800 shadow-md"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--admin-blue)]">
            Branch
          </p>
          <p className="mt-0.5 text-sm font-medium leading-snug break-words">{branch}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
