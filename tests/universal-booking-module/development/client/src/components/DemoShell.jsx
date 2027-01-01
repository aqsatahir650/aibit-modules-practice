'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, Plus } from 'lucide-react';
import {
  BookingProvider,
  createNextRouterAdapter,
  createBookingAuthAdapter,
  createDemoAuthAdapter,
  DemoRoleToolbar,
  DEMO_NAV_ITEMS,
  isDemoAuthUiEnabled,
} from '@/modules/booking';
import styles from './DemoShell.module.css';

export function DemoShell({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [roleKey, setRoleKey] = useState('customer');
  const [theme, setTheme] = useState('light');
  const demoAuthEnabled = isDemoAuthUiEnabled();

  const routerAdapter = useMemo(
    () =>
      createNextRouterAdapter({
        NextLink: Link,
        router,
        pathname,
        searchParams,
      }),
    [router, pathname, searchParams]
  );

  const authAdapter = useMemo(
    () =>
      demoAuthEnabled
        ? createDemoAuthAdapter(roleKey, createBookingAuthAdapter)
        : createBookingAuthAdapter({
            getCurrentUser: () => null,
            getHeaders: () => ({}),
          }),
    [demoAuthEnabled, roleKey]
  );

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', nextTheme === 'dark');
    }
  };

  const isAdmin = pathname === '/admin' || pathname?.startsWith('/admin/');

  return (
    <div className={`${styles.shell} ${theme === 'dark' ? styles.shellDark : ''}`}>
      <header className={styles.header}>
        <div className={`${styles.headerInner} ${isAdmin ? styles.fluidInner : ''}`}>
          <Link href="/" className={styles.brand}>
            <span className={styles.brandMark}>
              <CalendarDays size={16} />
            </span>
            <span>AiBit Booking</span>
          </Link>

          <nav className={styles.nav} aria-label="Booking navigation">
            {DEMO_NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`${styles.navLink} ${active ? styles.navLinkActive : ''}`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <Link href="/" className={styles.primaryAction}>
            <Plus size={15} />
            <span>New Booking</span>
          </Link>
        </div>
      </header>

      <div className={styles.toolbar}>
        <div className={`${styles.toolbarInner} ${isAdmin ? styles.fluidInner : ''}`}>
          {demoAuthEnabled ? (
            <DemoRoleToolbar
              roleKey={roleKey}
              onRoleChange={setRoleKey}
              theme={theme}
              onToggleTheme={toggleTheme}
            />
          ) : (
            <DemoRoleToolbar roleKey="" onRoleChange={() => {}} theme={theme} onToggleTheme={toggleTheme} />
          )}
        </div>
      </div>

      <main className={`${styles.main} ${isAdmin ? styles.mainFluid : ''}`}>
        <BookingProvider
          key={`provider-${demoAuthEnabled ? roleKey : 'host'}`}
          routerAdapter={routerAdapter}
          authAdapter={authAdapter}
          initialTheme={theme}
        >
          {children}
        </BookingProvider>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.footerInner} ${isAdmin ? styles.fluidInner : ''}`}>
          <span>Universal Booking & Appointment Engine — Portable Next.js & Vite Client</span>
          <span>Optional Payment, SMTP & Google Calendar adapters run safely without external credentials</span>
        </div>
      </footer>
    </div>
  );
}
