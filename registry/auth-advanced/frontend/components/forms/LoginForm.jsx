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
import { useCaptcha } from '../../hooks/useCaptcha.js';
import { CaptchaWidget } from '../captcha/CaptchaWidget.jsx';
import { appendQuery, resolveAuthenticatedDestination } from '../../utils/navigation.js';

export function LoginForm({ redirectTo = null, showHeader = true }) {
  const { features, serverConfig, clientConfig, services, setAuthenticatedUser, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { login, loading: pwLoading, error: pwError, errorCode } = useLogin();

  const canSignup = useFeature('signup');
  const canForgot = useFeature('forgot-password');
  const canMagicLink = useFeature('magic-link-login');
  const canPasswordless = useFeature('passwordless-login');
  const hasSocial = features['google-login'] || features['github-login'];

  const [identifier, setIdentifier] = useState('');
  const [identifierTab, setIdentifierTab] = useState('auto');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [localError, setLocalError] = useState(null);
  const [magicEmail, setMagicEmail] = useState('');
  const [magicMessage, setMagicMessage] = useState(null);
  const [magicLoading, setMagicLoading] = useState(false);
  const captcha = useCaptcha();

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);
    if (!identifier.trim() || !password) {
      setLocalError('Please enter both your identifier and password.');
      return;
    }
    if (!captcha.ensureReady()) {
      return;
    }
    await login({
      identifier: identifier.trim(),
      identifierType: identifierTab,
      password,
      rememberMe: Boolean(features['remember-me'] && rememberMe),
      ...captcha.payload,
    }, redirectTo).catch((err) => {
      captcha.reset();
      if (err?.code === 'EMAIL_NOT_VERIFIED' && features['email-verification']) {
        const email = identifier.includes('@') ? identifier.trim() : '';
        nav.push(appendQuery(clientConfig.routes.verifyEmail, { email }));
      }
    });
  };

  const handleMagicLink = async () => {
    setLocalError(null);
    setMagicMessage(null);
    if (!magicEmail.trim()) {
      setLocalError('Please enter your email address.');
      return;
    }
    if (!captcha.ensureReady()) {
      return;
    }
    setMagicLoading(true);
    try {
      const res = await services.requestMagicLink({
        email: magicEmail.trim(),
        ...captcha.payload,
      });
      setMagicMessage(res?.message || 'If an account exists, a sign-in link has been sent.');
    } catch (err) {
      captcha.reset();
      setLocalError(err?.message || 'Unable to send a sign-in link.');
    } finally {
      setMagicLoading(false);
    }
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

  const statusError =
    errorCode === 'ACCOUNT_SUSPENDED' ||
    errorCode === 'ACCOUNT_PENDING_APPROVAL' ||
    errorCode === 'ACCOUNT_DEACTIVATED' ||
    errorCode === 'ACCOUNT_LOCKED' ||
    errorCode === 'EMAIL_NOT_VERIFIED'
      ? pwError
      : null;
  const activeError = localError || statusError || pwError || captcha.error;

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

          <CaptchaWidget captcha={captcha} />

          <button type="submit" className={styles.primaryBtn} disabled={pwLoading || (captcha.required && !captcha.token)}>
            {pwLoading ? <LoadingSpinner label={t('loading')} /> : t('signInBtn')}
          </button>
        </form>

        {canPasswordless ? (
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => nav.push(clientConfig.routes.verifyOtp || clientConfig.routes.login)}
          >
            Sign in with a one-time code
          </button>
        ) : null}

        {canMagicLink ? (
          <div className={styles.form}>
            <TextInput
              name="magicEmail"
              type="email"
              label="Email a sign-in link"
              placeholder="ada@example.com"
              autoComplete="email"
              value={magicEmail}
              onChange={(e) => setMagicEmail(e.target.value)}
            />
            {magicMessage ? <p className={styles.subtitle}>{magicMessage}</p> : null}
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={magicLoading || !magicEmail.trim() || (captcha.required && !captcha.token)}
              onClick={handleMagicLink}
            >
              {magicLoading ? <LoadingSpinner label="Sending link..." /> : 'Send sign-in link'}
            </button>
          </div>
        ) : null}

        {(hasSocial || features.passkeys) ? (
          <>
            <div className={styles.dividerRow}>or continue with</div>
            <PasskeyLoginButton
              identifier={identifier}
              onSuccess={(u) => {
                setAuthenticatedUser(u);
                nav.push(resolveAuthenticatedDestination(clientConfig, nav, redirectTo));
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
