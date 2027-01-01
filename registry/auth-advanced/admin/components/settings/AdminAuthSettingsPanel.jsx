import React, { useEffect, useState } from 'react';
import { z } from 'zod';
import styles from '../../styles/admin.module.css';
import { useAuthAdminContext } from '../../context/AdminAuthContext.jsx';
import {
  useAdminAuthSettings,
  useAdminFeature,
  useAdminPermissions,
} from '../../hooks/index.js';
import {
  AdminConfirmDialog,
  AdminErrorState,
  AdminGuard,
  AdminLoadingState,
} from '../ui/AdminPrimitives.jsx';

const SettingsValidationSchema = z
  .object({
    appName: z.string().trim().min(1, 'Application name is required').max(120),
    brandingName: z.string().trim().min(1, 'Brand name is required').max(120),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{3,8}$/, 'Must be a valid hex color (e.g. #2563EB)'),
    supportEmail: z.string().email('Enter a valid support email address'),
    registrationMode: z.enum(['public', 'invite_only', 'admin_only', 'approval_required', 'disabled']),
    minLength: z.coerce.number().int().min(8).max(64),
    maxLength: z.coerce.number().int().min(16).max(256),
    requireUppercase: z.boolean(),
    requireLowercase: z.boolean(),
    requireNumber: z.boolean(),
    requireSpecial: z.boolean(),
    maxFailedAttempts: z.coerce.number().int().min(3).max(20),
    lockoutDurationSeconds: z.coerce.number().int().min(60).max(86400),
    requireEmailVerification: z.boolean(),
  })
  .refine((data) => data.maxLength >= data.minLength, {
    path: ['maxLength'],
    message: 'Max length must be greater than or equal to min length.',
  });

