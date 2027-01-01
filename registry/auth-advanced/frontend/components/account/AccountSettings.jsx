import React, { useEffect, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useFeature } from '../../hooks/index.js';
import { FormError, FormSuccess } from '../ui/Feedback.jsx';
import { TextInput, OTPInput } from '../fields/Inputs.jsx';
import { SocialLoginButtons } from '../social/SocialLoginButtons.jsx';

export function AccountSettings() {
  const { user, services, refreshUser, features, activeTenantId, setActiveTenantId } = useAuthContext();
  const canChangeEmail = useFeature('change-email');
  const canDeactivate = useFeature('account-deactivation');
  const canDelete = useFeature('account-deletion');
  const hasMultiTenancy = useFeature('multi-tenancy');

  const [linkedAccounts, setLinkedAccounts] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgSlug, setNewOrgSlug] = useState('');

  const [newEmail, setNewEmail] = useState('');
  const [emailPassword, setEmailPassword] = useState('');
  const [emailChallengeId, setEmailChallengeId] = useState(null);
  const [emailOtp, setEmailOtp] = useState('');

  const [dangerPassword, setDangerPassword] = useState('');
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const loadLinked = async () => {
    try {
      const res = await services.listLinkedOAuth();
      setLinkedAccounts(res.accounts || []);
    } catch {
      // ignore
    }
  };

  const loadTenants = async () => {
    if (!hasMultiTenancy) return;
    try {
      const res = await services.listTenants();
      setTenants(res.tenants || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadLinked();
    loadTenants();
  }, [hasMultiTenancy]);

  const handleRequestEmailChange = async (e) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await services.requestEmailChange({ newEmail, currentPassword: emailPassword });
      setEmailChallengeId(res.challengeId);
      setSuccess('Verification code sent to your new email address.');
    } catch (err) {
      setError(err?.message || 'Unable to initiate email change.');
    }
  };

  const handleConfirmEmailChange = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      await services.confirmEmailChange({ challengeId: emailChallengeId, code: emailOtp });
      setEmailChallengeId(null);
      setNewEmail('');
      setEmailPassword('');
      setEmailOtp('');
      setSuccess('Email address updated and verified.');
      await refreshUser();
    } catch (err) {
      setError(err?.message || 'Invalid verification code.');
    }
  };

  const handleExportData = async () => {
    setError(null);
    try {
      const data = await services.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `account-export-${user?.id || 'user'}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err?.message || 'Failed to export personal data.');
    }
  };

  return (
    <div className={styles.form} style={{ gap: 24 }}>
      <FormError message={error} />
      <FormSuccess message={success} />

      {canChangeEmail ? (
        <section className={styles.form}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Change Email Address</h3>
          <p className={styles.subtitle}>Current email: {user?.email || 'None'}</p>
          {!emailChallengeId ? (
            <form className={styles.form} onSubmit={handleRequestEmailChange}>
              <TextInput name="newEmail" type="email" label="New email address" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} required />
              <TextInput name="emailPwd" type="password" label="Confirm current password" value={emailPassword} onChange={(e) => setEmailPassword(e.target.value)} />
              <button type="submit" className={styles.secondaryBtn} style={{ alignSelf: 'flex-start' }}>Send verification code</button>
            </form>
          ) : (
            <form className={styles.form} onSubmit={handleConfirmEmailChange}>
              <OTPInput length={6} value={emailOtp} onChange={setEmailOtp} label="Verification code" />
              <button type="submit" className={styles.primaryBtn}>Confirm email change</button>
            </form>
          )}
        </section>
      ) : null}

      {(features['google-login'] || features['github-login']) ? (
        <section className={styles.form}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Linked Authentication Providers</h3>
          {linkedAccounts.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {linkedAccounts.map((acc) => (
                <div key={acc.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', border: '1px solid var(--ua-border)', borderRadius: 6 }}>
                  <span>
                    <strong style={{ textTransform: 'capitalize' }}>{acc.provider}</strong>
                    {acc.provider_email ? ` · ${acc.provider_email}` : ''}
                  </span>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    onClick={async () => {
                      setError(null);
                      try {
                        await services.unlinkOAuth(acc.provider);
                        await loadLinked();
                      } catch (err) {
                        setError(err?.message || 'Cannot unlink provider.');
                      }
                    }}
                  >
                    Unlink
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className={styles.subtitle}>No social providers linked.</p>
          )}
          <SocialLoginButtons mode="link" onLinked={loadLinked} onError={setError} />
        </section>
      ) : null}

      {hasMultiTenancy ? (
        <section className={styles.form}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Organizations (Multi-Tenancy)</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {tenants.map((t) => (
              <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', border: '1px solid var(--ua-border)', borderRadius: 6 }}>
                <span>{t.name} ({t.slug}) {activeTenantId === t.id ? '· Active' : ''}</span>
                {activeTenantId !== t.id ? (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={async () => {
                      await services.switchTenant(t.id);
                      setActiveTenantId(t.id);
                      setSuccess(`Switched active organization to ${t.name}.`);
                    }}
                  >
                    Switch
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          <form
            style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await services.createTenant({ name: newOrgName, slug: newOrgSlug });
                setNewOrgName('');
                setNewOrgSlug('');
                await loadTenants();
              } catch (err) {
                setError(err?.message || 'Failed to create organization.');
              }
            }}
          >
            <TextInput name="orgName" label="Organization name" value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} required />
            <TextInput name="orgSlug" label="Slug" value={newOrgSlug} onChange={(e) => setNewOrgSlug(e.target.value)} required />
            <button type="submit" className={styles.secondaryBtn} style={{ height: 44 }}>Create</button>
          </form>
        </section>
      ) : null}

      {(canDeactivate || canDelete) ? (
        <section className={styles.form} style={{ paddingTop: 16, borderTop: '1px solid var(--ua-border)' }}>
          <h3 style={{ margin: 0, fontSize: 16 }}>Data & Account Lifecycle</h3>
          <TextInput
            name="dangerPassword"
            type="password"
            label="Confirm current password for account actions"
            value={dangerPassword}
            onChange={(e) => setDangerPassword(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {canDelete ? (
              <button type="button" className={styles.secondaryBtn} onClick={handleExportData}>
                Export personal data (JSON)
              </button>
            ) : null}
            {canDeactivate ? (
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={async () => {
                  try {
                    await services.deactivateAccount(dangerPassword);
                    await refreshUser();
                  } catch (err) {
                    setError(err?.message || 'Deactivation failed.');
                  }
                }}
              >
                Deactivate account
              </button>
            ) : null}
            {canDelete ? (
              <button
                type="button"
                className={styles.dangerBtn}
                onClick={async () => {
                  try {
                    await services.deleteAccount(dangerPassword);
                    await refreshUser();
                  } catch (err) {
                    setError(err?.message || 'Deletion failed.');
                  }
                }}
              >
                Delete account
              </button>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}
