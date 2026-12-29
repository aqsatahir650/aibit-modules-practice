import { cn } from '@/lib/utils';

/** Compact live character counter — matches Offers / Salon About styling. */
export function CharCount({
  length,
  max,
  className,
}: {
  length: number;
  max: number;
  className?: string;
}) {
  const over = length > max;
  const atLimit = length >= max;
  return (
    <span
      className={cn(
        'text-[10px] font-medium tabular-nums shrink-0',
        over ? 'text-red-600' : atLimit ? 'text-amber-600' : 'text-slate-400',
        className
      )}
      aria-live="polite"
    >
      {length}/{max}
    </span>
  );
}
