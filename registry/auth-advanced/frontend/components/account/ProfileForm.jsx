import React, { useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useFeature } from '../../hooks/index.js';
import { FormError, FormSuccess, LoadingSpinner } from '../ui/Feedback.jsx';
import { DynamicForm } from '../fields/DynamicForm.jsx';
import { LogoutButton } from './LogoutButton.jsx';

export function AvatarUpload() {
  const enabled = useFeature('profile-avatar');
  const { user, services, refreshUser } = useAuthContext();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!enabled) return null;

  const avatarUrl = user?.profile?.avatarUrl;
  const initials = (user?.profile?.firstName?.[0] || user?.email?.[0] || 'U').toUpperCase();

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await services.uploadAvatar(file);
      await refreshUser();
    } catch (err) {
      setError(err?.message || 'Failed to upload avatar.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    setError(null);
    try {
      await services.removeAvatar();
      await refreshUser();
    } catch (err) {
      setError(err?.message || 'Failed to remove avatar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <FormError message={error} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt="Profile avatar"
            referrerPolicy="no-referrer"
            style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--ua-border)' }}
          />
        ) : (
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: '50%',
              background: 'var(--ua-surface-subtle)',
              border: '1px solid var(--ua-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: 20,
            }}
          >
            {initials}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <label className={styles.secondaryBtn} style={{ cursor: 'pointer' }}>
            {busy ? 'Uploading...' : 'Upload photo'}
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={handleFileChange} disabled={busy} />
          </label>
          {avatarUrl ? (
            <button type="button" className={styles.secondaryBtn} onClick={handleRemove} disabled={busy}>
              Remove
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function ProfileForm({ showLogout = true } = {}) {
  const enabled = useFeature('profile-management');
  const { user, serverConfig, services, setAuthenticatedUser } = useAuthContext();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  if (!enabled) {
    return showLogout ? <LogoutButton /> : null;
  }

  const editableFields = (serverConfig?.registration?.fields || [])
    .filter((f) => f.editableInProfile)
    .map((f) => ({ ...f, required: false }));

  const initialValues = {};
  for (const f of editableFields) {
    let val = user?.profile?.[f.name] ?? user?.profile?.customAttributes?.[f.name] ?? '';
    if (f.type === 'date' && typeof val === 'string' && val.length >= 10) {
      val = val.slice(0, 10);
    }
    initialValues[f.name] = val ?? '';
  }

  const handleSubmit = async (values) => {
    setLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await services.updateProfile(values);
      setAuthenticatedUser(res.user);
      setSuccess('Profile saved.');
    } catch (err) {
      setError(err?.message || 'Unable to update profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={styles.form}>
      <AvatarUpload />
      <FormSuccess message={success} />
      {editableFields.length > 0 ? (
        <DynamicForm
          fields={editableFields}
          initialValues={initialValues}
          submitLabel={loading ? 'Saving...' : 'Save profile'}
          loading={loading}
          serverError={error}
          onSubmit={handleSubmit}
        />
      ) : (
        <p className={styles.subtitle}>No editable profile fields are enabled in configuration.</p>
      )}
      {showLogout ? <LogoutButton /> : null}
    </div>
  );
}
