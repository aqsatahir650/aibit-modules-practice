'use client';

import type { ReactNode } from 'react';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { cn } from '@/lib/utils';

/**
 * Compact badge trigger + smooth magnified preview on hover (portaled, so table overflow won't clip it).
 */
export function BadgeMagnify({
  children,
  preview,
  className,
  contentClassName,
  openDelay = 100,
  closeDelay = 80,
}: {
  children: ReactNode;
  /** Optional larger/custom preview; defaults to cloning children */
  preview?: ReactNode;
  className?: string;
  contentClassName?: string;
  openDelay?: number;
  closeDelay?: number;
}) {
  return (
    <HoverCard openDelay={openDelay} closeDelay={closeDelay}>
      <HoverCardTrigger asChild>
        <span
          className={cn(
            'inline-flex max-w-full cursor-default align-middle outline-none',
            className
          )}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {children}
        </span>
      </HoverCardTrigger>
      <HoverCardContent
        side="top"
        align="center"
        sideOffset={10}
        className={cn(
          'z-[80] w-auto border-0 bg-transparent p-0 shadow-none',
          'data-[state=open]:animate-in data-[state=closed]:animate-out',
          'data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0',
          'data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95',
          'duration-200',
          contentClassName
        )}
      >
        <div className="rounded-xl bg-white/95 p-2 shadow-lg ring-1 ring-slate-200/80 backdrop-blur-sm">
          <div className="origin-bottom scale-[1.55] [&_*]:pointer-events-none">
            {preview ?? children}
          </div>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
