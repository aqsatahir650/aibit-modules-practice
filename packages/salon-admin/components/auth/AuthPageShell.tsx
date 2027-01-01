'use client';

import type { ReactNode } from 'react';
import { AdminBrandMark } from '@/components/AdminBrandMark';
import { Card, CardContent } from '@/components/ui/card';

type AuthPageShellProps = {
  title: string;
  description: string;
  eyebrow?: string;
  children: ReactNode;
  iconTone?: 'default' | 'success';
};

export function AuthPageShell({
  title,
  description,
  eyebrow = 'Salon Control Center',
  children,
  iconTone = 'default',
}: AuthPageShellProps) {
  const iconWrap =
    iconTone === 'success'
      ? 'shadow-lg shadow-emerald-600/25 ring-4 ring-emerald-50'
      : 'shadow-lg shadow-[var(--admin-navy)]/25 ring-4 ring-[var(--admin-blue-soft)]';

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden bg-[var(--admin-canvas)] py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background: `
            radial-gradient(ellipse 80% 55% at 15% -10%, color-mix(in srgb, var(--admin-blue) 22%, transparent), transparent 55%),
            radial-gradient(ellipse 70% 50% at 95% 10%, color-mix(in srgb, var(--admin-navy) 18%, transparent), transparent 50%),
            radial-gradient(ellipse 60% 40% at 50% 110%, color-mix(in srgb, var(--admin-blue) 12%, transparent), transparent 55%),
            linear-gradient(180deg, #EEF6F4 0%, var(--admin-canvas) 45%, #E7F1EF 100%)
          `,
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, color-mix(in srgb, var(--admin-navy) 8%, transparent) 1px, transparent 0)',
          backgroundSize: '22px 22px',
        }}
      />

      <Card className="relative w-full max-w-md mx-4 border-[var(--admin-border)] bg-white/95 shadow-[0_20px_50px_-24px_rgba(34,40,46,0.35)] overflow-hidden backdrop-blur-sm">
        <div className="px-6 pt-6 pb-4 border-b border-[var(--admin-border)] bg-gradient-to-r from-[var(--admin-blue-soft)]/70 via-white to-white">
          <div className="flex flex-col items-center text-center gap-2.5">
            <div className="relative">
              <div
                className={`absolute -inset-1 rounded-full blur-sm ${
                  iconTone === 'success' ? 'bg-emerald-500/15' : 'bg-[var(--admin-blue)]/15'
                }`}
                aria-hidden
              />
              <AdminBrandMark size={56} className={`relative h-14 w-14 rounded-full ${iconWrap}`} />
            </div>
            <div className="space-y-1">
              <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--admin-blue)]">
                {eyebrow}
              </p>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-tight">
                {title}
              </h1>
              <p className="text-sm text-slate-500">{description}</p>
            </div>
          </div>
        </div>
        <CardContent className="px-6 py-5">{children}</CardContent>
      </Card>
    </div>
  );
}
