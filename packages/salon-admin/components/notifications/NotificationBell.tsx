'use client';

import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { NotificationPanel } from './NotificationPanel';
import { useState, useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { useAdminNotificationsContext } from '@/lib/admin-notifications-context';

export function NotificationBell() {
  const { unreadCount, refresh } = useAdminNotificationsContext();
  const [open, setOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  // Close panel when clicking outside (but not when clicking the button itself)
  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    // Use a small delay to avoid immediate closure when toggling
    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  // Respond to global refresh events (e.g. mark-all-as-read) without refetching on every route change
  useEffect(() => {
    const handleExternalRefresh = () => {
      refresh();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('admin-notifications-refresh', handleExternalRefresh);
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('admin-notifications-refresh', handleExternalRefresh);
      }
    };
  }, [refresh]);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpen((prev) => !prev);
  };

  return (
    <div className="relative" ref={bellRef}>
      <button
        onClick={handleToggle}
        className={cn(
          'w-full group flex items-center px-2.5 py-2 text-sm font-medium rounded-lg transition-colors',
          open
            ? 'bg-slate-800 text-white'
            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
        )}
      >
        <div className="relative mr-2.5 flex-shrink-0">
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 flex items-center justify-center h-4 min-w-[16px] px-0.5 bg-red-500 text-white text-[9px] font-semibold rounded-full border-2 border-slate-900">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </div>
        <span className="flex-1 text-left">Notifications</span>
        <span className="ml-auto text-slate-400 text-[10px]">{open ? '▾' : '▴'}</span>
      </button>
      
      {/* Notification Panel - Opens Upward */}
      <div
        className={cn(
          'absolute left-0 right-0 bottom-full mb-2 bg-slate-900 rounded-lg overflow-hidden border border-slate-700 shadow-lg transform transition-all duration-200 ease-in-out max-h-[calc(100vh-200px)] z-50',
          open ? 'opacity-100 translate-y-0 pointer-events-auto visible' : 'opacity-0 translate-y-2 pointer-events-none invisible'
        )}
      >
        <NotificationPanel onClose={() => setOpen(false)} />
      </div>
    </div>
  );
}
