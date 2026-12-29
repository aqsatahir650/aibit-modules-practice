export {
  DEMO_CAMPAIGN_ENABLED,
  DEMO_MODE_CHANGE_EVENT,
  isDemoMode,
  setDemoMode,
  clearDemoMode,
  enterDemoMode,
  exitDemoMode,
  syncDemoModeFromUrl,
  ensureDemoQueryInUrl,
  clearDemoQueryFromUrl,
} from './demoMode';

export {
  clearDemoStore,
  applyDemoOverlay,
  demoInsertRow,
  demoUpdateRows,
  demoDeleteRows,
  demoUpsertRow,
  getDemoOnlyRows,
  getDemoStoreSnapshot,
} from './demoStore';

export {
  handleDemoWrite,
  applyDemoOverlayToPath,
  shouldInterceptDemoWrite,
  resolveDemoTable,
} from './demoApi';

export {
  DEMO_USER_ID,
  DEMO_AUTH_USER,
  DEMO_PROFILE,
  DEMO_ADMIN_RECORD,
  getDemoSession,
} from './demoAuth';

export {
  bootstrapDemoReadSession,
  teardownDemoReadSession,
  didBootstrapDemoReadSession,
  getDemoLoginCredentials,
  signInDemoAdmin,
} from './demoReadSession';

import { DEMO_CAMPAIGN_ENABLED, isDemoMode } from './demoMode';

/**
 * True while Try Demo is active.
 * Prefer letting `apiRequest` intercept writes (ephemeral JSON) instead of
 * hard-blocking UI actions — so create/edit/delete appear to work until exit.
 */
export function isDemoWriteBlocked(): boolean {
  return DEMO_CAMPAIGN_ENABLED && isDemoMode();
}
