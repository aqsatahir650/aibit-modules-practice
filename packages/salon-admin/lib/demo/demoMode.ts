import { clearDemoStore } from './demoStore';

/** Campaign kill switch — set to false to disable all demo entry points. */
export const DEMO_CAMPAIGN_ENABLED =
  process.env.NODE_ENV !== 'production' && String(process.env.NEXT_PUBLIC_ENABLE_DEMO || '').toLowerCase() === 'true';

function wipeDemoClientCaches(): void {
  try {
    // Lazy require to avoid circular import with api-client ↔ demo.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const api = require('../api-client') as { invalidateApiGetCache?: () => void };
    api.invalidateApiGetCache?.();
  } catch {
    // ignore
  }
}

const DEMO_MODE_KEY = 'tts_demo_mode';
export const DEMO_MODE_CHANGE_EVENT = 'tts_demo_mode_change';

function readDemoFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    // localStorage so a copied URL / new tab in the same browser keeps demo mode.
    // sessionStorage is tab-scoped and caused "paste link → live project".
    if (localStorage.getItem(DEMO_MODE_KEY) === '1') return true;
    // Migrate older tab-only flag once.
    if (sessionStorage.getItem(DEMO_MODE_KEY) === '1') {
      localStorage.setItem(DEMO_MODE_KEY, '1');
      sessionStorage.removeItem(DEMO_MODE_KEY);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function writeDemoFlag(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      localStorage.setItem(DEMO_MODE_KEY, '1');
      sessionStorage.removeItem(DEMO_MODE_KEY);
    } else {
      localStorage.removeItem(DEMO_MODE_KEY);
      sessionStorage.removeItem(DEMO_MODE_KEY);
    }
  } catch {
    // storage unavailable
  }
}

/** Keep ?demo=1 on the address bar so copied links reopen demo. */
export function ensureDemoQueryInUrl(): void {
  if (!DEMO_CAMPAIGN_ENABLED || typeof window === 'undefined') return;
  if (!isDemoMode()) return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('demo') === '1') return;
  params.set('demo', '1');
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}?${nextSearch}${window.location.hash}`;
  window.history.replaceState(null, '', nextUrl);
}

export function clearDemoQueryFromUrl(): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (!params.has('demo')) return;
  params.delete('demo');
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
  window.history.replaceState(null, '', nextUrl);
}

export function isDemoMode(): boolean {
  if (!DEMO_CAMPAIGN_ENABLED) return false;
  if (typeof window === 'undefined') return false;
  return readDemoFlag();
}

export function setDemoMode(enabled: boolean): void {
  if (!DEMO_CAMPAIGN_ENABLED || typeof window === 'undefined') return;
  writeDemoFlag(enabled);
  if (enabled) {
    ensureDemoQueryInUrl();
  } else {
    clearDemoQueryFromUrl();
  }
  window.dispatchEvent(new CustomEvent(DEMO_MODE_CHANGE_EVENT, { detail: { enabled } }));
}

export function clearDemoMode(): void {
  setDemoMode(false);
}

/** Enable demo mode and start a fresh local session. */
export function enterDemoMode(): void {
  if (!DEMO_CAMPAIGN_ENABLED) return;
  clearDemoStore();
  wipeDemoClientCaches();
  setDemoMode(true);
}

/** Exit demo mode and wipe local demo data. */
export function exitDemoMode(): void {
  clearDemoStore();
  wipeDemoClientCaches();
  clearDemoMode();
}

/** Call on app boot and client navigations to enable demo from URL. */
export function syncDemoModeFromUrl(): void {
  if (!DEMO_CAMPAIGN_ENABLED || typeof window === 'undefined') return;

  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);

  if (pathname === '/demo' || params.get('demo') === '1') {
    // Do not strip ?demo=1 — copied dashboard links must reopen demo.
    if (!isDemoMode()) {
      enterDemoMode();
    } else {
      ensureDemoQueryInUrl();
    }
    return;
  }

  // Already in demo (e.g. new tab shared localStorage) — put ?demo=1 back on the bar.
  if (isDemoMode()) {
    ensureDemoQueryInUrl();
  }
}
