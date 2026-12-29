'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { enterDemoMode, signInDemoAdmin } from '@/lib/demo';

export default function DemoEntryPage() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        enterDemoMode();
        await signInDemoAdmin();
        // Keep ?demo=1 so copied links reopen demo in a new tab.
        if (!cancelled) router.replace('/dashboard?demo=1');
      } catch (err) {
        console.error(err);
        if (!cancelled) router.replace('/login');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center text-slate-600">
      Starting demo...
    </div>
  );
}
