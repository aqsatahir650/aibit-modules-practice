'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

export default function DashboardSectionLayoutDebug({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { loading, user, profile, signOut } = useAuth();

  console.log('Dashboard Layout Debug:', { loading, user, profile });

  React.useEffect(() => {
    if (loading) return;

    console.log('Checking access:', { user: !!user, profile: !!profile, role: profile?.role });

    // More lenient access control for debugging
    const isAllowed = !!user; // Just check if user exists, ignore profile for now
    
    if (!isAllowed) {
      console.log('Access denied, redirecting to login');
      (async () => {
        try {
          await signOut();
        } catch {}
        router.replace('/login');
      })();
    } else {
      console.log('Access granted');
    }
  }, [loading, user, profile, router, signOut]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-600">
        Loading...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center text-slate-600">
        No user found. Redirecting...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="p-4 bg-yellow-100 border-b">
        <p className="text-sm">
          <strong>Debug Mode:</strong> User: {user?.email} | Profile: {profile ? 'Present' : 'Missing'} | Role: {profile?.role || 'N/A'}
        </p>
      </div>
      {children}
    </div>
  );
}






