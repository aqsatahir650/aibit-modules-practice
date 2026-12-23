import React, { useEffect, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useVerification } from '../../hooks/index.js';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { AuthCard, AuthHeader, AuthFooter } from '../ui/LayoutPrimitives.jsx';
import { FormError, FormSuccess, LoadingSpinner } from '../ui/Feedback.jsx';
import { TextInput, OTPInput } from '../fields/Inputs.jsx';
import { useCaptcha } from '../../hooks/useCaptcha.js';
import { CaptchaWidget } from '../captcha/CaptchaWidget.jsx';
import { resolveUnauthenticatedDestination } from '../../utils/navigation.js';

export function EmailVerificationForm() {
  const { clientConfig, serverConfig, user, t } = useAuthContext();
  const nav = useRouterAdapter();
  const { verifyEmail, resendEmail, loading, error, setError } = useVerification();

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [verified, setVerified] = useState(false);
  const [deliveryStatus, setDeliveryStatus] = useState(null);
  const captcha = useCaptcha();

  useEffect(() => {
    setEmail(user?.email || nav.getSearchParam('email') || nav.getSearchParam('dest') || '');
    setDeliveryStatus(nav.getSearchParam('delivery'));
  }, [user, nav]);
  const nextDestination = resolveUnauthenticatedDestination(
    clientConfig.routes.afterEmailVerification || clientConfig.routes.login,
    clientConfig,
    clientConfig.routes.login,
  );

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

  useEffect(() => {
    if (!verified) return undefined;
    const timer = window.setTimeout(() => nav.push(nextDestination), 1200);
    return () => window.clearTimeout(timer);
  }, [verified, nav, nextDestination]);

  const handleResend = async () => {
    if (!email.trim()) {
      setError('Enter your email address to resend verification.');
      return;
    }
    if (!captcha.ensureReady()) {
      return;
    }
    const res = await resendEmail({
      email: email.trim(),
      mode: 'otp',
      ...captcha.payload,
    }).catch(() => {
      captcha.reset();
      return null;
    });
    if (res) setCooldown(res.resendCooldownSeconds || 60);
  };

  return (
    <AuthCard>
      <AuthHeader title={t('verifyEmailTitle')} subtitle="Enter the verification code sent to your inbox." />
      {verified ? (
        <div className={styles.form}>
          <FormSuccess message="Your email address has been verified. Please sign in to continue." />
          <button type="button" className={styles.primaryBtn} onClick={() => nav.push(nextDestination)}>
            Continue to sign in
          </button>
        </div>
      ) : (
        <form className={styles.form} onSubmit={handleVerify}>
          <FormError message={error || captcha.error} />
          {deliveryStatus && deliveryStatus !== 'sent' ? (
            <FormError message="The verification email could not be delivered. Check the address and resend the code." />
          ) : null}
          <TextInput
            name="email"
            type="email"
            label="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <OTPInput length={serverConfig?.otp?.length || 6} value={code} onChange={setCode} />
          <CaptchaWidget captcha={captcha} />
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
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);
  const captcha = useCaptcha();

  useEffect(() => {
    setChallengeId(nav.getSearchParam('challengeId') || '');
  }, [nav]);

  const handleSend = async () => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    if (!captcha.ensureReady()) {
      setLoading(false);
      setError(captcha.error || 'Please complete the CAPTCHA.');
      return;
    }
    try {
      const res = await services.requestPasswordlessOtp({
        channel: 'email',
        destination: destination.trim(),
        ...captcha.payload,
      });
      if (res.challengeId) setChallengeId(res.challengeId);
      setSuccess('One-time verification code sent.');
    } catch (err) {
      captcha.reset();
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
        <FormError message={error || captcha.error} />
        <FormSuccess message={success} />
        <TextInput
          name="destination"
          type="email"
          label="Email address"
          placeholder="name@company.com"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
        />
        <CaptchaWidget captcha={captcha} />
        <button type="button" className={styles.secondaryBtn} onClick={handleSend} disabled={loading || !destination.trim() || (captcha.required && !captcha.token)}>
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
