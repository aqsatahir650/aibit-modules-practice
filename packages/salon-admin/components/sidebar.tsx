'use client';

import React, { Suspense } from 'react';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SheetContent } from '@/components/ui/sheet';
import { LayoutDashboard, Scissors, Users, CircleUser as UserCircle, Calendar, CreditCard, ChartBar as BarChart3, LogOut, UserPlus, LifeBuoy, Settings, Building2, Store, Tag, Sparkles, ChevronDown, MonitorSmartphone, Palette } from 'lucide-react';
import { AdminBrandMark } from '@/components/AdminBrandMark';
import { BranchSwitcher } from './sidebar/BranchSwitcher';
import { useSalon } from '@/lib/salon-context';
import { useAuth } from '@/lib/auth-context';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { useSupportCount } from '@/hooks/useSupportCount';
import { INSIGHTS_SIDEBAR } from '@/lib/insights/catalog';
import { useSearchParams } from 'next/navigation';
import { useSolutionConfig } from '@/lib/solution-config';

interface UserProfile {
  first_name: string | null;
  last_name: string | null;
  role: string;
  profile_image_url?: string | null;
}

function normalizePath(path: string) {
  return path.replace(/\/$/, '') || '/';
}

function handleDashboardNav(extra?: () => void) {
  extra?.();
}

type NavItem = {
  name: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
};

type NavSection = {
  label: string;
  items: NavItem[];
};

const overviewNavigation: NavItem[] = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Insights', href: '/dashboard/insights', icon: Sparkles },
];

const operationsNavigation: NavItem[] = [
  { name: 'POS', href: '/dashboard/pos', icon: MonitorSmartphone },
  { name: 'Appointments', href: '/dashboard/appointments', icon: Calendar },
  { name: 'Payments', href: '/dashboard/payments', icon: CreditCard },
];

const catalogNavigation: NavItem[] = [
  { name: 'Services', href: '/dashboard/services', icon: Scissors },
  { name: 'Offers', href: '/dashboard/offers', icon: Tag },
  { name: 'Professionals', href: '/dashboard/professionals', icon: Users },
  { name: 'Customers', href: '/dashboard/customers', icon: UserPlus },
];

const bottomNavigation: NavItem[] = [
  { name: 'Support', href: '/dashboard/support', icon: LifeBuoy },
];

interface SidebarNavProps {
  pathname: string;
  onNavigate?: () => void;
}

function insightsHref(view: string | null) {
  return view ? `/dashboard/insights/?view=${view}` : '/dashboard/insights/';
}

