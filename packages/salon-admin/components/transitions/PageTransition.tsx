'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

interface PageTransitionProps {
  children: ReactNode;
  className?: string;
}

const ENTER_DURATION = 260;

export function PageTransition({ children, className }: PageTransitionProps) {
  const pathname = usePathname();
  const [entering, setEntering] = useState(true);
  const enterTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setEntering(true);
    if (enterTimerRef.current) clearTimeout(enterTimerRef.current);
    enterTimerRef.current = setTimeout(() => setEntering(false), ENTER_DURATION);
    return () => {
      if (enterTimerRef.current) clearTimeout(enterTimerRef.current);
    };
  }, [pathname]);

  return (
    <div
      className={cn(
        'will-change-transform',
        entering ? 'animate-page-enter' : 'opacity-100',
        className
      )}
    >
      {children}
    </div>
  );
}
