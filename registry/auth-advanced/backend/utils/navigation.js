import { validateRedirectTarget } from './redirects.js';

export const DEFAULT_NAVIGATION = {
  autoLoginAfterRegistration: false,
  afterRegistration: '/login',
  afterEmailVerification: '/login',
  afterLogin: '/profile',
  afterLogout: '/login',
  afterPasswordReset: '/login',
};

const PROTECTED_PATHS = [
  '/profile',
  '/account/security',
  '/account/sessions',
  '/account/settings',
];

const AUTH_ENTRY_PATHS = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/verify-otp',
  '/mfa',
];

export function pathOnly(target) {
  if (!target || typeof target !== 'string') return '';
  const trimmed = target.trim();
  if (trimmed.startsWith('/')) {
    return trimmed.split(/[?#]/)[0] || '/';
  }
  try {
    return new URL(trimmed).pathname || '/';
  } catch {
    return trimmed;
  }
}

function isProtectedPath(target) {
  const path = pathOnly(target);
  return PROTECTED_PATHS.includes(path) || path.startsWith('/admin');
}

function isAuthEntryPath(target) {
  return AUTH_ENTRY_PATHS.includes(pathOnly(target));
}

function pickRedirect(value, fallback, config) {
  return validateRedirectTarget(value || fallback, config, fallback);
}

export function resolveNavigationConfig(config = {}) {
  const incoming = config.navigation && typeof config.navigation === 'object' ? config.navigation : {};
  const afterRegistrationSource =
    incoming.afterRegistration || incoming.afterRegister || DEFAULT_NAVIGATION.afterRegistration;

  const navigation = {
    autoLoginAfterRegistration: Boolean(
      incoming.autoLoginAfterRegistration ?? DEFAULT_NAVIGATION.autoLoginAfterRegistration,
    ),
    afterRegistration: pickRedirect(afterRegistrationSource, DEFAULT_NAVIGATION.afterRegistration, config),
    afterEmailVerification: pickRedirect(
      incoming.afterEmailVerification,
      DEFAULT_NAVIGATION.afterEmailVerification,
      config,
    ),
    afterLogin: pickRedirect(incoming.afterLogin, DEFAULT_NAVIGATION.afterLogin, config),
    afterLogout: pickRedirect(incoming.afterLogout, DEFAULT_NAVIGATION.afterLogout, config),
    afterPasswordReset: pickRedirect(
      incoming.afterPasswordReset,
      DEFAULT_NAVIGATION.afterPasswordReset,
      config,
    ),
  };

  if (isAuthEntryPath(navigation.afterLogin) || pathOnly(navigation.afterLogin) === pathOnly(navigation.afterLogout)) {
    navigation.afterLogin = DEFAULT_NAVIGATION.afterLogin;
  }
  if (isProtectedPath(navigation.afterLogout) || pathOnly(navigation.afterLogout) === pathOnly(navigation.afterLogin)) {
    navigation.afterLogout = DEFAULT_NAVIGATION.afterLogout;
  }
  if (isProtectedPath(navigation.afterRegistration) || pathOnly(navigation.afterRegistration) === '/register') {
    navigation.afterRegistration = DEFAULT_NAVIGATION.afterRegistration;
  }
  if (
    isProtectedPath(navigation.afterEmailVerification) ||
    pathOnly(navigation.afterEmailVerification) === '/verify-email'
  ) {
    navigation.afterEmailVerification = DEFAULT_NAVIGATION.afterEmailVerification;
  }
  if (
    isProtectedPath(navigation.afterPasswordReset) ||
    pathOnly(navigation.afterPasswordReset) === '/reset-password' ||
    pathOnly(navigation.afterPasswordReset) === '/forgot-password'
  ) {
    navigation.afterPasswordReset = DEFAULT_NAVIGATION.afterPasswordReset;
  }

  return navigation;
}
