'use client';

import { AdminBrandMark } from '@/components/AdminBrandMark';
import { PAGE_TRANSITION_FADE_MS } from '@/lib/page-transition';

type PreparingDashboardProps = {
  title?: string;
  message?: string;
  /** When true, fades the overlay out (caller unmounts after the transition). */
  exiting?: boolean;
};

export function PreparingDashboard({
  title = 'Admin Intelligence',
  message = 'Preparing your dashboard…',
  exiting = false,
}: PreparingDashboardProps) {
  return (
    <div
      className={`fixed inset-0 z-[100] flex min-h-screen flex-col items-center justify-center transition-opacity ease-out ${
        exiting ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{
        transitionDuration: `${PAGE_TRANSITION_FADE_MS}ms`,
        background: `
          radial-gradient(ellipse 80% 55% at 15% -10%, color-mix(in srgb, var(--admin-blue) 22%, transparent), transparent 55%),
          radial-gradient(ellipse 70% 50% at 95% 10%, color-mix(in srgb, var(--admin-navy) 18%, transparent), transparent 50%),
          linear-gradient(180deg, #EEF6F4 0%, var(--admin-canvas) 50%, #E7F1EF 100%)
        `,
      }}
      role="status"
      aria-live="polite"
      aria-busy={!exiting}
    >
      <div className="flex flex-col items-center px-6 text-center">
        <div className="relative mb-6">
          <div className="absolute -inset-2 animate-pulse rounded-full bg-[var(--admin-blue)]/10" />
          <AdminBrandMark
            size={64}
            className="relative h-16 w-16 rounded-full shadow-lg shadow-[var(--admin-navy)]/25 ring-4 ring-[var(--admin-blue-soft)]"
          />
          <div className="absolute -inset-1 animate-spin rounded-full border-2 border-transparent border-t-[var(--admin-blue)] border-r-[var(--admin-blue)]/30" />
        </div>

        <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--admin-blue)] mb-1.5">
          Salon Control Center
        </p>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{title}</h1>
        <p className="mt-2 max-w-xs text-sm text-slate-500 sm:text-base">{message}</p>

        <div className="mt-8 flex items-center gap-1.5" aria-hidden>
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--admin-blue)]/40 [animation-delay:-0.3s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--admin-blue)]/70 [animation-delay:-0.15s]" />
          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-[var(--admin-blue)]" />
        </div>
      </div>
    </div>
  );
}
