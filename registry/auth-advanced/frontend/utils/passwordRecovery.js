const STORAGE_KEY = 'aibit.auth.passwordRecovery';

export function isValidRecoveryEmail(email) {
  const value = String(email || '').trim();
  return value.length <= 255 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function maskRecoveryEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  const at = normalized.indexOf('@');
  if (at < 1) return '***';
  return `${normalized.slice(0, 1)}***@${normalized.slice(at + 1)}`;
}

function storage() {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function loadRecoveryState() {
  const store = storage();
  if (!store) return null;
  try {
    const parsed = JSON.parse(store.getItem(STORAGE_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveRecoveryState(patch) {
  const store = storage();
  const next = { ...(loadRecoveryState() || {}), ...patch };
  if (store) {
    store.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function clearRecoveryState() {
  const store = storage();
  if (store) store.removeItem(STORAGE_KEY);
}

export function remainingResendCooldownSeconds(resendAvailableAt, now) {
  if (now == null) return 0;
  const availableAt = Number(resendAvailableAt || 0);
  if (!availableAt) return 0;
  return Math.max(0, Math.ceil((availableAt - Number(now)) / 1000));
}

export function hasPendingRecovery(state = loadRecoveryState()) {
  return Boolean(state?.challengeId && state?.destination);
}

export function hasResetAuthorization(state = loadRecoveryState(), now = null) {
  if (!state?.resetAuthorization) return false;
  if (
    now != null &&
    state.authorizationExpiresAt &&
    Number(state.authorizationExpiresAt) <= Number(now)
  ) {
    return false;
  }
  return true;
}
