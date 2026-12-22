import { useCallback, useState } from 'react';
import { useAuthContext } from '../context/AuthContext.jsx';
import { useThemeContext } from '../context/ThemeContext.jsx';
import { useRouterAdapter } from '../context/RouterAdapterContext.jsx';
import { validateClientRedirect } from '../utils/adapters.js';

export function useAuth() {
  return useAuthContext();
}

export function useCurrentUser() {
  const { user, isLoading, isAuthenticated, refreshUser } = useAuthContext();
  return { user, isLoading, isAuthenticated, refreshUser };
}

export function useRoles() {
  const { user } = useAuthContext();
  const roles = user?.roles || [];
  const hasRole = useCallback((role) => roles.includes(role), [roles]);
  const hasAnyRole = useCallback((list = []) => list.some((r) => roles.includes(r)), [roles]);
  return { roles, hasRole, hasAnyRole };
}

export function usePermissions() {
  const { user } = useAuthContext();
  const roles = user?.roles || [];
  const permissions = user?.permissions || [];
  const hasPermission = useCallback(
    (perm) => roles.includes('super_admin') || permissions.includes(perm),
    [roles, permissions],
  );
  const hasAllPermissions = useCallback(
    (list = []) => roles.includes('super_admin') || list.every((p) => permissions.includes(p)),
    [roles, permissions],
  );
  return { permissions, hasPermission, hasAllPermissions };
}

export { useCaptcha, resolveCaptchaState, TEST_CAPTCHA_TOKEN } from './useCaptcha.js';

export function useFeature(featureId) {
  const { features } = useAuthContext();
  return Boolean(features?.[featureId]);
}

export function useAuthConfig() {
  const { serverConfig, clientConfig, configError, t } = useAuthContext();
  return { serverConfig, clientConfig, configError, t };
}

export function useAuthTheme() {
  return useThemeContext();
}

export function useLogin() {
  const { services, setAuthenticatedUser, clientConfig } = useAuthContext();
  const nav = useRouterAdapter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const login = useCallback(
    async (payload, redirectTo = null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await services.login(payload);
        if (res.mfaRequired) {
          nav.push(clientConfig.routes.mfa);
          return res;
        }
        setAuthenticatedUser(res.user);
        const nextPath = validateClientRedirect(
          redirectTo || nav.getSearchParam('next') || clientConfig.routes.afterLogin,
          clientConfig.allowedRedirectOrigins,
          clientConfig.routes.afterLogin,
        );
        nav.push(nextPath);
        return res;
      } catch (err) {
        setError(err?.message || 'Sign in failed.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services, setAuthenticatedUser, clientConfig, nav],
  );

  return { login, loading, error, setError };
}

export function useRegister() {
  const { services, setAuthenticatedUser, clientConfig } = useAuthContext();
  const nav = useRouterAdapter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const register = useCallback(
    async (payload) => {
      setLoading(true);
      setError(null);
      try {
        const res = await services.register(payload);
        if (res.requiresEmailVerification) {
          nav.push(clientConfig.routes.verifyEmail);
          return res;
        }
        if (!res.requiresApproval && res.user) {
          setAuthenticatedUser(res.user);
          nav.push(clientConfig.routes.afterRegister);
        }
        return res;
      } catch (err) {
        setError(err?.message || 'Registration failed.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services, setAuthenticatedUser, clientConfig, nav],
  );

  return { register, loading, error, setError };
}

export function useLogout() {
  const { logout, clientConfig } = useAuthContext();
  const nav = useRouterAdapter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const signOut = useCallback(async (redirectTo = null) => {
    setLoading(true);
    setError(null);
    try {
      await logout();
      const nextPath = redirectTo || clientConfig.routes.afterLogout || clientConfig.routes.login;
      if (typeof nav.replace === 'function') {
        nav.replace(nextPath);
      } else {
        nav.push(nextPath);
      }
    } catch (err) {
      setError(err?.message || 'Unable to log out.');
      throw err;
    } finally {
      setLoading(false);
    }
  }, [logout, nav, clientConfig.routes.afterLogout, clientConfig.routes.login]);

  return { logout: signOut, loading, error, setError };
}

export function useOTP() {
  const { services, setAuthenticatedUser, clientConfig } = useAuthContext();
  const nav = useRouterAdapter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const requestPasswordlessOtp = useCallback(
    async (payload) => {
      setLoading(true);
      setError(null);
      try {
        return await services.requestPasswordlessOtp(payload);
      } catch (err) {
        setError(err?.message || 'Unable to send OTP.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services],
  );

  const verifyPasswordlessOtp = useCallback(
    async (payload) => {
      setLoading(true);
      setError(null);
      try {
        const res = await services.verifyPasswordlessOtp(payload);
        if (res.mfaRequired) {
          nav.push(clientConfig.routes.mfa);
          return res;
        }
        setAuthenticatedUser(res.user);
        nav.push(clientConfig.routes.afterLogin);
        return res;
      } catch (err) {
        setError(err?.message || 'Invalid verification code.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services, setAuthenticatedUser, clientConfig, nav],
  );

  return { requestPasswordlessOtp, verifyPasswordlessOtp, loading, error, setError };
}

export function useSession() {
  const { services, sessionId, refreshUser } = useAuthContext();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.listSessions();
      setSessions(res.sessions || []);
      return res.sessions || [];
    } catch (err) {
      setError(err?.message || 'Failed to load sessions.');
      return [];
    } finally {
      setLoading(false);
    }
  }, [services]);

  const revokeSession = useCallback(
    async (id) => {
      await services.revokeSession(id);
      if (id === sessionId) {
        await refreshUser();
      } else {
        await fetchSessions();
      }
    },
    [services, sessionId, refreshUser, fetchSessions],
  );

  const revokeOtherSessions = useCallback(async () => {
    await services.revokeOtherSessions();
    await fetchSessions();
  }, [services, fetchSessions]);

  const revokeAllSessions = useCallback(async () => {
    await services.revokeAllSessions();
    await refreshUser();
  }, [services, refreshUser]);

  return {
    sessions,
    currentSessionId: sessionId,
    loading,
    error,
    fetchSessions,
    revokeSession,
    revokeOtherSessions,
    revokeAllSessions,
  };
}

export function usePasswordReset() {
  const { services } = useAuthContext();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const requestReset = useCallback(
    async (payload) => {
      setLoading(true);
      setError(null);
      try {
        return await services.forgotPassword(payload);
      } catch (err) {
        setError(err?.message || 'Failed to request password reset.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services],
  );

  const confirmReset = useCallback(
    async (payload) => {
      setLoading(true);
      setError(null);
      try {
        return await services.resetPassword(payload);
      } catch (err) {
        setError(err?.message || 'Password reset failed.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services],
  );

  return { requestReset, confirmReset, loading, error, setError };
}

export function useVerification() {
  const { services, refreshUser } = useAuthContext();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const verifyEmail = useCallback(
    async (payload) => {
      setLoading(true);
      setError(null);
      try {
        const res = await services.verifyEmail(payload);
        await refreshUser().catch(() => {});
        return res;
      } catch (err) {
        setError(err?.message || 'Email verification failed.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services, refreshUser],
  );

  const resendEmail = useCallback(
    async (payload) => {
      setLoading(true);
      setError(null);
      try {
        return await services.resendEmailVerification(payload);
      } catch (err) {
        setError(err?.message || 'Failed to resend verification email.');
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [services],
  );

  return { verifyEmail, resendEmail, loading, error, setError };
}