function SidebarNav({ pathname, onNavigate }: SidebarNavProps) {
  const { isHQ } = useSalon();
  const { isEnabled, branchMode } = useSolutionConfig();
  const searchParams = useSearchParams();
  const currentView = searchParams.get('view');
  const insightsActive = pathname.startsWith('/dashboard/insights');
  const [insightsOpen, setInsightsOpen] = React.useState(insightsActive);

  React.useEffect(() => {
    if (insightsActive) setInsightsOpen(true);
  }, [insightsActive]);

  const sections: NavSection[] = [
    {
      label: 'Overview',
      items: [
        overviewNavigation[0],
        ...(isHQ && branchMode === 'multi' && isEnabled('salon.multibranch')
          ? [{ name: 'Branches', href: '/dashboard/branches', icon: Store }]
          : []),
        ...(isEnabled('salon.insights') ? [overviewNavigation[1]] : []),
      ],
    },
    {
      label: 'Daily ops',
      items: operationsNavigation.filter((item) => {
        if (item.name === 'POS') return isEnabled('salon.pos');
        if (item.name === 'Payments') return true;
        return true;
      }),
    },
    {
      label: 'Catalog',
      items: [
        ...catalogNavigation.filter((item) => item.name !== 'Offers' || isEnabled('salon.packages')),
        ...(isEnabled('salon.reports') ? [{ name: 'Reports', href: '/dashboard/reports', icon: BarChart3 }] : []),
      ],
    },
  ].filter((section) => section.items.length > 0);

  const renderNavItem = (item: NavItem) => {
    const ItemIcon = item.icon;
    if (item.name === 'Insights') {
      return (
        <div key={item.name} className="space-y-0.5">
          <div className="flex items-center">
            <Link
              href="/dashboard/insights/"
              onClick={() => {
                handleDashboardNav(() => {
                  setInsightsOpen(true);
                  onNavigate?.();
                });
              }}
              className={cn(
                'group flex min-w-0 flex-1 items-center px-2.5 py-2 text-sm font-medium rounded-lg transition-colors',
                insightsActive
                  ? 'bg-[var(--admin-blue)] text-white shadow-sm'
                  : 'text-slate-300 hover:bg-[var(--admin-navy-soft)] hover:text-white'
              )}
            >
              <ItemIcon className="mr-2.5 h-4 w-4 flex-shrink-0" />
              {item.name}
            </Link>
            <button
              type="button"
              aria-label="Toggle Insights menu"
              onClick={() => setInsightsOpen((open) => !open)}
              className="mr-1 rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', insightsOpen ? 'rotate-0' : '-rotate-90')} />
            </button>
          </div>
          {insightsOpen ? (
            <div className="mt-0.5 ml-3 space-y-0.5 border-l border-slate-700 pl-2">
              {INSIGHTS_SIDEBAR.map((child) => {
                const ChildIcon = child.icon;
                const href = insightsHref(child.view);
                const isChildActive = insightsActive && (child.view ? currentView === child.view : !currentView);
                return (
                  <Link
                    key={child.name}
                    href={href}
                    onClick={() => {
                      onNavigate?.();
                    }}
                    className={cn(
                      'group flex items-center rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors',
                      isChildActive
                        ? 'bg-[var(--admin-blue-strong)] text-white'
                        : 'text-slate-400 hover:bg-[var(--admin-navy-soft)] hover:text-white'
                    )}
                  >
                    <ChildIcon className="mr-2 h-3.5 w-3.5 flex-shrink-0" />
                    {child.name}
                  </Link>
                );
              })}
            </div>
          ) : null}
        </div>
      );
    }

    const isActive =
      normalizePath(pathname) === normalizePath(item.href) ||
      (item.href !== '/dashboard' && pathname.startsWith(item.href));

    return (
      <Link
        key={item.name}
        href={item.href}
        onClick={() => handleDashboardNav(onNavigate)}
        className={cn(
          'group flex items-center px-2.5 py-2 text-sm font-medium rounded-lg transition-colors',
          isActive
            ? 'bg-[var(--admin-blue)] text-white shadow-sm'
            : 'text-slate-300 hover:bg-[var(--admin-navy-soft)] hover:text-white'
        )}
      >
        <ItemIcon className="mr-2.5 h-4 w-4 flex-shrink-0" />
        {item.name}
      </Link>
    );
  };

  return (
    <div className="flex-1 min-h-0 px-2.5 pt-1.5 pb-2 space-y-3 overflow-y-auto sidebar-scroll">
      {sections.map((section, index) => (
        <div key={section.label} className="space-y-0.5">
          <p
            className={cn(
              'px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500',
              index === 0 ? 'pt-0' : 'pt-1'
            )}
          >
            {section.label}
          </p>
          {section.items.map((item) => renderNavItem(item))}
        </div>
      ))}
    </div>
  );
}


interface AccountSectionProps {
  profile: UserProfile;
  onSignOut: () => void;
  showBrandTheme?: boolean;
}

