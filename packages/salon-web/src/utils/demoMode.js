/**
 * Campaign Demo Mode (web)
 * When enabled, users can try booking/favorites locally.
 * Nothing is written to Supabase / Stripe.
 *
 * Enable: "Try Demo" on the login modal
 * Disable: Exit demo banner, clearDemoMode(), or DEMO_CAMPAIGN_ENABLED = false
 *
 * All demo state lives in localStorage so testers can reload mid-session.
 * Exiting demo (or turning the campaign off) clears every demo key.
 */

export const DEMO_STORAGE_KEY = 'tts_demo_mode'
export const DEMO_STORE_KEY = 'tts_demo_store'
export const DEMO_PREFERRED_SALON_KEY = 'tts_demo_preferred_salon_id'
// Valid UUID shape so any stray query/filter does not fail Postgres type checks
export const DEMO_USER_ID = '00000000-0000-4000-8000-000000000001'
export const DEMO_ENABLED_EVENT = 'tts-demo-mode-changed'

/** Fake signed-in user used only while demo mode is active */
export const DEMO_AUTH_USER = {
  id: DEMO_USER_ID,
  email: 'demo@timelesstrends.demo',
  user_metadata: {
    role: 'customer',
    full_name: 'Demo User',
    first_name: 'Demo',
    last_name: 'User',
    is_demo: true,
  },
  app_metadata: { provider: 'demo' },
  _demo: true,
}

export const DEMO_PROFILE = {
  id: DEMO_USER_ID,
  first_name: 'Demo',
  last_name: 'User',
  full_name: 'Demo User',
  email: 'demo@timelesstrends.demo',
  mobile: '0000000000',
  country_code: '+1',
  date_of_birth: '1995-01-01',
  gender: '',
  role: 'customer',
  account_status: 'active',
  profile_image_url: null,
  avatar_url: null,
  _demo: true,
}

/** Feature switch — set false after campaign to kill all demo entry points */
export const DEMO_CAMPAIGN_ENABLED =
  !import.meta.env.PROD && String(import.meta.env.VITE_ENABLE_DEMO || '').toLowerCase() === 'true'

const DEMO_KEYS = [DEMO_STORAGE_KEY, DEMO_STORE_KEY, DEMO_PREFERRED_SALON_KEY]

function storageGet(key) {
  try {
    const local = localStorage.getItem(key)
    if (local != null) return local
    // Migrate any leftover sessionStorage value from older builds
    const session = sessionStorage.getItem(key)
    if (session != null) {
      try {
        localStorage.setItem(key, session)
        sessionStorage.removeItem(key)
      } catch {
        /* ignore migrate failures */
      }
      return session
    }
  } catch {
    /* ignore */
  }
  return null
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch (e) {
    console.warn('Demo mode storage failed:', e)
  }
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

function storageRemove(key) {
  try {
    localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

/** Wipe every known demo key from both storages (exit / campaign off). */
export const clearAllDemoStorage = () => {
  DEMO_KEYS.forEach(storageRemove)
}

export const isDemoMode = () => {
  if (!DEMO_CAMPAIGN_ENABLED) return false
  return storageGet(DEMO_STORAGE_KEY) === 'true'
}

export const setDemoMode = (enabled) => {
  try {
    if (enabled && DEMO_CAMPAIGN_ENABLED) {
      storageSet(DEMO_STORAGE_KEY, 'true')
    } else {
      storageRemove(DEMO_STORAGE_KEY)
    }
    window.dispatchEvent(
      new CustomEvent(DEMO_ENABLED_EVENT, {
        detail: { enabled: !!enabled && DEMO_CAMPAIGN_ENABLED },
      }),
    )
  } catch (e) {
    console.warn('Demo mode storage failed:', e)
  }
}

export const clearDemoMode = () => {
  clearAllDemoStorage()
  setDemoMode(false)
}

export const getDemoUserId = () => DEMO_USER_ID
