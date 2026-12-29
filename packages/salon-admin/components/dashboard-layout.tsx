'use client';

import { ReactNode, useEffect, useState, createContext, useContext } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useSalon } from '@/lib/salon-context';
import { Menu } from 'lucide-react';
import { AdminBrandMark } from '@/components/AdminBrandMark';
import { Button } from '@/components/ui/button';
import { Sheet, SheetTrigger } from '@/components/ui/sheet';
import { Sidebar, MobileSidebar } from '@/components/sidebar';
import { BranchSwitcher } from '@/components/sidebar/BranchSwitcher';
import { DashboardPrefetch } from '@/components/dashboard-prefetch';
import { SignOutConfirmationDialog } from '@/components/auth/SignOutConfirmationDialog';
import { PreparingDashboard } from '@/components/auth/PreparingDashboard';
import { isDemoMode } from '@/lib/demo';
import { useSolutionConfig } from '@/lib/solution-config';
import {
  clearLoginTransition,
  DASHBOARD_READY_EVENT,
  isLoginTransition,
} from '@/lib/login-transition';
import { clearPageTransition } from '@/lib/page-transition';

interface DashboardLayoutProps {
  children: ReactNode;
}

const DashboardChromeContext = createContext(false);

/** Full page load — avoids App Router soft-nav races after session clear. */
function redirectToLogin() {
  if (typeof window === 'undefined') return;
  window.location.assign('/login');
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const nested = useContext(DashboardChromeContext);
  const { user, profile, loading, signOut } = useAuth();
  const { isHQ, salonReady } = useSalon();
  const { isEnabled, branchMode, ready: solutionReady } = useSolutionConfig();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showSignOutDialog, setShowSignOutDialog] = useState(false);
  const [loginTransition, setLoginTransition] = useState(() =>
    typeof window !== 'undefined' ? isLoginTransition() : false
  );
  const [homeReady, setHomeReady] = useState(false);

  useEffect(() => {
    if (nested) return;
    if (!loading && !user && !isDemoMode()) {
      redirectToLogin();
    }
  }, [nested, user, loading]);

  useEffect(() => {
    // Only enforce HQ-only routes while authenticated — after logout isHQ
    // flips false and would race router.replace('/dashboard') vs login redirect.
    if (!user || !salonReady || isHQ) return;
    if (
      pathname.startsWith('/dashboard/branches') ||
      pathname.startsWith('/dashboard/locations') ||
      pathname.startsWith('/dashboard/admin/users')
    ) {
      router.replace('/dashboard');
    }
  }, [user, isHQ, pathname, router, salonReady]);

  useEffect(() => {
    if (!user || !solutionReady) return;
    const blocked =
      ((pathname.startsWith('/dashboard/branches') || pathname.startsWith('/dashboard/locations')) &&
        (branchMode === 'single' || !isEnabled('salon.multibranch'))) ||
      (pathname.startsWith('/dashboard/pos') && !isEnabled('salon.pos')) ||
      (pathname.startsWith('/dashboard/offers') && !isEnabled('salon.packages')) ||
      (pathname.startsWith('/dashboard/insights') && !isEnabled('salon.insights')) ||
      (pathname.startsWith('/dashboard/reports') && !isEnabled('salon.reports')) ||
      (pathname.startsWith('/dashboard/theme') && !isEnabled('salon.theme')) ||
      (pathname.startsWith('/dashboard/support') && !isEnabled('salon.support'));
    if (blocked) router.replace('/dashboard');
  }, [user, pathname, router, isEnabled, branchMode, solutionReady]);

  useEffect(() => {
    if (nested) return;
    setLoginTransition(isLoginTransition());
    // In-app page changes keep the dashboard shell visible. Clear any leftover
    // full-screen page overlay flag from an earlier session.
    clearPageTransition();
  }, [nested]);

  useEffect(() => {
    if (nested || !loginTransition) return;

    const onReady = () => setHomeReady(true);
    window.addEventListener(DASHBOARD_READY_EVENT, onReady);
    return () => window.removeEventListener(DASHBOARD_READY_EVENT, onReady);
  }, [nested, loginTransition]);

  useEffect(() => {
    if (nested || !loginTransition) return;
    if (loading || !salonReady) return;

    const onHome = pathname === '/dashboard' || pathname === '/dashboard/';
    if (onHome && !homeReady) return;

    clearLoginTransition();
    setLoginTransition(false);
  }, [nested, loginTransition, loading, salonReady, homeReady, pathname]);

  // Safety valve so a failed/slow fetch cannot leave the overlay forever
  useEffect(() => {
    if (nested || !loginTransition) return;
    const timer = window.setTimeout(() => {
      clearLoginTransition();
      setLoginTransition(false);
      setHomeReady(true);
    }, 20000);
    return () => window.clearTimeout(timer);
  }, [nested, loginTransition]);

  if (nested) {
    return <>{children}</>;
  }

  // Hold chrome until auth + salon scope are ready (avoids empty shell flash)
  if (loading || (Boolean(user) && !salonReady)) {
    return (
      <PreparingDashboard
        message={
          loginTransition
            ? 'Loading your branch dashboard…'
            : loading
              ? 'Checking your session…'
              : 'Loading your salon…'
        }
      />
    );
  }

  if (!user || !profile) {
    return <PreparingDashboard message="Redirecting to login…" />;
  }

  const showLoginOverlay = loginTransition && !homeReady;

  function handleSignOutClick() {
    setShowSignOutDialog(true);
  }

  async function handleSignOutConfirm() {
    clearLoginTransition();
    clearPageTransition();
    try {
      await signOut();
    } finally {
      redirectToLogin();
    }
  }

  const isHomeDashboard =
    pathname === '/dashboard' || pathname === '/dashboard/';
  const isPos = pathname.startsWith('/dashboard/pos');
  const isInsights = pathname.startsWith('/dashboard/insights');
  const fitToViewport = isHomeDashboard || isPos;

  // POS fit-to-screen is owned by PosWorkspace (overlay), so keep normal chrome here.
  return (
    <DashboardChromeContext.Provider value={true}>
    <div
      className={
        isInsights
          ? 'min-h-screen bg-[var(--admin-canvas)]'
          : isHomeDashboard
            ? 'h-screen overflow-hidden bg-[var(--admin-canvas)]'
            : 'min-h-screen bg-[var(--admin-canvas)]'
      }
    >
      <Sidebar profile={profile} onSignOut={handleSignOutClick} />

      <div
        className={`md:pl-64 flex flex-col flex-1 ${
          fitToViewport ? 'h-screen min-h-0 overflow-hidden' : 'min-h-screen'
        }`}
      >
        <div className="sticky top-0 z-10 md:hidden bg-[var(--admin-navy)] px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between demo-mobile-header">
          <div className="flex items-center flex-1 min-w-0">
            <AdminBrandMark className="h-7 w-7 sm:h-8 sm:w-8" />
            <span className="ml-2 text-base sm:text-lg font-bold text-white truncate">Admin Intelligence</span>
          </div>
          <div className="mx-2 flex-1 min-w-0">
            <BranchSwitcher compact />
          </div>
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="text-white flex-shrink-0 h-8 w-8 sm:h-9 sm:w-9">
                <Menu className="h-5 w-5 sm:h-6 sm:w-6" />
              </Button>
            </SheetTrigger>
            <MobileSidebar
              profile={profile}
              onSignOut={handleSignOutClick}
              onNavigate={() => setMobileMenuOpen(false)}
            />
          </Sheet>
        </div>

        <main
          className={
            isPos
              ? // POS fills the content pane; steps scroll internally so actions stay visible
                'flex-1 min-h-0 min-w-0 p-0 overflow-hidden flex flex-col'
              : isHomeDashboard
                ? 'flex-1 min-h-0 min-w-0 overflow-y-auto p-2 sm:p-3 md:p-4 flex flex-col'
              : isInsights
                ? 'flex-1 p-4 sm:p-5 md:p-6'
                : 'flex-1 p-4 sm:p-6 md:p-8'
          }
        >
          <DashboardPrefetch />
          {children}
        </main>
      </div>

      <SignOutConfirmationDialog
        open={showSignOutDialog}
        onOpenChange={setShowSignOutDialog}
        onConfirm={handleSignOutConfirm}
      />

      {showLoginOverlay && (
        <PreparingDashboard message="Loading your branch dashboard…" />
      )}
    </div>
    </DashboardChromeContext.Provider>
  );
}