function AccountSection({ profile, onSignOut, showBrandTheme }: AccountSectionProps) {
  const { isEnabled } = useSolutionConfig();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const displayName = `${profile.first_name || ''} ${profile.last_name || ''}`.trim() || 'Admin User';
  const initials =
    (`${profile.first_name?.charAt(0) || ''}${profile.last_name?.charAt(0) || ''}`.trim() || 'A').toUpperCase();

  return (
    <div className="flex-shrink-0 p-2.5 border-t border-slate-800 relative">
      <button
        className="w-full flex items-center px-2 py-1.5 rounded-md hover:bg-slate-800/70"
        onClick={() => setOpen((v) => !v)}
      >
        <div className="h-8 w-8 rounded-full bg-slate-700 flex items-center justify-center overflow-hidden flex-shrink-0">
          {profile.profile_image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.profile_image_url}
              alt={displayName}
              className="h-full w-full object-cover"
            />
          ) : (
            <span className="text-xs font-medium text-white">
              {initials}
            </span>
          )}
        </div>
        <div className="ml-2.5 text-left flex-1 min-w-0">
          <p className="text-xs font-medium text-white truncate">
            {displayName}
          </p>
          <p className="text-[10px] text-slate-400 capitalize truncate">{profile.role}</p>
        </div>
        <span className="ml-auto text-slate-400 text-[10px] flex-shrink-0">{open ? '▾' : '▴'}</span>
      </button>

      <div
        className={cn(
          'absolute left-2.5 sm:left-3 md:left-4 right-2.5 sm:right-3 md:right-4 bottom-full mb-2 bg-slate-800 rounded-md overflow-hidden border border-slate-700 shadow-lg transform transition-all duration-200 ease-out max-h-[calc(100vh-200px)] overflow-y-auto',
          open ? 'opacity-100 translate-y-0 pointer-events-auto visible' : 'opacity-0 translate-y-2 pointer-events-none invisible'
        )}
      >
        <Link
          href="/dashboard/admin/profile"
          prefetch={false}
          className="flex items-center px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs md:text-sm text-slate-200 hover:bg-slate-700"
          onClick={() => handleDashboardNav(() => setOpen(false))}
        >
          <UserCircle className="mr-2 sm:mr-3 h-3.5 w-3.5 sm:h-4 sm:w-4 md:h-5 md:w-5 flex-shrink-0" />
          Admin Profile
        </Link>
        <Link
          href="/dashboard/salon/profile"
          prefetch={false}
          className="flex items-center px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs md:text-sm text-slate-200 hover:bg-slate-700"
          onClick={() => handleDashboardNav(() => setOpen(false))}
        >
          <Building2 className="mr-2 sm:mr-3 h-3.5 w-3.5 sm:h-4 sm:w-4 md:h-5 md:w-5 flex-shrink-0" />
          Salon Profile
        </Link>
        <Link
          href="/dashboard/settings"
          prefetch={false}
          className="flex items-center px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs md:text-sm text-slate-200 hover:bg-slate-700"
          onClick={() => handleDashboardNav(() => setOpen(false))}
        >
          <Settings className="mr-2 sm:mr-3 h-3.5 w-3.5 sm:h-4 sm:w-4 md:h-5 md:w-5 flex-shrink-0" />
          Settings
        </Link>
        {showBrandTheme && isEnabled('salon.theme') ? (
          <Link
            href="/dashboard/theme"
            prefetch={false}
            className="flex items-center px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs md:text-sm text-slate-200 hover:bg-slate-700"
            onClick={() => handleDashboardNav(() => setOpen(false))}
          >
            <Palette className="mr-2 sm:mr-3 h-3.5 w-3.5 sm:h-4 sm:w-4 md:h-5 md:w-5 flex-shrink-0" />
            Brand theme
          </Link>
        ) : null}
        <Link
          href="/dashboard/admin-manual"
          prefetch={false}
          className="flex items-center px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs md:text-sm text-slate-200 hover:bg-slate-700"
          onClick={() => handleDashboardNav(() => setOpen(false))}
        >
          <BarChart3 className="mr-2 sm:mr-3 h-3.5 w-3.5 sm:h-4 sm:w-4 md:h-5 md:w-5 flex-shrink-0" />
          Admin Manual
        </Link>
        <button
          className="w-full text-left flex items-center px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs md:text-sm text-slate-200 hover:bg-slate-700"
          onClick={onSignOut}
        >
          <LogOut className="mr-2 sm:mr-3 h-3.5 w-3.5 sm:h-4 sm:w-4 md:h-5 md:w-5 flex-shrink-0" />
          Sign Out
        </button>
      </div>
    </div>
  );
}

interface SidebarProps {
  profile: UserProfile;
  onSignOut: () => void;
}

