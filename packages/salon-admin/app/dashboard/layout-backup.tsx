'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

export default function DashboardSectionLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { loading, user, profile, signOut } = useAuth();

  React.useEffect(() => {
    if (loading) return;

    const isAllowed = !!user && profile?.role === 'admin';
    if (!isAllowed) {
      (async () => {
        try {
          await signOut();
        } catch {}
        router.replace('/login');
      })();
    }
  }, [loading, user, profile, router, signOut]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-600">
        Loading...
      </div>
    );
  }

  if (!user || !(profile?.role === 'admin')) {
    return null;
  }

  return <>{children}</>;
}

