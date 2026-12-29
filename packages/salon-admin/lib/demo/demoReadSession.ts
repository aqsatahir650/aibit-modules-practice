import { api, tokenStore } from '@/lib/api-client';
import { DEMO_CAMPAIGN_ENABLED, isDemoMode } from './demoMode';

const BOOTSTRAP_KEY = 'tts_demo_read_bootstrapped';

/** Demo admin credentials (client-visible for autofill + login on Try demo). */
export function getDemoLoginCredentials(): { email: string; password: string } | null {
  const email = (
    process.env.NEXT_PUBLIC_DEMO_ADMIN_EMAIL ??
    process.env.DEMO_ADMIN_EMAIL ??
    ''
  ).trim();
  const password = (
    process.env.DEMO_ADMIN_PASSWORD ??
    ''
  ).trim();
  if (!email || !password) return null;
  return { email, password };
}

/** True when this tab created an API session only for demo reads. */
export function didBootstrapDemoReadSession(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(BOOTSTRAP_KEY) === '1';
  } catch {
    return false;
  }
}

function markBootstrapped(): void {
  try {
    sessionStorage.setItem(BOOTSTRAP_KEY, '1');
  } catch {
    // ignore
  }
}

/**
 * Sign in with the configured seeded MySQL admin so dashboard reads work.
 * Call after enterDemoMode() so WRITES stay local.
 */
export async function signInDemoAdmin(
  _unused?: unknown,
  credentials?: { email: string; password: string } | null
): Promise<{ email: string }> {
  const creds = credentials ?? getDemoLoginCredentials();
  if (!creds) {
    throw new Error(
      'Demo login is not configured. Set NEXT_PUBLIC_DEMO_ADMIN_EMAIL and NEXT_PUBLIC_DEMO_ADMIN_PASSWORD in .env to a seeded MySQL admin account, then restart the dev server.'
    );
  }

  await api.login(creds.email, creds.password);
  markBootstrapped();
  return { email: creds.email };
}

/**
 * Ensure an API session exists for demo catalog/dashboard reads.
 */
export async function bootstrapDemoReadSession(_unused?: unknown): Promise<void> {
  if (!DEMO_CAMPAIGN_ENABLED || !isDemoMode()) return;
  if (typeof window === 'undefined') return;

  try {
    if (tokenStore.getAccessToken()) return;
    const creds = getDemoLoginCredentials();
    if (!creds) return;
    await signInDemoAdmin(undefined, creds);
  } catch (err) {
    console.warn('[demo] Read session bootstrap failed', err);
    throw err;
  }
}

/** Sign out the temporary demo read session if we created it. */
export async function teardownDemoReadSession(_unused?: unknown): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if (sessionStorage.getItem(BOOTSTRAP_KEY) !== '1') {
      tokenStore.clear();
      return;
    }
    sessionStorage.removeItem(BOOTSTRAP_KEY);
    await api.logout();
  } catch {
    tokenStore.clear();
  }
}
