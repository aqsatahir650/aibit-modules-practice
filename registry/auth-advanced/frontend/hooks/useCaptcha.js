import { useCallback, useMemo, useState } from 'react';
import { useAuthContext } from '../context/AuthContext.jsx';

export const TEST_CAPTCHA_TOKEN = 'valid-test-captcha-token';

export function resolveCaptchaState(features = {}, serverConfig = null) {
  const featureEnabled = Boolean(features?.captcha);
  const captcha = serverConfig?.captcha || {};
  const enabled = featureEnabled && captcha.enabled !== false;
  const provider = enabled ? String(captcha.provider || 'none') : 'none';
  const siteKey = String(captcha.siteKey || '');
  const configured = enabled ? Boolean(captcha.configured) : true;

  return {
    enabled,
    required: enabled,
    provider,
    siteKey,
    configured,
    ready: Boolean(serverConfig),
  };
}

export function useCaptcha() {
  const { features, serverConfig } = useAuthContext();
  const state = useMemo(
    () => resolveCaptchaState(features, serverConfig),
    [features, serverConfig],
  );
  const [token, setToken] = useState('');
  const [error, setError] = useState(null);
  const [expired, setExpired] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  const reset = useCallback(() => {
    setToken('');
    setExpired(false);
    setResetKey((value) => value + 1);
  }, []);

  const acceptToken = useCallback((nextToken) => {
    setToken(String(nextToken || ''));
    setError(null);
    setExpired(false);
  }, []);

  const markExpired = useCallback(() => {
    setToken('');
    setExpired(true);
    setError('CAPTCHA expired. Please complete it again.');
  }, []);

  const markFailed = useCallback((message) => {
    setToken('');
    setError(message || 'CAPTCHA verification failed. Please try again.');
  }, []);

  const ensureReady = useCallback(() => {
    if (!state.required) {
      return true;
    }
    if (!state.ready) {
      setError('CAPTCHA configuration is still loading.');
      return false;
    }
    if (!state.configured || state.provider === 'none') {
      setError('CAPTCHA is enabled but not configured.');
      return false;
    }
    if (!token) {
      setError(expired ? 'CAPTCHA expired. Please complete it again.' : 'Please complete the CAPTCHA.');
      return false;
    }
    return true;
  }, [state, token, expired]);

  return {
    ...state,
    token,
    error,
    expired,
    resetKey,
    setError,
    reset,
    acceptToken,
    markExpired,
    markFailed,
    ensureReady,
    payload: state.required && token ? { captchaToken: token } : {},
  };
}
