import React, { useEffect, useRef, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { resolveAuthenticatedDestination } from '../../utils/navigation.js';

const PROVIDERS = [
  { id: 'google', flag: 'google-login', label: 'Google' },
  { id: 'github', flag: 'github-login', label: 'GitHub' },
];

function resolveProviderStatus(serverConfig, providerId) {
  const raw = serverConfig?.providers?.oauth?.[providerId];
  // Backward compatible with older boolean shape
  if (typeof raw === 'boolean') {
    return {
      enabled: true,
      configured: raw,
      available: raw,
      message: raw
        ? null
        : `${providerId === 'google' ? 'Google' : 'GitHub'} OAuth credentials are not configured on the server.`,
    };
  }
  return {
    enabled: Boolean(raw?.enabled),
    configured: Boolean(raw?.configured),
    available: Boolean(raw?.available),
    message: raw?.message || null,
  };
}

export function SocialLoginButtons({ mode = 'login', onLinked = null, onError = null }) {
  const { features, serverConfig, services, refreshUser, clientConfig } = useAuthContext();
  const nav = useRouterAdapter();
  const [busyProvider, setBusyProvider] = useState(null);
  const popupRef = useRef(null);
  const pollRef = useRef(null);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    const onMessage = async (event) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      stopPolling();
      popupRef.current = null;
      setBusyProvider(null);

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        await refreshUser();
        if (event.data.linked && onLinked) {
          onLinked();
        } else if (mode === 'login') {
          nav.push(resolveAuthenticatedDestination(clientConfig, nav));
        }
      } else if (event.data?.type === 'OAUTH_MFA_REQUIRED') {
        nav.push(clientConfig.routes.mfa);
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        onError?.(event.data.error || 'Social authentication failed.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      stopPolling();
    };
  }, [refreshUser, nav, clientConfig, mode, onLinked, onError]);

  // Show buttons when the feature is selected (enabled), independent of credential configuration.
  const selectedProviders = PROVIDERS.filter((p) => features?.[p.flag]);
  if (selectedProviders.length === 0) return null;

  const handleLaunch = async (providerId, available) => {
    if (!available) return;
    setBusyProvider(providerId);
    onError?.(null);
    try {
      const { url } =
        mode === 'link' ? await services.getOAuthLinkUrl(providerId) : await services.getOAuthUrl(providerId);

      const popup = window.open(url, 'ua_oauth_popup', 'width=560,height=680');
      if (!popup) {
        setBusyProvider(null);
        onError?.('Popup was blocked by your browser. Please allow popups and try again.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setBusyProvider(null);
        const user = await refreshUser().catch(() => null);
        if (user && mode === 'login') {
          nav.push(resolveAuthenticatedDestination(clientConfig, nav));
        }
      }, 500);
    } catch (err) {
      setBusyProvider(null);
      onError?.(err?.message || `Unable to start ${providerId} sign-in.`);
    }
  };

  const configMessages = selectedProviders
    .map((p) => {
      const status = resolveProviderStatus(serverConfig, p.id);
      return status.enabled && !status.configured ? status.message : null;
    })
    .filter(Boolean);

  return (
    <div className={styles.socialBlock}>
      <div className={styles.socialGrid}>
        {selectedProviders.map((p) => {
          const status = resolveProviderStatus(serverConfig, p.id);
          const label =
            mode === 'link'
              ? `Link ${p.label}`
              : `Continue with ${p.label}`;
          const disabled = busyProvider !== null || !status.available;
          return (
            <button
              key={p.id}
              type="button"
              className={styles.secondaryBtn}
              disabled={disabled}
              aria-disabled={disabled}
              onClick={() => handleLaunch(p.id, status.available)}
              title={
                !status.configured
                  ? status.message || `${p.label} OAuth is not configured`
                  : label
              }
            >
              {busyProvider === p.id ? 'Connecting...' : label}
            </button>
          );
        })}
      </div>
      {configMessages.length > 0 ? (
        <p className={styles.socialConfigHint} role="status">
          {configMessages.join(' ')}
        </p>
      ) : null}
    </div>
  );
}
