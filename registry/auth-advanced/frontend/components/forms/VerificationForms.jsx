import React, { useEffect, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useVerification } from '../../hooks/index.js';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { AuthCard, AuthHeader, AuthFooter } from '../ui/LayoutPrimitives.jsx';
import { FormError, FormSuccess, LoadingSpinner } from '../ui/Feedback.jsx';
import { TextInput, OTPInput } from '../fields/Inputs.jsx';

export function EmailVerificationForm() {
  const { clientConfig, serverConfig, user, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { verifyEmail, resendEmail, loading, error, setError } = useVerification();

  const [email, setEmail] = useState(user?.email || '');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const tmr = window.setInterval(() => setCooldown((c) => Math.max(c - 1, 0)), 1000);
    return () => window.clearInterval(tmr);
  }, [cooldown]);

  const handleVerify = async (e) => {
    e.preventDefault();
    const res = await verifyEmail({ email: email.trim(), code }).catch(() => null);
    if (res?.verified) setVerified(true);
  };

  const handleResend = async () => {
    if (!email.trim()) {
      setError('Enter your email address to resend verification.');
      return;
    }
    const res = await resendEmail({ email: email.trim(), mode: 'otp' }).catch(() => null);
    if (res) setCooldown(res.resendCooldownSeconds || 60);
  };

  return (
    <AuthCard>
      <AuthHeader title={t('verifyEmailTitle')} subtitle="Enter the verification code sent to your inbox." />
      {verified ? (
        <div className={styles.form}>
          <FormSuccess message="Your email address has been verified." />
          <button type="button" className={styles.primaryBtn} onClick={() => nav.push(clientConfig.routes.profile)}>
            Continue
          </button>
        </div>
      ) : (
        <form className={styles.form} onSubmit={handleVerify}>
          <FormError message={error} />
          <TextInput
            name="email"
            type="email"
            label="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <OTPInput length={serverConfig?.otp?.length || 6} value={code} onChange={setCode} />
          <button type="submit" className={styles.primaryBtn} disabled={loading || code.length < 4}>
            {loading ? <LoadingSpinner label="Verifying..." /> : 'Verify email'}
          </button>
          <button type="button" className={styles.linkBtn} disabled={cooldown > 0 || loading} onClick={handleResend}>
            {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend verification code'}
          </button>
        </form>
      )}
      <AuthFooter>
        <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.login)}>
          Back to sign in
        </button>
      </AuthFooter>
    </AuthCard>
  );
}

export function OtpVerificationForm() {
  const { clientConfig, serverConfig, services, t } = useAuthContext();
  const nav = useRouterAdapter();
  const [destination, setDestination] = useState('');
  const [challengeId, setChallengeId] = useState(nav.getSearchParam('challengeId') || '');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const handleSend = async () => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await services.sendOtp({
        purpose: 'passwordless_login',
        channel: 'email',
        destination: destination.trim(),
      });
      if (res.challengeId) setChallengeId(res.challengeId);
      setSuccess('One-time verification code sent.');
    } catch (err) {
      setError(err?.message || 'Unable to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await services.verifyOtp({
        challengeId: challengeId || undefined,
        purpose: 'passwordless_login',
        channel: 'email',
        destination: destination.trim(),
        code,
      });
      setSuccess('One-time passcode verified.');
      if (res?.verified) {
        setTimeout(() => nav.push(clientConfig.routes.login), 800);
      }
    } catch (err) {
      setError(err?.message || 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard>
      <AuthHeader title={t('verifyOtpTitle')} subtitle="Verify a one-time email verification code." />
      <form className={styles.form} onSubmit={handleVerify}>
        <FormError message={error} />
        <FormSuccess message={success} />
        <TextInput
          name="destination"
          type="email"
          label="Email address"
          placeholder="name@company.com"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
        />
        <button type="button" className={styles.secondaryBtn} onClick={handleSend} disabled={loading || !destination.trim()}>
          Send verification code
        </button>
        <OTPInput length={serverConfig?.otp?.length || 6} value={code} onChange={setCode} />
        <button type="submit" className={styles.primaryBtn} disabled={loading || code.length < 4}>
          {loading ? <LoadingSpinner label="Verifying..." /> : 'Verify code'}
        </button>
      </form>
      <AuthFooter>
        <button type="button" className={styles.linkBtn} onClick={() => nav.push(clientConfig.routes.login)}>
          Back to sign in
        </button>
      </AuthFooter>
    </AuthCard>
  );
}
