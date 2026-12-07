import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Calendar, Sun, Moon } from 'lucide-react';
import { useBookingContext } from '../core/context/BookingContext.jsx';
import { buildDynamicNavigation } from '../feature-registry.js';

export function CustomerLayout({ children, headerSlot = null, footerSlot = null }) {
  const {
    config,
    features,
    labels,
    theme,
    updateRuntimeTheme
} = useBookingContext();
  const location = useLocation();
  const showHeader = config.ui?.showHeader !== false;

  const navItems = buildDynamicNavigation({
    features,
    labels,
    scope: 'customer',
  });

  const toggleDark = () => {
    const nextDark = theme.mode !== 'dark';
    updateRuntimeTheme({
      mode: nextDark ? 'dark' : 'light',
      colors: nextDark
        ? { background: '#0B1120', surface: '#111827', surfaceMuted: '#1E293B', text: '#F8FAFC', textSecondary: '#94A3B8', border: '#1F2937' }
        : { background: '#F8FAFC', surface: '#FFFFFF', surfaceMuted: '#F1F5F9', text: '#0F172A', textSecondary: '#64748B', border: '#E2E8F0' },
    }, false);
  };

  return (
    <div className="min-h-screen flex flex-col">


      {showHeader && (headerSlot || (
        <header
          className="border-b px-6 flex items-center justify-between gap-8"
          style={{
            height: 'var(--booking-header-height)',
            backgroundColor: 'var(--booking-surface)',
            borderColor: 'var(--booking-border)',
          }}
        >
          <Link to="/" className="flex items-center gap-2.5 font-bold text-base whitespace-nowrap shrink-0">
            {theme.branding?.logoUrl ? (
              <img src={theme.branding.logoUrl} alt="" className="h-7 w-7 object-contain" referrerPolicy="no-referrer" />
            ) : (
              <Calendar className="w-5 h-5" style={{ color: 'var(--booking-primary)' }} />
            )}
            <span>{theme.branding?.businessName || 'Booking Studio'}</span>
          </Link>

          <nav className="flex items-center gap-6 overflow-x-auto">
            {navItems.map((item) => {
              const active = location.pathname === item.path;
              return (
                <Link
                  key={item.id}
                  to={item.path}
                  className="text-sm font-medium whitespace-nowrap shrink-0 hover:opacity-80"
                  style={{ color: active ? 'var(--booking-primary)' : 'var(--booking-text-secondary)' }}
                >
                  {item.label}
                </Link>
              );
            })}
            <Link
              to="/admin"
              className="text-sm font-medium whitespace-nowrap shrink-0 hover:opacity-80"
              style={{ color: 'var(--booking-text-secondary)' }}
            >
              Admin Portal
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {config.ui?.enableThemeSwitcher && (
              <button
                type="button"
                onClick={toggleDark}
                aria-label="Toggle color mode"
                className="p-2 border rounded-lg"
                style={{ borderColor: 'var(--booking-border)' }}
              >
                {theme.mode === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
          </div>
        </header>
      ))}

      <main className="flex-1 w-full mx-auto px-4 sm:px-6 py-8" style={{ maxWidth: '1080px' }}>
        {children}
      </main>

      {footerSlot || (
        <footer className="border-t py-4 px-6 text-xs text-center" style={{ borderColor: 'var(--booking-border)', color: 'var(--booking-text-secondary)' }}>
          {theme.branding?.showBranding !== false ? `${theme.branding?.businessName || 'Booking Studio'} · Timezone: ${config.regional?.timezone}` : ''}
        </footer>
      )}
    </div>
  );
}
