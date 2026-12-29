const STORAGE_KEY = 'tt-admin-page-transition';

export const PAGE_READY_EVENT = 'tt-page-ready';
export const PAGE_TRANSITION_START_EVENT = 'tt-page-transition-start';

/** Minimum time the page overlay stays visible before fade-out can begin. */
export const PAGE_TRANSITION_MIN_MS = 350;
/** Opacity fade-out duration before the overlay unmounts. */
export const PAGE_TRANSITION_FADE_MS = 180;

export function markPageTransition(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(STORAGE_KEY, '1');
  window.dispatchEvent(new Event(PAGE_TRANSITION_START_EVENT));
}

export function clearPageTransition(): void {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(STORAGE_KEY);
}

export function isPageTransition(): boolean {
  if (typeof window === 'undefined') return false;
  return sessionStorage.getItem(STORAGE_KEY) === '1';
}

export function signalPageReady(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(PAGE_READY_EVENT));
}
