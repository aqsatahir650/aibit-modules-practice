import React, { useEffect, useMemo, useState } from 'react';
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
import {
  clearRecoveryState,
  hasPendingRecovery,
  hasResetAuthorization,
  isValidRecoveryEmail,
  loadRecoveryState,
  maskRecoveryEmail,
  saveRecoveryState,
} from '../../utils/passwordRecovery.js';

function passwordPolicyLines(policy = {}) {
  const lines = [`Minimum ${policy.minLength || 10} characters`];
  if (policy.requireUppercase) lines.push('At least one uppercase letter');
  if (policy.requireLowercase) lines.push('At least one lowercase letter');
  if (policy.requireNumber) lines.push('At least one number');
  if (policy.requireSpecial) lines.push('At least one special character');
  return lines;
}

export function ForgotPasswordForm() {
  const { clientConfig, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { requestReset, loading, error, setError } = usePasswordReset();

  const [identifier, setIdentifier] = useState('');
  const [localError, setLocalError] = useState(null);
  const [canResume, setCanResume] = useState(false);
  const captcha = useCaptcha();

  useEffect(() => {
    setCanResume(hasPendingRecovery() || hasResetAuthorization());
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError(null);
    const email = identifier.trim();
    if (!isValidRecoveryEmail(email)) {
      setLocalError('Enter a valid email address.');
      return;
    }
    if (!captcha.ensureReady()) {
      return;
    }
    const res = await requestReset({
      identifier: email,
      channel: 'email',
      method: 'otp',
      ...captcha.payload,
    }).catch(() => {
      captcha.reset();
      return null;
    });
    if (res?.accepted && res.challengeId) {
      saveRecoveryState({
        destination: email.toLowerCase(),
        destinationMasked: res.destinationMasked || maskRecoveryEmail(email),
        challengeId: res.challengeId,
        resetAuthorization: null,
        authorizationExpiresAt: null,
        resendAvailableAt: Date.now() + Number(res.resendCooldownSeconds || 60) * 1000,
      });
      nav.push(clientConfig.routes.resetPassword);
    }
  };

  return (
    <AuthCard>
      <AuthHeader title={t('forgotPasswordTitle')} subtitle={t('forgotPasswordSubtitle')} />
      <div className={styles.form}>
        <FormError message={localError || error || captcha.error} />

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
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
          Back to Sign In
        </button>
        {canResume ? (
          <>
            <span>·</span>
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => nav.push(clientConfig.routes.resetPassword)}
            >
              Continue password recovery
            </button>
          </>
        ) : null}
      </AuthFooter>
    </AuthCard>
  );
}

export function ResetPasswordForm() {
  const { clientConfig, serverConfig, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { resendReset, verifyResetOtp, confirmReset, loading, error, setError } = usePasswordReset();

  const initial = loadRecoveryState();
  const [recovery, setRecovery] = useState(initial);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [done, setDone] = useState(false);
  const [cooldown, setCooldown] = useState(() => {
    const remaining = Math.ceil(((initial?.resendAvailableAt || 0) - Date.now()) / 1000);
    return remaining > 0 ? remaining : 0;
  });
  const captcha = useCaptcha();

  const otpLength = serverConfig?.otp?.length || 6;
  const policy = serverConfig?.passwordPolicy || {};
  const policyLines = useMemo(() => passwordPolicyLines(policy), [policy]);
  const signInDestination = resolveUnauthenticatedDestination(
    clientConfig.routes.afterPasswordReset || clientConfig.routes.login,
    clientConfig,
    clientConfig.routes.login,
  );
  const verified = hasResetAuthorization(recovery);
  const pending = hasPendingRecovery(recovery);

  useEffect(() => {
    if (!pending && !verified && !done) {
      nav.push(clientConfig.routes.forgotPassword);
    }
  }, [pending, verified, done, nav, clientConfig.routes.forgotPassword]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => setCooldown((value) => Math.max(value - 1, 0)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError(null);
    if (!recovery?.challengeId || !recovery?.destination) {
      setError('Start password recovery again to request a new code.');
      nav.push(clientConfig.routes.forgotPassword);
      return;
    }
    if (otp.trim().length !== otpLength) {
      setError(`Enter the ${otpLength}-digit verification code sent to your email.`);
      return;
    }
    const res = await verifyResetOtp({
      challengeId: recovery.challengeId,
      destination: recovery.destination,
      otp: otp.trim(),
    }).catch(() => null);
    if (res?.verified && res.resetAuthorization) {
      const next = saveRecoveryState({
        resetAuthorization: res.resetAuthorization,
        authorizationExpiresAt: Date.now() + Number(res.expiresInSeconds || 600) * 1000,
      });
      setRecovery(next);
      setOtp('');
    }
  };

  const handleResend = async () => {
    if (!recovery?.destination) {
      nav.push(clientConfig.routes.forgotPassword);
      return;
    }
    if (cooldown > 0) return;
    if (!captcha.ensureReady()) {
      return;
    }
    const res = await resendReset({
      identifier: recovery.destination,
      channel: 'email',
      method: 'otp',
      ...captcha.payload,
    }).catch(() => {
      captcha.reset();
      return null;
    });
    if (res?.accepted && res.challengeId) {
      const next = saveRecoveryState({
        challengeId: res.challengeId,
        destinationMasked: res.destinationMasked || recovery.destinationMasked,
        resetAuthorization: null,
        authorizationExpiresAt: null,
        resendAvailableAt: Date.now() + Number(res.resendCooldownSeconds || 60) * 1000,
      });
      setRecovery(next);
      setOtp('');
      setCooldown(Number(res.resendCooldownSeconds || 60));
    }
  };

  const handleChangeEmail = () => {
    clearRecoveryState();
    nav.push(clientConfig.routes.forgotPassword);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    if (!hasResetAuthorization(recovery)) {
      setError('Password reset authorization has expired. Request a new verification code.');
      const next = saveRecoveryState({ resetAuthorization: null, authorizationExpiresAt: null });
      setRecovery(next);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    try {
      const res = await confirmReset({
        resetAuthorization: recovery.resetAuthorization,
        newPassword,
        confirmPassword,
      });
      if (res?.reset) {
        clearRecoveryState();
        setDone(true);
      }
    } catch (err) {
      if (err?.code === 'TOKEN_EXPIRED' || err?.code === 'TOKEN_INVALID') {
        const next = saveRecoveryState({ resetAuthorization: null, authorizationExpiresAt: null });
        setRecovery(next);
        setError('Password reset authorization has expired. Request a new verification code.');
      }
    }
  };

  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => nav.push(signInDestination), 1600);
    return () => window.clearTimeout(timer);
  }, [done, nav, signInDestination]);

  if (done) {
    return (
      <AuthCard>
        <AuthHeader title={t('resetPasswordTitle')} subtitle="Your password has been updated." />
        <div className={styles.form}>
          <FormSuccess message="Your password has been updated and active sessions have been signed out." />
          <button type="button" className={styles.primaryBtn} onClick={() => nav.push(signInDestination)}>
            Continue to sign in
          </button>
        </div>
      </AuthCard>
    );
  }

  if (verified) {
    return (
      <AuthCard>
        <AuthHeader title={t('resetPasswordTitle')} subtitle="Choose a strong new password." />
        <form className={styles.form} onSubmit={handleSubmit}>
          <FormError message={error} />
          <PasswordInput
            name="newPassword"
            label="New password"
            autoComplete="new-password"
            showStrength={true}
            passwordValue={newPassword}
            policy={policy}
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
          <ul className={styles.subtitle}>
            {policyLines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <button type="submit" className={styles.primaryBtn} disabled={loading}>
            {loading ? <LoadingSpinner label="Updating password..." /> : 'Reset Password'}
          </button>
        </form>
        <AuthFooter>
          <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.login)}>
            Back to Sign In
          </button>
        </AuthFooter>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <AuthHeader
        title={t('verifyResetEmailTitle') || 'Verify Your Email'}
        subtitle={`Enter the verification code sent to ${recovery?.destinationMasked || maskRecoveryEmail(recovery?.destination)}.`}
      />
      <form className={styles.form} onSubmit={handleVerifyOtp}>
        <FormError message={error || captcha.error} />
        <p className={styles.subtitle}>
          Code sent to {recovery?.destinationMasked || maskRecoveryEmail(recovery?.destination)}
        </p>
        <OTPInput
          length={otpLength}
          value={otp}
          onChange={setOtp}
          label="Email verification code"
        />
        <CaptchaWidget captcha={captcha} />
        <button type="submit" className={styles.primaryBtn} disabled={loading || otp.trim().length !== otpLength}>
          {loading ? <LoadingSpinner label="Verifying..." /> : 'Verify Code'}
        </button>
      </form>
      <AuthFooter>
        <button
          type="button"
          className={styles.linkBtn}
          onClick={handleResend}
          disabled={loading || cooldown > 0}
        >
          {cooldown > 0 ? `Resend Code (${cooldown}s)` : 'Resend Code'}
        </button>
        <span>·</span>
        <button type="button" className={styles.linkBtn} onClick={handleChangeEmail}>
          Change Email
        </button>
        <span>·</span>
        <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.login)}>
          Back to Sign In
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
