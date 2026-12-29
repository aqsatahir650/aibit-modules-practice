'use client';

import { UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';

export type BookingSource = 'pos' | 'customer' | 'admin' | string | null | undefined;

export function normalizeBookingSource(value: unknown): 'pos' | 'customer' | 'admin' | null {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  if (raw === 'pos') return 'pos';
  if (raw === 'customer') return 'customer';
  if (raw === 'admin') return 'admin';
  return null;
}

/** Compact pill for Appointments / POS — booking source only (not appointment/payment status). */
export function BookingSourceBadge({
  source,
  className,
  showIcon = false,
}: {
  source: BookingSource;
  className?: string;
  showIcon?: boolean;
}) {
  const normalized = normalizeBookingSource(source);
  if (!normalized) return null;

  if (normalized === 'pos') {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full border border-violet-200/80 bg-violet-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-violet-700 whitespace-nowrap',
          className
        )}
      >
        From POS
      </span>
    );
  }

  if (normalized === 'admin') {
    return (
      <span
        className={cn(
          'inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-600 whitespace-nowrap',
          className
        )}
      >
        Booked by Staff
      </span>
    );
  }

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border border-sky-200/80 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-sky-700 whitespace-nowrap',
        className
      )}
    >
      {showIcon ? <UserRound className="h-2.5 w-2.5 flex-shrink-0" aria-hidden /> : null}
      Booked by Customer
    </span>
  );
}
