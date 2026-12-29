'use client';

import { cn } from '@/lib/utils';
import { TableCell, TableRow } from '@/components/ui/table';

const ROMAN = [
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'viii',
  'ix',
  'x',
  'xi',
  'xii',
  'xiii',
  'xiv',
  'xv',
  'xvi',
  'xvii',
  'xviii',
  'xix',
  'xx',
] as const;

const TREE_STROKE = 'rgb(203 213 225)'; // slate-300

/** Lower-roman visit index for nested appointment children (i, ii, iii…). */
export function visitChildOrdinal(index: number): string {
  return ROMAN[index] || String(index + 1);
}

export type AppointmentChildNestPosition = 'first' | 'middle' | 'last' | 'only';

export function getAppointmentChildNestPosition(
  index: number,
  total: number
): AppointmentChildNestPosition {
  if (total <= 1) return 'only';
  if (index === 0) return 'first';
  if (index === total - 1) return 'last';
  return 'middle';
}

/** Row itself stays transparent; cell backgrounds form the nested band. */
export const APPOINTMENT_CHILD_ROW_CLASS =
  'h-auto cursor-pointer transition-colors duration-150 border-b-0 bg-transparent hover:bg-transparent';

/** Expanded parent — soft cue, not a “selected” fill. */
export const APPOINTMENT_PARENT_EXPANDED_CLASS = 'bg-[var(--admin-blue-soft)]/25';

export type AppointmentChildCellEdge = 'tree' | 'lead' | 'mid' | 'end';

/**
 * Nested visit cells.
 * Spacing uses inner padding (not white border gutters) so the tree column
 * stays flush and the spine can run continuously across sibling rows.
 */
export function appointmentChildCellClass(
  edge: AppointmentChildCellEdge | 'start' = 'mid',
  selected = false,
  nest: AppointmentChildNestPosition = 'middle'
): string {
  const isFirst = nest === 'first' || nest === 'only';
  const isLast = nest === 'last' || nest === 'only';
  // Use color-mix (not /opacity on hex vars) so the tint actually paints.
  const cardFill = selected
    ? 'bg-[color-mix(in_srgb,var(--admin-blue)_18%,white)]'
    : 'bg-[color-mix(in_srgb,var(--admin-blue)_10%,white)]';
  const resolved: AppointmentChildCellEdge =
    edge === 'start' ? 'tree' : edge;
  const isTree = resolved === 'tree';

  return cn(
    'align-middle transition-colors duration-150',
    isTree && 'relative bg-transparent p-0',
    !isTree &&
      cn(
        cardFill,
        'py-3.5',
        // Hairline between siblings only — outer gap uses spacer rows in the table
        (nest === 'middle' || nest === 'last') &&
          'border-t border-[color-mix(in_srgb,var(--admin-blue)_18%,#e2e8f0)]',
        selected
          ? 'hover:bg-[color-mix(in_srgb,var(--admin-blue)_22%,white)]'
          : 'hover:bg-[color-mix(in_srgb,var(--admin-blue)_14%,white)]'
      ),
    resolved === 'lead' &&
      cn(
        'border-l border-[color-mix(in_srgb,var(--admin-blue)_20%,#e2e8f0)]',
        isFirst && 'rounded-tl-xl',
        isLast && 'rounded-bl-xl'
      ),
    resolved === 'end' &&
      cn(
        'pr-3 border-r border-[color-mix(in_srgb,var(--admin-blue)_20%,#e2e8f0)]',
        isFirst && 'rounded-tr-xl',
        isLast && 'rounded-br-xl'
      ),
    (resolved === 'lead' || resolved === 'mid' || resolved === 'end') &&
      cn(
        isFirst &&
          'border-t border-[color-mix(in_srgb,var(--admin-blue)_20%,#e2e8f0)]',
        isLast &&
          'border-b border-[color-mix(in_srgb,var(--admin-blue)_20%,#e2e8f0)]'
      )
  );
}

/**
 * One continuous tree rail for an expanded child group.
 * Render once in the first child row with `rowSpan={count}` so the spine
 * is a single element (no per-row cuts). Pointer-events none — clicks stay on rows.
 */
