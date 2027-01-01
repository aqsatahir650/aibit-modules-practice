'use client';

import { formatDistanceToNow } from 'date-fns';
import { AdminNotification } from '@/lib/database.types';
import { Calendar, MessageSquare, AlertCircle, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { parseApiDateTime } from '@/lib/format-api-datetime';
import { useAdminNotificationsContext } from '@/lib/admin-notifications-context';

interface NotificationItemProps {
  notification: AdminNotification;
  onClick?: () => void;
  onDelete?: () => void;
}

export function NotificationItem({ notification, onClick, onDelete }: NotificationItemProps) {
  const { markAsRead } = useAdminNotificationsContext();

  const getIcon = () => {
    switch (notification.type) {
      case 'new_booking':
        return <Calendar className="h-4 w-4 text-[#3E9C8C]" />;
      case 'appointment_rescheduled':
        return <Calendar className="h-4 w-4 text-violet-500" />;
      case 'appointment_cancelled':
        return <AlertCircle className="h-4 w-4 text-red-500" />;
      case 'status_change':
      case 'appointment_status_change':
        return <AlertCircle className="h-4 w-4 text-amber-500" />;
      case 'support_request':
      case 'new_support_request':
        return <MessageSquare className="h-4 w-4 text-red-500" />;
      default:
        return <AlertCircle className="h-4 w-4 text-slate-500" />;
    }
  };

  const getTypeBadge = () => {
    switch (notification.type) {
      case 'new_booking':
        return <span className="text-[9px] px-1 py-0.5 bg-[#3E9C8C]/20 text-[#9fd4cb] rounded border border-[#3E9C8C]/30">Booking</span>;
      case 'appointment_rescheduled':
        return <span className="text-[9px] px-1 py-0.5 bg-violet-500/20 text-violet-300 rounded border border-violet-500/30">Reschedule</span>;
      case 'appointment_cancelled':
        return <span className="text-[9px] px-1 py-0.5 bg-red-500/20 text-red-300 rounded border border-red-500/30">Cancelled</span>;
      case 'status_change':
      case 'appointment_status_change':
        return <span className="text-[9px] px-1 py-0.5 bg-amber-500/20 text-amber-300 rounded border border-amber-500/30">Status</span>;
      case 'support_request':
      case 'new_support_request':
        return <span className="text-[9px] px-1 py-0.5 bg-red-500/20 text-red-300 rounded border border-red-500/30">Support</span>;
      default:
        return null;
    }
  };

  const handleClick = () => {
    if (!notification.is_read) {
      markAsRead(notification.id);
    }
    onClick?.();
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.stopPropagation();
    onDelete?.();
  };

  const createdAt = parseApiDateTime(notification.created_at);
  const relativeTime = createdAt
    ? formatDistanceToNow(createdAt, { addSuffix: true })
    : '';

  return (
    <div
      className={cn(
        'px-1.5 sm:px-2 py-1 sm:py-1.5 text-xs sm:text-sm text-slate-300 rounded-md transition-all duration-200 ease-in-out cursor-pointer relative group',
        'hover:bg-slate-800 hover:text-white',
        !notification.is_read && 'bg-slate-800/50 text-white'
      )}
      onClick={handleClick}
    >
      <div className="flex items-start gap-2 w-full">
        <div className="flex-shrink-0 mt-0.5">{getIcon()}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2 mb-0.5">
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium line-clamp-1">
                {notification.title}
              </p>
            </div>
            {!notification.is_read && (
              <div className="h-1.5 w-1.5 rounded-full bg-[#3E9C8C] flex-shrink-0 mt-1" />
            )}
          </div>
          <p className="text-[11px] line-clamp-2 mb-0.5 opacity-90">
            {notification.message}
          </p>
          <div className="flex items-center justify-between">
            <p className="text-[10px] opacity-70">{relativeTime}</p>
            {getTypeBadge()}
          </div>
        </div>
        <button
          onClick={handleDelete}
          className="h-5 w-5 p-0 opacity-0 group-hover:opacity-100 transition-opacity flex-shrink-0 text-slate-400 hover:text-white rounded flex items-center justify-center"
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

