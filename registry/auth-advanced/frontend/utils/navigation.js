import { validateClientRedirect } from './adapters.js';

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

export function appendQuery(path, params = {}) {
  const entries = Object.entries(params).filter(([, value]) => value !== undefined && value !== null && String(value) !== '');
  if (entries.length === 0) return path;
  const search = new URLSearchParams();
  for (const [key, value] of entries) {
    search.set(key, String(value));
  }
  const separator = String(path).includes('?') ? '&' : '?';
  return `${path}${separator}${search.toString()}`;
}

export function resolveSafeAuthRedirect(target, options = {}) {
  const {
    allowedOrigins = [],
    fallback = '/',
    forbidAuthEntry = false,
    forbidProtected = false,
    currentPath = null,
  } = options;

  const safeFallback = validateClientRedirect(fallback, allowedOrigins, '/') || '/';
  let resolved = validateClientRedirect(target, allowedOrigins, safeFallback);
  const resolvedPath = pathOnly(resolved);

  if (currentPath && resolvedPath === pathOnly(currentPath)) {
    resolved = safeFallback;
  }
  if (forbidAuthEntry && isAuthEntryPath(resolved)) {
    resolved = safeFallback;
  }
  if (forbidProtected && isProtectedPath(resolved)) {
    resolved = safeFallback;
  }
  if (resolvedPath === pathOnly(safeFallback) && pathOnly(target) !== pathOnly(safeFallback) && target) {
    // validateClientRedirect already fell back for unsafe targets
  }
  return resolved;
}

export function resolveAuthenticatedDestination(clientConfig, nav = null, explicit = null) {
  const fallback = clientConfig?.routes?.afterLogin || DEFAULT_NAVIGATION.afterLogin;
  const requested = explicit || nav?.getSearchParam?.('next') || fallback;
  return resolveSafeAuthRedirect(requested, {
    allowedOrigins: clientConfig?.allowedRedirectOrigins || [],
    fallback,
    forbidAuthEntry: true,
  });
}

export function resolveUnauthenticatedDestination(target, clientConfig, fallback) {
  return resolveSafeAuthRedirect(target, {
    allowedOrigins: clientConfig?.allowedRedirectOrigins || [],
    fallback: fallback || clientConfig?.routes?.login || DEFAULT_NAVIGATION.afterLogout,
    forbidProtected: true,
  });
}

function firstDefined(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '');
}

export function applyNavigationSettings(baseConfig, serverConfig = null, userOverrides = {}) {
  const routes = { ...(baseConfig.routes || {}) };
  const serverNav = serverConfig?.navigation || {};
  const overrideNav = userOverrides.navigation || {};
  const overrideRoutes = userOverrides.routes || {};

  const afterRegistration = firstDefined(
    overrideNav.afterRegistration,
    overrideRoutes.afterRegistration,
    overrideRoutes.afterRegister,
    serverNav.afterRegistration,
    serverNav.afterRegister,
    routes.afterRegistration,
    routes.afterRegister,
    DEFAULT_NAVIGATION.afterRegistration,
  );
  const afterEmailVerification = firstDefined(
    overrideNav.afterEmailVerification,
    overrideRoutes.afterEmailVerification,
    serverNav.afterEmailVerification,
    routes.afterEmailVerification,
    DEFAULT_NAVIGATION.afterEmailVerification,
  );
  const afterLogin = firstDefined(
    overrideNav.afterLogin,
    overrideRoutes.afterLogin,
    serverNav.afterLogin,
    routes.afterLogin,
    DEFAULT_NAVIGATION.afterLogin,
  );
  const afterLogout = firstDefined(
    overrideNav.afterLogout,
    overrideRoutes.afterLogout,
    serverNav.afterLogout,
    routes.afterLogout,
    DEFAULT_NAVIGATION.afterLogout,
  );
  const afterPasswordReset = firstDefined(
    overrideNav.afterPasswordReset,
    overrideRoutes.afterPasswordReset,
    serverNav.afterPasswordReset,
    routes.afterPasswordReset,
    DEFAULT_NAVIGATION.afterPasswordReset,
  );
  const autoLoginAfterRegistration = Boolean(
    overrideNav.autoLoginAfterRegistration !== undefined
      ? overrideNav.autoLoginAfterRegistration
      : userOverrides.autoLoginAfterRegistration !== undefined
        ? userOverrides.autoLoginAfterRegistration
        : serverNav.autoLoginAfterRegistration !== undefined
          ? serverNav.autoLoginAfterRegistration
          : baseConfig.autoLoginAfterRegistration ?? DEFAULT_NAVIGATION.autoLoginAfterRegistration,
  );

  const allowedOrigins = baseConfig.allowedRedirectOrigins || [];
  routes.afterLogin = resolveSafeAuthRedirect(afterLogin, {
    allowedOrigins,
    fallback: DEFAULT_NAVIGATION.afterLogin,
    forbidAuthEntry: true,
  });
  routes.afterLogout = resolveSafeAuthRedirect(afterLogout, {
    allowedOrigins,
    fallback: DEFAULT_NAVIGATION.afterLogout,
    forbidProtected: true,
  });
  routes.afterRegistration = resolveSafeAuthRedirect(afterRegistration, {
    allowedOrigins,
    fallback: DEFAULT_NAVIGATION.afterRegistration,
    forbidProtected: true,
  });
  routes.afterRegister = routes.afterRegistration;
  routes.afterEmailVerification = resolveSafeAuthRedirect(afterEmailVerification, {
    allowedOrigins,
    fallback: DEFAULT_NAVIGATION.afterEmailVerification,
    forbidProtected: true,
  });
  routes.afterPasswordReset = resolveSafeAuthRedirect(afterPasswordReset, {
    allowedOrigins,
    fallback: DEFAULT_NAVIGATION.afterPasswordReset,
    forbidProtected: true,
  });

  if (pathOnly(routes.afterLogin) === pathOnly(routes.afterLogout)) {
    routes.afterLogin = DEFAULT_NAVIGATION.afterLogin;
    routes.afterLogout = DEFAULT_NAVIGATION.afterLogout;
  }

  return {
    ...baseConfig,
    autoLoginAfterRegistration,
    navigation: {
      autoLoginAfterRegistration,
      afterRegistration: routes.afterRegistration,
      afterEmailVerification: routes.afterEmailVerification,
      afterLogin: routes.afterLogin,
      afterLogout: routes.afterLogout,
      afterPasswordReset: routes.afterPasswordReset,
    },
    routes,
  };
}
