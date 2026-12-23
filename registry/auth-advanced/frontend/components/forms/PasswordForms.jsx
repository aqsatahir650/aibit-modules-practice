import React, { useEffect, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { usePasswordReset } from '../../hooks/index.js';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { AuthCard, AuthHeader, AuthFooter } from '../ui/LayoutPrimitives.jsx';
import { FormError, FormSuccess, LoadingSpinner } from '../ui/Feedback.jsx';
import { TextInput, PasswordInput, OTPInput } from '../fields/Inputs.jsx';
import { useCaptcha } from '../../hooks/useCaptcha.js';
import { CaptchaWidget } from '../captcha/CaptchaWidget.jsx';
import { resolveUnauthenticatedDestination } from '../../utils/navigation.js';

export function ForgotPasswordForm() {
  const { clientConfig, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { requestReset, loading, error } = usePasswordReset();

  const [identifier, setIdentifier] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState(null);
  const captcha = useCaptcha();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!captcha.ensureReady()) {
      return;
    }
    const res = await requestReset({
      identifier: identifier.trim(),
      channel: 'email',
      method: 'otp',
      ...captcha.payload,
    }).catch(() => {
      captcha.reset();
      return null;
    });
    if (res) {
      setSubmittedMsg(res.message || 'If an account matches that email address, a verification code has been sent.');
      if (res.challengeId) {
        nav.push(`${clientConfig.routes.resetPassword}?challengeId=${encodeURIComponent(res.challengeId)}&dest=${encodeURIComponent(identifier.trim())}`);
      }
    }
  };

  return (
    <AuthCard>
      <AuthHeader title={t('forgotPasswordTitle')} subtitle={t('forgotPasswordSubtitle')} />
      <div className={styles.form}>
        <FormError message={error || captcha.error} />
        <FormSuccess message={submittedMsg} />

        <form className={styles.form} onSubmit={handleSubmit}>
          <TextInput
            name="identifier"
            type="email"
            label="Email address"
            placeholder="ada@example.com"
            autoComplete="email"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
          <CaptchaWidget captcha={captcha} />
          <button type="submit" className={styles.primaryBtn} disabled={loading || (captcha.required && !captcha.token)}>
            {loading ? <LoadingSpinner label="Sending code..." /> : 'Send Email OTP'}
          </button>
        </form>
      </div>
      <AuthFooter>
        <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.login)}>
          Back to sign in
        </button>
        <span>·</span>
        <button
          type="button"
          className={styles.linkBtn}
          onClick={() =>
            nav.push(
              identifier.trim()
                ? `${clientConfig.routes.resetPassword}?dest=${encodeURIComponent(identifier.trim())}`
                : clientConfig.routes.resetPassword,
            )
          }
        >
          Enter OTP code
        </button>
      </AuthFooter>
    </AuthCard>
  );
}

export function ResetPasswordForm() {
  const { clientConfig, serverConfig, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { confirmReset, loading, error, setError } = usePasswordReset();

  const challengeId = nav.getSearchParam('challengeId') || '';
  const [destination, setDestination] = useState(nav.getSearchParam('dest') || '');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [step, setStep] = useState('otp');
  const [done, setDone] = useState(false);

  const otpLength = serverConfig?.otp?.length || 6;
  const signInDestination = resolveUnauthenticatedDestination(
    clientConfig.routes.afterPasswordReset || clientConfig.routes.login,
    clientConfig,
    clientConfig.routes.login,
  );

  const handleVerifyOtp = (e) => {
    e.preventDefault();
    setError(null);
    if (!destination.trim() && !challengeId) {
      setError('Please enter your email address.');
      return;
    }
    if (otp.trim().length < 4) {
      setError('Please enter the verification code sent to your email.');
      return;
    }
    setStep('password');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    const res = await confirmReset({
      ...(challengeId ? { challengeId } : {}),
      ...(destination.trim() ? { destination: destination.trim() } : {}),
      otp: otp.trim(),
      newPassword,
      confirmPassword,
    }).catch(() => {
      setStep('otp');
      return null;
    });
    if (res?.reset) {
      setDone(true);
    }
  };

  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => nav.push(signInDestination), 1600);
    return () => window.clearTimeout(timer);
  }, [done, nav, signInDestination]);

  return (
    <AuthCard>
      <AuthHeader title={t('resetPasswordTitle')} subtitle="Enter your email OTP code, verify it, then choose a strong new password." />
      {done ? (
        <div className={styles.form}>
          <FormSuccess message="Your password has been updated and active sessions have been signed out." />
          <button type="button" className={styles.primaryBtn} onClick={() => nav.push(signInDestination)}>
            Continue to sign in
          </button>
        </div>
      ) : step === 'otp' ? (
        <form className={styles.form} onSubmit={handleVerifyOtp}>
          <FormError message={error} />
          <TextInput
            name="destination"
            type="email"
            label="Email address"
            placeholder="ada@example.com"
            autoComplete="email"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            required={!challengeId}
          />
          <OTPInput
            length={otpLength}
            value={otp}
            onChange={setOtp}
            label="Email verification code (OTP)"
          />
          <button type="submit" className={styles.primaryBtn} disabled={otp.trim().length < 4}>
            Verify code
          </button>
        </form>
      ) : (
        <form className={styles.form} onSubmit={handleSubmit}>
          <FormError message={error} />
          <PasswordInput
            name="newPassword"
            label="New password"
            autoComplete="new-password"
            showStrength={true}
            passwordValue={newPassword}
            policy={serverConfig?.passwordPolicy || {}}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <PasswordInput
            name="confirmPassword"
            label="Confirm new password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
          />
          <p className={styles.subtitle}>
            Minimum {serverConfig?.passwordPolicy?.minLength || 10} characters.
          </p>
          <button type="submit" className={styles.primaryBtn} disabled={loading}>
            {loading ? <LoadingSpinner label="Updating password..." /> : 'Reset password'}
          </button>
          <button type="button" className={styles.linkBtn} onClick={() => setStep('otp')}>
            Re-enter verification code
          </button>
        </form>
      )}
      <AuthFooter>
        <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.forgotPassword)}>
          Resend Email OTP
        </button>
      </AuthFooter>
    </AuthCard>
  );
}

export function ChangePasswordForm() {
  const { services, serverConfig, refreshUser } = useAuthContext();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await services.changePassword({ currentPassword, newPassword, confirmPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Password changed. For security, please sign in again on active devices.');
      await refreshUser().catch(() => {});
    } catch (err) {
      setError(err?.message || 'Unable to change password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      <FormError message={error} />
      <FormSuccess message={success} />
      <TextInput
        name="currentPassword"
        type="password"
        label="Current password"
        autoComplete="current-password"
        value={currentPassword}
        onChange={(e) => setCurrentPassword(e.target.value)}
        required
      />
      <TextInput
        name="newPassword"
        type="password"
        label="New password"
        autoComplete="new-password"
        value={newPassword}
        onChange={(e) => setNewPassword(e.target.value)}
        required
      />
      <TextInput
        name="confirmPassword"
        type="password"
        label="Confirm new password"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={(e) => setConfirmPassword(e.target.value)}
        required
      />
      <p className={styles.subtitle}>
        Minimum {serverConfig?.passwordPolicy?.minLength || 10} characters.
      </p>
      <button type="submit" className={styles.primaryBtn} disabled={loading}>
        {loading ? <LoadingSpinner label="Updating..." /> : 'Update password'}
      </button>
    </form>
  );
}
