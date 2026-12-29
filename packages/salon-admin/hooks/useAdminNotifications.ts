import { useEffect, useState, useCallback } from 'react';
import { api, asList, isEventsConnected, subscribeEvents, tokenStore } from '@/lib/api-client';
import { AdminNotification } from '@/lib/database.types';
import { useSalon, useScopedSalonId } from '@/lib/salon-context';
import { useAuth } from '@/lib/auth-context';

function notificationSalonId(notification: AdminNotification): string | null {
  let meta = (notification as any)?.metadata;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  if (!meta || typeof meta !== 'object') return null;
  const raw = meta.salon_id || meta.salonId || meta.branch_id || null;
  return typeof raw === 'string' && raw.trim() ? raw : null;
}

export function useAdminNotifications() {
  const { user, loading: authLoading } = useAuth();
  const { salonId, viewingAll, isHQ, salonReady } = useSalon();
  const scopedSalonId = useScopedSalonId();
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const scopeNotifications = useCallback(
    (rows: AdminNotification[]): AdminNotification[] => {
      if (viewingAll || !salonId) return rows;
      return rows.filter((row) => {
        const metaSalon = notificationSalonId(row);
        if (metaSalon) return metaSalon === salonId;
        const rowSalon = (row as any).salon_id as string | null;
        if (rowSalon) return rowSalon === salonId;
        return isHQ;
      });
    },
    [isHQ, salonId, viewingAll]
  );

  const fetchNotifications = useCallback(async () => {
    if (!user || !tokenStore.getAccessToken()) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }
    try {
      const data = await api.notifications({ pageSize: 50 }, scopedSalonId);
      const scoped = scopeNotifications(asList<AdminNotification>(data));
      setNotifications(scoped);
      setUnreadCount(scoped.filter((n) => !n.is_read).length);
    } catch (error) {
      console.error('Error fetching admin notifications:', error);
    } finally {
      setLoading(false);
    }
  }, [scopeNotifications, scopedSalonId, user]);

  const markAsRead = useCallback(async (id: string) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('admin-notifications-refresh'));
      }
    } catch (error) {
      console.error('Error marking notification as read:', error);
    }
  }, []);

  const markAllAsRead = useCallback(async () => {
    try {
      const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
      if (unreadIds.length === 0) return;
      await Promise.all(unreadIds.map((id) => api.markNotificationRead(id)));
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('admin-notifications-refresh'));
      }
    } catch (error) {
      console.error('Error marking all notifications as read:', error);
    }
  }, [notifications]);

  const deleteNotification = useCallback(async (id: string) => {
    setNotifications((prev) => {
      const existing = prev.find((n) => n.id === id);
      if (existing && !existing.is_read) {
        setUnreadCount((prevCount) => Math.max(0, prevCount - 1));
      }
      return prev.filter((n) => n.id !== id);
    });
  }, []);

  useEffect(() => {
    if (!salonReady || authLoading || !user || !tokenStore.getAccessToken()) {
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    setLoading(true);
    void fetchNotifications();

    const startPolling = () => {
      if (pollInterval || disposed) return;
      pollInterval = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        void fetchNotifications();
      }, 60_000);
    };

    const unsubscribe = subscribeEvents((type) => {
      if (type === 'ready' || type === 'connected') {
        if (pollInterval) {
          clearInterval(pollInterval);
          pollInterval = null;
        }
        return;
      }
      if (type === 'admin_notification.created' || type === 'notification.created') {
        void fetchNotifications();
      }
    });

    fallbackTimer = setTimeout(() => {
      if (!disposed && !isEventsConnected()) startPolling();
    }, 12_000);

    const handleExternalRefresh = () => {
      void fetchNotifications();
    };

    window.addEventListener('admin-notifications-refresh', handleExternalRefresh);

    return () => {
      disposed = true;
      unsubscribe();
      if (pollInterval) clearInterval(pollInterval);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      window.removeEventListener('admin-notifications-refresh', handleExternalRefresh);
    };
  }, [fetchNotifications, salonReady, salonId, viewingAll, authLoading, user]);

  return {
    notifications,
    unreadCount,
    loading,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    refresh: fetchNotifications,
  };
}
