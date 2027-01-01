import { cn } from '@/lib/utils';

/**
 * Single knob for Appointments table Payment / Status / Branch pills.
 * Change these values to resize all three columns together.
 */
export const APPOINTMENT_META_TAG_SCALE = {
  /** Pill height */
  h: 'h-6',
  /** Fixed width so Payment / Status / Branch stay aligned */
  w: 'w-[7.5rem]',
  text: 'text-[10px]',
  px: 'px-2',
  gap: 'gap-1',
  icon: 'h-2.5 w-2.5',
  /** Multi-visit status chip stack width */
  stackMax: 'max-w-[7.5rem]',
} as const;

/** Shared class for Payment / Status / Branch table pills. */
export function appointmentMetaTagClass(...extra: Array<string | false | null | undefined>) {
  return cn(
    'inline-flex max-w-full shrink-0 items-center justify-center truncate rounded-full font-medium leading-none whitespace-nowrap',
    APPOINTMENT_META_TAG_SCALE.h,
    APPOINTMENT_META_TAG_SCALE.w,
    APPOINTMENT_META_TAG_SCALE.text,
    APPOINTMENT_META_TAG_SCALE.px,
    APPOINTMENT_META_TAG_SCALE.gap,
    ...extra
  );
}

/** @deprecated Prefer appointmentMetaTagClass() — kept for existing imports. */
export const APPOINTMENT_ROW_META_TAG_CLASS = appointmentMetaTagClass();
