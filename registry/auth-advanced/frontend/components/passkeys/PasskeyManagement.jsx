import React, { useEffect, useState } from 'react';
import { startRegistration, startAuthentication } from '@simplewebauthn/browser';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useFeature } from '../../hooks/index.js';
import { FormError, FormSuccess } from '../ui/Feedback.jsx';
import { TextInput } from '../fields/Inputs.jsx';

export function PasskeyManagement() {
  const enabled = useFeature('passkeys');
  const { services } = useAuthContext();
  const [passkeys, setPasskeys] = useState([]);
  const [friendlyName, setFriendlyName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const loadPasskeys = async () => {
    try {
      const res = await services.listPasskeys();
      setPasskeys(res.passkeys || []);
    } catch (err) {
      setError(err?.message || 'Unable to load passkeys.');
    }
  };

  useEffect(() => {
    if (enabled) loadPasskeys();
  }, [enabled]);

  if (!enabled) return null;

  const handleRegisterPasskey = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const { options } = await services.getPasskeyRegistrationOptions();
      const attestation = await startRegistration({ optionsJSON: options });
      await services.verifyPasskeyRegistration({
        response: attestation,
        friendlyName: friendlyName.trim() || 'My Passkey',
      });
      setFriendlyName('');
      setSuccess('Passkey registered successfully.');
      await loadPasskeys();
    } catch (err) {
      setError(err?.message || 'Passkey registration failed or was canceled.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    setError(null);
    try {
      await services.deletePasskey(id);
      await loadPasskeys();
    } catch (err) {
      setError(err?.message || 'Failed to delete passkey.');
    }
  };

  return (
    <div className={styles.form}>
      <FormError message={error} />
      <FormSuccess message={success} />

      <form onSubmit={handleRegisterPasskey} style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <TextInput
            name="passkeyName"
            label="Device or key label"
            placeholder="MacBook Touch ID"
            value={friendlyName}
            onChange={(e) => setFriendlyName(e.target.value)}
          />
        </div>
        <button type="submit" className={styles.secondaryBtn} disabled={loading} style={{ height: 44 }}>
          {loading ? 'Waiting for device...' : 'Add passkey'}
        </button>
      </form>

      {passkeys.length > 0 ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Label</th>
                <th>Device Type</th>
                <th>Last Used</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {passkeys.map((pk) => (
                <tr key={pk.id}>
                  <td>{pk.friendly_name}</td>
                  <td>{pk.device_type || 'Platform'}</td>
                  <td>{pk.last_used_at ? new Date(pk.last_used_at).toLocaleDateString() : 'Never'}</td>
                  <td>
                    <button type="button" className={styles.linkBtn} onClick={() => handleDelete(pk.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.subtitle}>No passkeys registered yet.</p>
      )}
    </div>
  );
}

export function PasskeyLoginButton({ identifier = '', onSuccess, onMfaRequired, onError }) {
  const enabled = useFeature('passkeys');
  const { services } = useAuthContext();
  const [busy, setBusy] = useState(false);

  if (!enabled) return null;

  const handlePasskeySignIn = async () => {
    setBusy(true);
    onError?.(null);
    try {
      const { options, challengeToken } = await services.getPasskeyLoginOptions(identifier || null);
      const assertion = await startAuthentication({ optionsJSON: options });
      const res = await services.verifyPasskeyLogin({ challengeToken, response: assertion, rememberMe: true });
      if (res.mfaRequired) {
        onMfaRequired?.();
      } else {
        onSuccess?.(res.user);
      }
    } catch (err) {
      onError?.(err?.message || 'Passkey sign-in failed or was canceled.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button type="button" className={styles.secondaryBtn} style={{ width: '100%' }} onClick={handlePasskeySignIn} disabled={busy}>
      {busy ? 'Verifying passkey...' : 'Sign in with a passkey'}
    </button>
  );
}
