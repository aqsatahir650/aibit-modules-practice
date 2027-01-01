'use client';

import { useEffect, useRef } from 'react';
import { NotificationItem } from './NotificationItem';
import { X, CheckCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAdminNotificationsContext } from '@/lib/admin-notifications-context';
import { notificationHref } from '@/lib/notification-target';

interface NotificationPanelProps {
  onClose: () => void;
}

export function NotificationPanel({ onClose }: NotificationPanelProps) {
  const {
    notifications,
    unreadCount,
    markAllAsRead,
    deleteNotification,
    loading,
  } = useAdminNotificationsContext();
  const panelRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Note: Click outside handling is done in NotificationBell component

  const handleNotificationClick = (notification: { related_id?: string | null; related_type?: string | null; type?: string | null }) => {
    const href = notificationHref(notification);
    if (!href) return;
    router.push(href);
    onClose();
  };

  return (
    <div
      ref={panelRef}
      className="w-full"
    >
      <div className="p-1 sm:p-1.5">
        <div className="px-2 sm:px-3 py-2 sm:py-2.5 border-b border-slate-700 flex flex-row items-center justify-between mb-1">
          <div className="flex items-center gap-2">
            <h3 className="text-xs sm:text-sm font-semibold text-white">Notifications</h3>
            {unreadCount > 0 && (
              <span className="flex items-center justify-center h-4 min-w-[16px] px-1 bg-red-500 text-white text-[9px] font-semibold rounded-full">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                onClick={markAllAsRead}
                className="h-6 w-6 p-0 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors flex items-center justify-center"
                title="Mark all as read"
              >
                <CheckCheck className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              onClick={onClose}
              className="h-6 w-6 p-0 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors flex items-center justify-center"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <div 
          className="max-h-[400px] overflow-y-auto overflow-x-hidden"
          style={{
            scrollbarWidth: 'thin',
            scrollbarColor: '#475569 #0f172a'
          }}
        >
          {loading ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-400">
              Loading notifications…
            </div>
          ) : notifications.length === 0 ? (
            <div className="p-6 text-center text-xs sm:text-sm text-slate-400">
              No notifications
            </div>
          ) : (
            <div className="space-y-0.5 pr-1">
              {notifications.map((notification) => (
                <NotificationItem
                  key={notification.id}
                  notification={notification}
                  onClick={() => handleNotificationClick(notification)}
                  onDelete={() => deleteNotification(notification.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

