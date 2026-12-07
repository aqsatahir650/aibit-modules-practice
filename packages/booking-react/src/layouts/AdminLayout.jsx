import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, CalendarCheck, Calendar, Briefcase, Users, UserCheck,
  Clock, CalendarOff, ListPlus, Palette, ShieldCheck, Sliders, Sun, Moon, Menu, X, ExternalLink,
} from 'lucide-react';
import { useBookingContext } from '../core/context/BookingContext.jsx';
import { buildDynamicNavigation } from '../feature-registry.js';

const ICON_MAP = {
  LayoutDashboard,
  CalendarCheck,
  Calendar,
  Briefcase,
  Users,
  UserCheck,
  Clock,
  CalendarOff,
  ListPlus,
  Palette,
  ShieldCheck,
  Sliders,
};

export function AdminLayout({ children, sidebarSlot = null }) {
  const {
    config,
    features,
    labels,
    theme,
    updateRuntimeTheme
} = useBookingContext();
  const location = useLocation();
  const [mobileNav, setMobileNav] = useState(false);

  const navItems = [
    ...buildDynamicNavigation({ features, labels, scope: 'admin' }),
    { id: 'rulesSettings', label: 'Rules & Labels', path: '/admin/settings', icon: 'Sliders', order: 10 },
  ].sort((a, b) => a.order - b.order);

  const toggleDark = () => {
    const nextDark = theme.mode !== 'dark';
    updateRuntimeTheme({
      mode: nextDark ? 'dark' : 'light',
      colors: nextDark
        ? { background: '#0B1120', surface: '#111827', surfaceMuted: '#1E293B', text: '#F8FAFC', textSecondary: '#94A3B8', border: '#1F2937' }
        : { background: '#F8FAFC', surface: '#FFFFFF', surfaceMuted: '#F1F5F9', text: '#0F172A', textSecondary: '#64748B', border: '#E2E8F0' },
    }, false);
  };

  const showSidebar = config.ui?.showSidebar !== false && config.ui?.layout !== 'topnav';

  return (
    <div className="min-h-screen flex flex-col">
      {/* Explicit Preview / Live API Switcher Banner */}

      <div className="flex-1 flex min-h-0">
        {showSidebar && (sidebarSlot || (
          <aside
            className={`${mobileNav ? 'fixed inset-y-0 left-0 z-40 flex' : 'hidden lg:flex'} flex-col border-r shrink-0`}
            style={{
              width: 'var(--booking-sidebar-width)',
              backgroundColor: 'var(--booking-surface)',
              borderColor: 'var(--booking-border)',
            }}
          >
            <div
              className="px-5 flex items-center justify-between border-b shrink-0"
              style={{ height: 'var(--booking-header-height)', borderColor: 'var(--booking-border)' }}
            >
              <Link to="/admin" className="font-bold text-base truncate">
                {theme.branding?.businessName || 'Booking Studio'}
              </Link>
              <button type="button" onClick={() => setMobileNav(false)} className="lg:hidden p-1" aria-label="Close navigation">
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Admin navigation">
              {navItems.map((item) => {
                const Icon = ICON_MAP[item.icon] || LayoutDashboard;
                const active = location.pathname === item.path;
                return (
                  <Link
                    key={item.id}
                    to={item.path}
                    onClick={() => setMobileNav(false)}
                    className="flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-colors"
                    style={{
                      borderRadius: 'var(--booking-button-radius)',
                      backgroundColor: active ? 'var(--booking-primary)' : 'transparent',
                      color: active ? '#ffffff' : 'var(--booking-text-secondary)',
                    }}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="p-3 border-t" style={{ borderColor: 'var(--booking-border)' }}>
              <Link
                to="/"
                className="flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg hover:opacity-80"
                style={{ color: 'var(--booking-primary)' }}
              >
                <span>Customer Booking View</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </aside>
        ))}

        <div className="flex-1 flex flex-col min-w-0">
          {config.ui?.showHeader !== false && (
            <header
              className="px-6 border-b flex items-center justify-between gap-4 shrink-0"
              style={{
                height: 'var(--booking-header-height)',
                backgroundColor: 'var(--booking-surface)',
                borderColor: 'var(--booking-border)',
              }}
            >
              <div className="flex items-center gap-3">
                {showSidebar && (
                  <button type="button" onClick={() => setMobileNav(true)} className="lg:hidden p-2 border rounded-lg" style={{ borderColor: 'var(--booking-border)' }} aria-label="Open menu">
                    <Menu className="w-4 h-4" />
                  </button>
                )}
                <span className="text-sm font-semibold">Administration Workspace</span>
              </div>

              <div className="flex items-center gap-3">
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
                <Link
                  to="/"
                  className="booking-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <span>{labels.createBooking || 'New Booking'}</span>
                </Link>
              </div>
            </header>
          )}

          <main
            className="flex-1 w-full mx-auto overflow-y-auto"
            style={{
              maxWidth: 'var(--booking-content-max-width)',
              padding: 'var(--booking-content-padding)',
            }}
          >
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