export function AdminAuthSettingsPanel({
  title = 'Authentication Policy & Branding Settings',
  subtitle = 'Configure authorized registration mode, password policy, lockout thresholds, verification policy, and non-secret branding.',
  fields = {},
  validationSchema = SettingsValidationSchema,
  permissions: permOverrides = {},
  confirmations = {},
  renderLoading = null,
  renderError = null,
}) {
  const { adminConfig } = useAuthAdminContext();
  const { hasPermission, permissionKeys } = useAdminPermissions();
  const enabled = useAdminFeature('admin-auth-settings');

  const permReq = {
    read: permOverrides.read || permissionKeys.readSettings,
    write: permOverrides.write || permissionKeys.writeSettings,
  };

  const { settings, loading, saving, error, reload, updateSettings } = useAdminAuthSettings();
  const [form, setForm] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [successMsg, setSuccessMsg] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const confirmCfg = { ...adminConfig.confirmations, ...confirmations };
  const canWrite = hasPermission(permReq.write);

  useEffect(() => {
    if (!settings) return;
    setForm({
      appName: settings.appName || '',
      brandingName: settings.branding?.name || '',
      accentColor: settings.branding?.accentColor || '#2563EB',
      supportEmail: settings.branding?.supportEmail || 'security@example.com',
      registrationMode: settings.registration?.mode || 'public',
      minLength: settings.passwordPolicy?.minLength ?? 10,
      maxLength: settings.passwordPolicy?.maxLength ?? 128,
      requireUppercase: Boolean(settings.passwordPolicy?.requireUppercase),
      requireLowercase: Boolean(settings.passwordPolicy?.requireLowercase),
      requireNumber: Boolean(settings.passwordPolicy?.requireNumber),
      requireSpecial: Boolean(settings.passwordPolicy?.requireSpecial),
      maxFailedAttempts: settings.lockout?.maxFailedAttempts ?? 5,
      lockoutDurationSeconds: settings.lockout?.lockoutDurationSeconds ?? 900,
      requireEmailVerification: Boolean(settings.verification?.requireEmailVerification),
    });
  }, [settings]);

  if (!enabled) return null;

  const persistValidatedPatch = async (data) => {
    setSuccessMsg(null);
    await updateSettings({
      appName: data.appName,
      branding: {
        name: data.brandingName,
        accentColor: data.accentColor,
        supportEmail: data.supportEmail,
      },
      registration: {
        mode: data.registrationMode,
      },
      passwordPolicy: {
        minLength: data.minLength,
        maxLength: data.maxLength,
        requireUppercase: data.requireUppercase,
        requireLowercase: data.requireLowercase,
        requireNumber: data.requireNumber,
        requireSpecial: data.requireSpecial,
      },
      lockout: {
        maxFailedAttempts: data.maxFailedAttempts,
        lockoutDurationSeconds: data.lockoutDurationSeconds,
      },
      verification: {
        requireEmailVerification: data.requireEmailVerification,
      },
    });
    setSuccessMsg('Authentication settings saved.');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form || !canWrite) return;
    setFieldErrors({});
    setSuccessMsg(null);

    const parsed = validationSchema.safeParse(form);
    if (!parsed.success) {
      const errs = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0]) errs[issue.path[0]] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    if (confirmCfg.updateSettings === false) {
      await persistValidatedPatch(parsed.data).catch(() => {});
    } else {
      setConfirmOpen(true);
    }
  };

  return (
    <AdminGuard featureId="admin-auth-settings" requiredPermissions={[permReq.read]}>
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>{title}</h2>
            {subtitle ? <p className={styles.panelSubtitle}>{subtitle}</p> : null}
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={() => reload()} disabled={loading}>
            Reload
          </button>
        </div>

        <AdminErrorState message={error} onRetry={() => reload()} renderError={renderError} />
        {successMsg ? <div className={styles.alertSuccess}>{successMsg}</div> : null}

        {loading && !form ? (
          <AdminLoadingState label="Loading authentication settings..." renderLoading={renderLoading} />
        ) : form ? (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }} noValidate>
            <div className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <label className={styles.label}>{fields.appName?.label || 'Application Name'}</label>
                <input
                  className={`${styles.input} ${fieldErrors.appName ? styles.inputError : ''}`}
                  value={form.appName}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, appName: e.target.value }))}
                />
                {fieldErrors.appName ? <p className={styles.fieldError}>{fieldErrors.appName}</p> : null}
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>{fields.brandingName?.label || 'Email Brand Name'}</label>
                <input
                  className={`${styles.input} ${fieldErrors.brandingName ? styles.inputError : ''}`}
                  value={form.brandingName}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, brandingName: e.target.value }))}
                />
                {fieldErrors.brandingName ? <p className={styles.fieldError}>{fieldErrors.brandingName}</p> : null}
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>{fields.accentColor?.label || 'Accent Hex Color'}</label>
                <input
                  className={`${styles.input} ${styles.mono} ${fieldErrors.accentColor ? styles.inputError : ''}`}
                  value={form.accentColor}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, accentColor: e.target.value }))}
                />
                {fieldErrors.accentColor ? <p className={styles.fieldError}>{fieldErrors.accentColor}</p> : null}
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>{fields.supportEmail?.label || 'Support Email'}</label>
                <input
                  type="email"
                  className={`${styles.input} ${fieldErrors.supportEmail ? styles.inputError : ''}`}
                  value={form.supportEmail}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, supportEmail: e.target.value }))}
                />
                {fieldErrors.supportEmail ? <p className={styles.fieldError}>{fieldErrors.supportEmail}</p> : null}
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>{fields.registrationMode?.label || 'Registration Mode'}</label>
                <select
                  className={styles.select}
                  value={form.registrationMode}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, registrationMode: e.target.value }))}
                >
                  <option value="public">Public Self-Registration</option>
                  <option value="invite_only">Invite Only</option>
                  <option value="approval_required">Admin Approval Required</option>
                  <option value="admin_only">Admin Created Only</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>Min Password Length</label>
                <input
                  type="number"
                  min={8}
                  max={64}
                  className={`${styles.input} ${fieldErrors.minLength ? styles.inputError : ''}`}
                  value={form.minLength}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, minLength: e.target.value }))}
                />
                {fieldErrors.minLength ? <p className={styles.fieldError}>{fieldErrors.minLength}</p> : null}
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>Max Password Length</label>
                <input
                  type="number"
                  min={16}
                  max={256}
                  className={`${styles.input} ${fieldErrors.maxLength ? styles.inputError : ''}`}
                  value={form.maxLength}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, maxLength: e.target.value }))}
                />
                {fieldErrors.maxLength ? <p className={styles.fieldError}>{fieldErrors.maxLength}</p> : null}
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>Max Failed Attempts Before Lockout</label>
                <input
                  type="number"
                  min={3}
                  max={20}
                  className={styles.input}
                  value={form.maxFailedAttempts}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, maxFailedAttempts: e.target.value }))}
                />
              </div>

              <div className={styles.fieldGroup}>
                <label className={styles.label}>Lockout Duration (seconds)</label>
                <input
                  type="number"
                  min={60}
                  max={86400}
                  className={styles.input}
                  value={form.lockoutDurationSeconds}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, lockoutDurationSeconds: e.target.value }))}
                />
              </div>
            </div>

            <div className={`${styles.chipGrid} ${styles.sectionDivider}`}>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={form.requireUppercase}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, requireUppercase: e.target.checked }))}
                />
                <span>Require uppercase character</span>
              </label>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={form.requireLowercase}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, requireLowercase: e.target.checked }))}
                />
                <span>Require lowercase character</span>
              </label>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={form.requireNumber}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, requireNumber: e.target.checked }))}
                />
                <span>Require numeric digit</span>
              </label>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={form.requireSpecial}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, requireSpecial: e.target.checked }))}
                />
                <span>Require special character</span>
              </label>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={form.requireEmailVerification}
                  disabled={!canWrite}
                  onChange={(e) => setForm((f) => ({ ...f, requireEmailVerification: e.target.checked }))}
                />
                <span>Require verified email to sign in</span>
              </label>
            </div>

            {canWrite ? (
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className={styles.primaryBtn} disabled={saving}>
                  {saving ? 'Saving settings...' : 'Save authentication settings'}
                </button>
              </div>
            ) : (
              <div className={styles.alertInfo}>
                Read-only view ({permReq.write} required to save changes).
              </div>
            )}
          </form>
        ) : null}

        <AdminConfirmDialog
          open={confirmOpen}
          title="Save authentication settings"
          message="Apply these authentication policy and branding changes immediately across connected applications?"
          confirmLabel="Apply settings"
          requireReason={null}
          loading={saving}
          onCancel={() => setConfirmOpen(false)}
          onConfirm={async () => {
            const parsed = validationSchema.safeParse(form);
            if (parsed.success) {
              await persistValidatedPatch(parsed.data).catch(() => {});
            }
            setConfirmOpen(false);
          }}
        />
      </section>
    </AdminGuard>
  );
}
