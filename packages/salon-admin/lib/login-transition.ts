const STORAGE_KEY = 'tt-admin-login-transition';
export const DASHBOARD_READY_EVENT = 'tt-dashboard-ready';

export function markLoginTransition(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(STORAGE_KEY, '1');
}

export function clearLoginTransition(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(STORAGE_KEY);
}

export function isLoginTransition(): boolean {
  if (typeof window === 'undefined') return false;
  return sessionStorage.getItem(STORAGE_KEY) === '1';
}

export function signalDashboardReady(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(DASHBOARD_READY_EVENT));
}