export function Sidebar({ profile, onSignOut }: SidebarProps) {
  const pathname = usePathname();
  const { actor } = useAuth();
  const showBrandTheme = actor?.adminType === 'super_admin';
  const supportCount = useSupportCount();
  const { isEnabled } = useSolutionConfig();

  return (
    <div className="hidden md:fixed md:inset-y-0 md:flex md:w-64 md:flex-col demo-sidebar">
      <div className="flex flex-col flex-grow bg-[var(--admin-navy)] overflow-hidden">
        <div className="flex items-center flex-shrink-0 px-4 pt-6 pb-4 border-b border-white/10">
          <AdminBrandMark />
          <div className="ml-2.5 min-w-0">
            <span className="block text-base font-bold text-white truncate leading-tight">Admin Intelligence</span>
            <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400 truncate">
              Salon control center
            </span>
          </div>
        </div>
        <BranchSwitcher />
        <Suspense fallback={<div className="flex-1 px-2.5 py-2" />}>
          <SidebarNav pathname={pathname} />
        </Suspense>

        <div className="flex-shrink-0 px-2.5 py-2 border-t border-white/10 space-y-0.5 mt-auto relative">
          {isEnabled('salon.notifications') ? <NotificationBell /> : null}

          {bottomNavigation.filter((item) => item.name !== 'Support' || isEnabled('salon.support')).map((item) => {
            const isActive = pathname.startsWith(item.href);
            const ItemIcon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                prefetch={false}
                onClick={() => handleDashboardNav()}
                className={cn(
                  'group flex items-center px-2.5 py-2 text-sm font-medium rounded-lg transition-colors',
                  isActive
                    ? 'bg-[var(--admin-blue)] text-white'
                    : 'text-slate-300 hover:bg-[var(--admin-navy-soft)] hover:text-white'
                )}
              >
                <div className="relative mr-2.5 flex-shrink-0">
                  <ItemIcon className="h-4 w-4" />
                  {supportCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex items-center justify-center h-4 min-w-[16px] px-0.5 bg-red-500 text-white text-[9px] font-semibold rounded-full border-2 border-slate-900">
                      {supportCount > 99 ? '99+' : supportCount}
                    </span>
                  )}
                </div>
                {item.name}
              </Link>
            );
          })}
        </div>

        <AccountSection profile={profile} onSignOut={onSignOut} showBrandTheme={showBrandTheme} />
      </div>
    </div>
  );
}

interface MobileSidebarProps {
  profile: UserProfile;
  onSignOut: () => void;
  onNavigate?: () => void;
}

export function MobileSidebar({ profile, onSignOut, onNavigate }: MobileSidebarProps) {
  const pathname = usePathname();
  const { actor } = useAuth();
  const showBrandTheme = actor?.adminType === 'super_admin';
  const supportCount = useSupportCount();
  const { isEnabled } = useSolutionConfig();

  return (
    <SheetContent side="left" className="w-[280px] sm:w-64 p-0 bg-[var(--admin-navy)]">
      <nav className="flex flex-col h-full">
        <div className="flex items-center px-3 sm:px-4 pt-5 sm:pt-6 pb-3.5 sm:pb-4 border-b border-white/10">
          <AdminBrandMark className="h-7 w-7 sm:h-8 sm:w-8" />
          <div className="ml-2 min-w-0">
            <span className="block text-base sm:text-lg font-bold text-white truncate leading-tight">
              Admin Intelligence
            </span>
            <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-slate-400 truncate">
              Salon control center
            </span>
          </div>
        </div>
        <BranchSwitcher />
        <Suspense fallback={<div className="flex-1 px-2 py-2" />}>
          <SidebarNav pathname={pathname} onNavigate={onNavigate} />
        </Suspense>

        <div className="flex-shrink-0 px-2 sm:px-3 py-2.5 sm:py-3 border-t border-white/10 space-y-0.5 sm:space-y-1 mt-auto">
          {isEnabled('salon.notifications') ? <NotificationBell /> : null}

          {bottomNavigation.filter((item) => item.name !== 'Support' || isEnabled('salon.support')).map((item) => {
            const isActive = pathname.startsWith(item.href);
            const ItemIcon = item.icon;
            return (
              <Link
                key={item.name}
                href={item.href}
                prefetch={false}
                onClick={() => handleDashboardNav(onNavigate)}
                className={cn(
                  'group flex items-center px-2 sm:px-3 py-2 sm:py-2.5 text-xs sm:text-sm font-medium rounded-lg transition-colors',
                  isActive
                    ? 'bg-[var(--admin-blue)] text-white'
                    : 'text-slate-300 hover:bg-[var(--admin-navy-soft)] hover:text-white'
                )}
              >
                <div className="relative mr-2 sm:mr-3 flex-shrink-0">
                  <ItemIcon className="h-4 w-4 sm:h-5 sm:w-5" />
                  {supportCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex items-center justify-center h-4 min-w-[16px] px-1 bg-red-500 text-white text-[9px] font-semibold rounded-full border-2 border-slate-900">
                      {supportCount > 99 ? '99+' : supportCount}
                    </span>
                  )}
                </div>
                {item.name}
              </Link>
            );
          })}
        </div>

        <AccountSection profile={profile} onSignOut={onSignOut} showBrandTheme={showBrandTheme} />
      </nav>
    </SheetContent>
  );
}




