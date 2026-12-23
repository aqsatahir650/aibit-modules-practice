import React, { useEffect, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useFeature } from '../../hooks/index.js';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { AuthCard, AuthHeader } from '../ui/LayoutPrimitives.jsx';
import { FormError, FormSuccess, LoadingSpinner } from '../ui/Feedback.jsx';
import { OTPInput, TextInput } from '../fields/Inputs.jsx';
import { resolveAuthenticatedDestination } from '../../utils/navigation.js';

export function MFASetupForm() {
  const mfaEnabled = useFeature('two-factor-authentication');
  const recoveryEnabled = useFeature('recovery-codes');
  const { services, refreshUser } = useAuthContext();

  const [status, setStatus] = useState({ totpEnabled: false, remainingRecoveryCodes: 0 });
  const [setupData, setSetupData] = useState(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const loadStatus = async () => {
    try {
      const s = await services.getMfaStatus();
      setStatus(s);
    } catch {
      // ignore if unauthenticated
    }
  };

  useEffect(() => {
    if (mfaEnabled) loadStatus();
  }, [mfaEnabled]);

  if (!mfaEnabled) return null;

  const handleBeginSetup = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await services.setupTotp();
      setSetupData(data);
    } catch (err) {
      setError(err?.message || 'Unable to start MFA setup.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmSetup = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await services.verifySetupTotp(code);
      setRecoveryCodes(res.recoveryCodes || []);
      setSetupData(null);
      setCode('');
      setSuccess('Two-factor authentication is now enabled.');
      await loadStatus();
      await refreshUser();
    } catch (err) {
      setError(err?.message || 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerateCodes = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.regenerateRecoveryCodes(currentPassword);
      setRecoveryCodes(res.recoveryCodes || []);
      setCurrentPassword('');
      setSuccess('New recovery codes generated. Previous codes are invalidated.');
      await loadStatus();
    } catch (err) {
      setError(err?.message || 'Failed to regenerate recovery codes.');
    } finally {
      setLoading(false);
    }
  };

  const handleDisable = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await services.disableMfa({ currentPassword });
      setCurrentPassword('');
      setRecoveryCodes([]);
      setSuccess('Two-factor authentication has been disabled.');
      await loadStatus();
      await refreshUser();
    } catch (err) {
      setError(err?.message || 'Unable to disable MFA.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.form}>
      <FormError message={error} />
      <FormSuccess message={success} />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 600 }}>Authenticator App (TOTP)</div>
          <div className={styles.subtitle}>
            Status: {status.totpEnabled ? 'Active' : 'Not configured'}
            {status.totpEnabled && recoveryEnabled ? ` · ${status.remainingRecoveryCodes} recovery codes remaining` : ''}
          </div>
        </div>
        {!status.totpEnabled && !setupData ? (
          <button type="button" className={styles.primaryBtn} style={{ width: 'auto' }} onClick={handleBeginSetup} disabled={loading}>
            {loading ? 'Preparing...' : 'Enable TOTP'}
          </button>
        ) : null}
      </div>

      {setupData ? (
        <form className={styles.form} onSubmit={handleConfirmSetup}>
          <div style={{ display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap' }}>
            <img
              src={setupData.qrCodeDataUrl}
              alt="TOTP QR code"
              style={{ width: 160, height: 160, borderRadius: 8, border: '1px solid var(--ua-border)' }}
            />
            <div style={{ flex: 1, minWidth: 200 }}>
              <p className={styles.subtitle} style={{ marginBottom: 8 }}>
                Scan this QR code with your authenticator app, or enter the manual key:
              </p>
              <code className={styles.mono} style={{ wordBreak: 'break-all', fontSize: 13 }}>
                {setupData.manualSecret}
              </code>
            </div>
          </div>
          <OTPInput length={6} value={code} onChange={setCode} label="Confirm 6-digit authenticator code" />
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="submit" className={styles.primaryBtn} disabled={loading || code.length < 6}>
              {loading ? <LoadingSpinner label="Confirming..." /> : 'Verify & activate MFA'}
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={() => setSetupData(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      {recoveryCodes.length > 0 ? (
        <div style={{ padding: 16, border: '1px solid var(--ua-border)', borderRadius: 8 }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>Save your single-use recovery codes</div>
          <p className={styles.subtitle} style={{ marginBottom: 12 }}>
            Store these codes in a secure password manager. Each code can be used once.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            {recoveryCodes.map((c) => (
              <code key={c} className={styles.mono} style={{ padding: '6px 10px', background: 'var(--ua-surface-subtle)', borderRadius: 4 }}>
                {c}
              </code>
            ))}
          </div>
        </div>
      ) : null}

      {status.totpEnabled ? (
        <form className={styles.form} onSubmit={handleDisable}>
          <TextInput
            name="mfaConfirmPassword"
            type="password"
            label="Confirm current password for MFA changes"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {recoveryEnabled ? (
              <button type="button" className={styles.secondaryBtn} onClick={handleRegenerateCodes} disabled={loading}>
                Regenerate recovery codes
              </button>
            ) : null}
            <button type="submit" className={styles.dangerBtn} disabled={loading}>
              Disable MFA
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function RecoveryCodeForm({ onSuccess, loading, error }) {
  const [recoveryCode, setRecoveryCode] = useState('');
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        onSuccess(recoveryCode.trim());
      }}
    >
      <FormError message={error} />
      <TextInput
        name="recoveryCode"
        label="Backup recovery code"
        placeholder="XXXXX-XXXXX"
        value={recoveryCode}
        onChange={(e) => setRecoveryCode(e.target.value)}
        required
      />
      <button type="submit" className={styles.primaryBtn} disabled={loading}>
        {loading ? <LoadingSpinner label="Verifying..." /> : 'Verify recovery code'}
      </button>
    </form>
  );
}

export function MFAChallengeForm() {
  const { services, setAuthenticatedUser, clientConfig, t } = useAuthContext();
  const recoveryEnabled = useFeature('recovery-codes');
  const nav = useRouterAdapter();

  const [useRecovery, setUseRecovery] = useState(false);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const submitTotp = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await services.verifyMfaChallenge({ code });
      setAuthenticatedUser(res.user);
      nav.push(resolveAuthenticatedDestination(clientConfig, nav));
    } catch (err) {
      setError(err?.message || 'Invalid authenticator code.');
    } finally {
      setLoading(false);
    }
  };

  const submitRecovery = async (recoveryCode) => {
    setLoading(true);
    setError(null);
    try {
      const res = await services.verifyMfaChallenge({ recoveryCode });
      setAuthenticatedUser(res.user);
      nav.push(resolveAuthenticatedDestination(clientConfig, nav));
    } catch (err) {
      setError(err?.message || 'Invalid recovery code.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard>
      <AuthHeader title={t('mfaTitle')} subtitle={t('mfaSubtitle')} />
      <div className={styles.form}>
        {useRecovery ? (
          <RecoveryCodeForm onSuccess={submitRecovery} loading={loading} error={error} />
        ) : (
          <form className={styles.form} onSubmit={submitTotp}>
            <FormError message={error} />
            <OTPInput length={6} value={code} onChange={setCode} label="Authenticator code" />
            <button type="submit" className={styles.primaryBtn} disabled={loading || code.length < 6}>
              {loading ? <LoadingSpinner label="Verifying..." /> : 'Verify & complete sign in'}
            </button>
          </form>
        )}

        {recoveryEnabled ? (
          <button
            type="button"
            className={styles.linkBtn}
            onClick={() => { setUseRecovery((v) => !v); setError(null); }}
          >
            {useRecovery ? 'Use authenticator app code instead' : 'Use a backup recovery code'}
          </button>
        ) : null}
      </div>
    </AuthCard>
  );
}
