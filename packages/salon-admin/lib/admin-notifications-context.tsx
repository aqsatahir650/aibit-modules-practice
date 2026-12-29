'use client';

import { createContext, useContext, ReactNode } from 'react';
import { useAdminNotifications } from '@/hooks/useAdminNotifications';

type AdminNotificationsContextValue = ReturnType<typeof useAdminNotifications>;

const AdminNotificationsContext = createContext<AdminNotificationsContextValue | null>(null);

interface AdminNotificationsProviderProps {
  children: ReactNode;
}

export function AdminNotificationsProvider({ children }: AdminNotificationsProviderProps) {
  const value = useAdminNotifications();

  return (
    <AdminNotificationsContext.Provider value={value}>
      {children}
    </AdminNotificationsContext.Provider>
  );
}

export function useAdminNotificationsContext(): AdminNotificationsContextValue {
  const ctx = useContext(AdminNotificationsContext);
  if (!ctx) {
    throw new Error('useAdminNotificationsContext must be used within AdminNotificationsProvider');
  }
  return ctx;
}


