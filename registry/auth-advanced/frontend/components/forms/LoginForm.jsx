import React, { useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useFeature, useLogin } from '../../hooks/index.js';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { AuthCard, AuthHeader, AuthFooter } from '../ui/LayoutPrimitives.jsx';
import { FormError, LoadingSpinner } from '../ui/Feedback.jsx';
import { TextInput, PasswordInput, RememberMeField } from '../fields/Inputs.jsx';
import { SocialLoginButtons } from '../social/SocialLoginButtons.jsx';
import { PasskeyLoginButton } from '../passkeys/PasskeyManagement.jsx';

export function LoginForm({ redirectTo = null, showHeader = true }) {
  const { features, serverConfig, clientConfig, setAuthenticatedUser, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { login, loading: pwLoading, error: pwError } = useLogin();

  const canSignup = useFeature('signup');
  const canForgot = useFeature('forgot-password');
  const hasSocial = features['google-login'] || features['github-login'];

  const [identifier, setIdentifier] = useState('');
  const [identifierTab, setIdentifierTab] = useState('auto');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [localError, setLocalError] = useState(null);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);
    if (!identifier.trim() || !password) {
      setLocalError('Please enter both your identifier and password.');
      return;
    }
    await login({ identifier: identifier.trim(), identifierType: identifierTab, password, rememberMe }, redirectTo).catch(() => {});
  };

  const enabledIdentifiers = [
    features['email-login'] && 'email',
    features['username-login'] && 'username',
    features['phone-login'] && 'phone',
  ].filter(Boolean);

  const labelMap = {
    email: 'email',
    username: 'username',
    phone: 'phone',
  };

  const combinedLabel = enabledIdentifiers.length > 1
    ? enabledIdentifiers
        .map((id, idx) => (idx === 0 ? labelMap[id].charAt(0).toUpperCase() + labelMap[id].slice(1) : labelMap[id]))
        .join(' or ')
    : enabledIdentifiers[0] === 'username'
      ? 'Username'
      : enabledIdentifiers[0] === 'phone'
        ? 'Phone number'
        : 'Email address';

  const placeholderText = enabledIdentifiers.includes('email')
    ? 'ada@example.com'
    : enabledIdentifiers.includes('phone')
      ? '+14155552671'
      : 'adalovelace';

  const activeError = localError || pwError;

  return (
    <AuthCard>
      {showHeader ? <AuthHeader title={t('loginTitle')} subtitle={t('loginSubtitle')} /> : null}

      {serverConfig?.identifiers?.uiMode === 'tabs' && enabledIdentifiers.length > 1 ? (
        <div className={styles.tabs}>
          {enabledIdentifiers.map((idType) => (
            <button
              key={idType}
              type="button"
              className={`${styles.tabBtn} ${identifierTab === idType ? styles.tabBtnActive : ''}`}
              onClick={() => setIdentifierTab(idType)}
            >
              {idType.charAt(0).toUpperCase() + idType.slice(1)}
            </button>
          ))}
        </div>
      ) : null}

      <div className={styles.form}>
        <FormError message={activeError} />

        <form className={styles.form} onSubmit={handlePasswordSubmit} noValidate>
          <TextInput
            name="identifier"
            label={combinedLabel}
            placeholder={placeholderText}
            autoComplete="username"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
          <PasswordInput
            name="password"
            label="Password"
            placeholder="Enter your password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <RememberMeField
              label={t('rememberMe')}
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            {canForgot ? (
              <button
                type="button"
                className={styles.linkBtn}
                onClick={() => nav.push(clientConfig.routes.forgotPassword)}
              >
                {t('forgotPasswordLink')}
              </button>
            ) : null}
          </div>

          <button type="submit" className={styles.primaryBtn} disabled={pwLoading}>
            {pwLoading ? <LoadingSpinner label={t('loading')} /> : t('signInBtn')}
          </button>
        </form>

        {(hasSocial || features.passkeys) ? (
          <>
            <div className={styles.dividerRow}>or continue with</div>
            <PasskeyLoginButton
              identifier={identifier}
              onSuccess={(u) => {
                setAuthenticatedUser(u);
                nav.push(clientConfig.routes.afterLogin);
              }}
              onMfaRequired={() => nav.push(clientConfig.routes.mfa)}
              onError={(msg) => setLocalError(msg)}
            />
            <SocialLoginButtons mode="login" onError={(msg) => setLocalError(msg)} />
          </>
        ) : null}
      </div>

      {canSignup ? (
        <AuthFooter>
          <span>{t('noAccountPrompt')}</span>
          <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.register)}>
            {t('signUpLink')}
          </button>
        </AuthFooter>
      ) : null}
    </AuthCard>
  );
}