export function AppointmentChildTreeRail({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  const n = Math.max(1, count);

  return (
    <div
      className={cn('pointer-events-none absolute inset-0 w-full', className)}
      aria-hidden
    >
      {/* Single spine from near top down to the last elbow */}
      <span
        className="absolute left-[14px] w-[2px]"
        style={{
          backgroundColor: TREE_STROKE,
          top: 10,
          bottom: `${(0.5 / n) * 100}%`,
        }}
      />
      {Array.from({ length: n }, (_, index) => (
        <div
          key={index}
          className="absolute left-0 right-0"
          style={{ top: `${((index + 0.5) / n) * 100}%` }}
        >
          <span
            className="absolute left-[14px] top-0 h-3 w-4 -translate-y-full rounded-bl-[12px] border-b-2 border-l-2"
            style={{ borderColor: TREE_STROKE }}
          />
          <span className="absolute left-[28px] top-0 z-[1] inline-flex h-5 min-w-[1.35rem] -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white px-1.5 text-[10px] font-semibold lowercase leading-none text-slate-500 shadow-sm">
            {visitChildOrdinal(index)}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Single-row tree marker (mobile / fallback). Prefer AppointmentChildTreeRail
 * for desktop expanded groups.
 */
export function AppointmentChildTreeIndex({
  index,
  isLast,
  isFirst = false,
  showOrdinal = true,
  className,
}: {
  index: number;
  isLast: boolean;
  isFirst?: boolean;
  showOrdinal?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'relative mx-auto h-full min-h-[4.25rem] w-11',
        className
      )}
      aria-hidden
    >
      <span
        className={cn(
          'absolute left-[14px] w-[2px]',
          isFirst ? 'top-1' : 'top-0',
          isLast ? 'bottom-1/2' : 'bottom-0'
        )}
        style={{ backgroundColor: TREE_STROKE }}
      />
      <span
        className="absolute left-[14px] top-1/2 h-3 w-4 -translate-y-full rounded-bl-[12px] border-b-2 border-l-2"
        style={{ borderColor: TREE_STROKE }}
      />
      {showOrdinal ? (
        <span className="absolute left-[28px] top-1/2 z-[1] inline-flex h-5 min-w-[1.35rem] -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white px-1.5 text-[10px] font-semibold lowercase leading-none text-slate-500 shadow-sm">
          {visitChildOrdinal(index)}
        </span>
      ) : (
        <span className="absolute left-[30px] top-1/2 z-[1] h-2 w-2 -translate-y-1/2 rounded-full border border-slate-300 bg-white" />
      )}
    </div>
  );
}

/** Compact ID stack for a nested visit (Visit N + APT-…). */
export function AppointmentChildIdStack({
  visitLabel,
  displayId,
  className,
}: {
  visitLabel?: string | null;
  displayId: string;
  className?: string;
}) {
  return (
    <div className={cn('inline-flex flex-col items-center gap-1 text-center', className)}>
      {visitLabel ? (
        <span className="rounded-md bg-white px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-slate-500 ring-1 ring-slate-200/80">
          {visitLabel}
        </span>
      ) : null}
      <span className="font-mono text-[11px] font-medium text-slate-600">{displayId}</span>
    </div>
  );
}

/**
 * Real table spacer above/below a child group.
 * Box-shadow/padding on cells is clipped by table layout — this always shows.
 */
export function AppointmentChildSpacerRow({
  colSpan = 9,
  className,
}: {
  colSpan?: number;
  className?: string;
}) {
  return (
    <TableRow
      className={cn(
        'pointer-events-none border-b-0 hover:bg-transparent',
        className
      )}
      aria-hidden
    >
      <TableCell
        colSpan={colSpan}
        className="border-0 bg-white p-0 align-middle hover:bg-white"
        style={{ padding: 0, border: 'none', background: '#fff' }}
      >
        {/* Empty <td> height collapses in tables — inner block forces the gap. */}
        <div style={{ height: 16, width: '100%', background: '#fff' }} />
      </TableCell>
    </TableRow>
  );
}

/** Mobile nested visit card chrome — clearly indented under the parent. */
export function appointmentChildMobileCardClass(
  isLast: boolean,
  isFirst = false
): string {
  return cn(
    'relative cursor-pointer border border-[color-mix(in_srgb,var(--admin-blue)_20%,#e2e8f0)] bg-[color-mix(in_srgb,var(--admin-blue)_10%,white)] ml-6 mr-1 rounded-xl shadow-none',
    'before:absolute before:-left-3 before:top-[calc(50%-12px)] before:h-3 before:w-3.5',
    'before:rounded-bl-[12px] before:border-b-2 before:border-l-2 before:border-slate-300',
    'after:absolute after:-left-3 after:w-[2px] after:bg-slate-300',
    isFirst ? 'after:top-1 after:h-[calc(50%-1px)] mt-3' : 'after:top-0 after:bottom-0 mt-2.5',
    isLast ? 'mb-3 after:bottom-1/2' : 'mb-0'
  );
}
