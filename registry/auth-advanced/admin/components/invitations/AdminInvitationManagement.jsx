import React, { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import styles from '../../styles/admin.module.css';
import { useAuthAdminContext } from '../../context/AdminAuthContext.jsx';
import {
  useAdminFeature,
  useAdminInvitations,
  useAdminPermissions,
  useAdminRoles,
} from '../../hooks/index.js';
import {
  AdminConfirmDialog,
  AdminDataTable,
  AdminErrorState,
  AdminGuard,
  AdminStatusBadge,
} from '../ui/AdminPrimitives.jsx';

const InviteSchema = z.object({
  email: z.union([z.literal(''), z.string().email('Enter a valid email address')]).optional(),
  role: z.string().min(1, 'Select a role'),
  expiresInHours: z.coerce.number().int().min(1, 'Minimum 1 hour').max(720, 'Maximum 720 hours'),
});

function resolveInvitationStatus(inv, now) {
  if (inv.revoked_at) return 'revoked';
  if (inv.accepted_at) return 'accepted';
  if (now != null && inv.expires_at && new Date(inv.expires_at).getTime() <= now) return 'expired';
  return 'pending';
}

export function AdminInvitationManagement({
  title = 'User Invitations',
  subtitle = 'Issue single-use registration links with optional email locking and pre-assigned roles.',
  columns: customColumns = null,
  searchable = true,
  pagination = true,
  pageSize: defaultPageSize = 15,
  fields = {},
  validationSchema = InviteSchema,
  actions = ['create', 'revoke'],
  permissions: permOverrides = {},
  statusConfig = null,
  confirmations = {},
  renderLoading = null,
  renderError = null,
}) {
  const { services, adminConfig } = useAuthAdminContext();
  const { permissionKeys } = useAdminPermissions();
  const enabled = useAdminFeature('invitation-registration');

  const permReq = {
    invite: permOverrides.invite || permissionKeys.inviteUsers,
  };

  const { invitations, query, setQuery, loading, error, reload } = useAdminInvitations();
  const { roles } = useAdminRoles();

  const [formValues, setFormValues] = useState({ email: '', role: 'user', expiresInHours: 72 });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitErr, setSubmitErr] = useState(null);
  const [createdLink, setCreatedLink] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [revokeDialog, setRevokeDialog] = useState({ open: false, invitation: null, loading: false });
  const [nowMs, setNowMs] = useState(null);

  useEffect(() => {
    setNowMs(Date.now());
  }, [invitations]);

  const confirmCfg = { ...adminConfig.confirmations, ...confirmations };

  const paged = useMemo(() => {
    if (!pagination) return invitations;
    const start = (page - 1) * pageSize;
    return invitations.slice(start, start + pageSize);
  }, [invitations, pagination, page, pageSize]);

  if (!enabled) return null;

  const handleCreate = async (e) => {
    e.preventDefault();
    setFieldErrors({});
    setSubmitErr(null);
    setCreatedLink(null);

    const parsed = validationSchema.safeParse(formValues);
    if (!parsed.success) {
      const errs = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0]) errs[issue.path[0]] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }

    setSubmitting(true);
    try {
      const res = await services.createInvitation({
        email: parsed.data.email || null,
        roles: [parsed.data.role],
        expiresInHours: parsed.data.expiresInHours,
      });
      setFormValues((v) => ({ ...v, email: '' }));
      setCreatedLink(res.inviteUrl);
      await reload();
    } catch (err) {
      setSubmitErr(err?.message || 'Failed to create invitation.');
    } finally {
      setSubmitting(false);
    }
  };

  const doRevoke = async (inv) => {
    setSubmitErr(null);
    await services.revokeInvitation(inv.id);
    await reload();
  };

  const defaultColumns = [
    { key: 'email', label: 'Email Lock', render: (inv) => inv.email || <span className={styles.mutedText}>Open link</span> },
    {
      key: 'roles',
      label: 'Assigned Roles',
      render: (inv) => {
        const list = typeof inv.role_slugs === 'string' ? JSON.parse(inv.role_slugs) : inv.role_slugs || ['user'];
        return list.join(', ');
      },
    },
    {
      key: 'status',
      label: 'Status',
      render: (inv) => <AdminStatusBadge status={resolveInvitationStatus(inv, nowMs)} statusConfig={statusConfig} />,
    },
    {
      key: 'expires_at',
      label: 'Expires',
      render: (inv) => (inv.expires_at ? new Date(inv.expires_at).toLocaleString() : '—'),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (inv) => {
        const st = resolveInvitationStatus(inv);
        if (!actions.includes('revoke') || st !== 'pending') return '—';
        return (
          <button
            type="button"
            className={`${styles.ghostBtn} ${styles.ghostDangerBtn}`}
            onClick={() => {
              if (confirmCfg.revokeInvitation === false) {
                doRevoke(inv).catch((err) => setSubmitErr(err?.message));
              } else {
                setRevokeDialog({ open: true, invitation: inv, loading: false });
              }
            }}
          >
            Revoke
          </button>
        );
      },
    },
  ];

  const roleOptions = roles.length > 0 ? roles : [{ slug: 'user', name: 'Standard User' }, { slug: 'admin', name: 'Administrator' }];

  return (
    <AdminGuard featureId="invitation-registration" requiredPermissions={[permReq.invite]}>
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <h2 className={styles.panelTitle}>{title}</h2>
            {subtitle ? <p className={styles.panelSubtitle}>{subtitle}</p> : null}
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={() => reload()} disabled={loading}>
            Refresh
          </button>
        </div>

        {createdLink ? (
          <div className={styles.alertSuccess}>
            <span>
              Invitation link created: <code className={styles.mono}>{createdLink}</code>
            </span>
          </div>
        ) : null}
        <AdminErrorState message={submitErr} />

        {actions.includes('create') ? (
          <form onSubmit={handleCreate} className={styles.formGrid} noValidate>
            <div className={styles.fieldGroup}>
              <label className={styles.label}>{fields.email?.label || 'Recipient email (optional)'}</label>
              <input
                type="email"
                className={`${styles.input} ${fieldErrors.email ? styles.inputError : ''}`}
                placeholder={fields.email?.placeholder || 'user@company.com'}
                value={formValues.email}
                onChange={(e) => setFormValues((v) => ({ ...v, email: e.target.value }))}
              />
              {fieldErrors.email ? <p className={styles.fieldError}>{fieldErrors.email}</p> : null}
            </div>

            <div className={styles.fieldGroup}>
              <label className={styles.label}>{fields.role?.label || 'Pre-assigned role'}</label>
              <select
                className={styles.select}
                value={formValues.role}
                onChange={(e) => setFormValues((v) => ({ ...v, role: e.target.value }))}
              >
                {roleOptions.map((r) => (
                  <option key={r.slug} value={r.slug}>
                    {r.name || r.slug}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.fieldGroup}>
              <label className={styles.label}>{fields.expiresInHours?.label || 'Expires in (hours)'}</label>
              <input
                type="number"
                className={`${styles.input} ${fieldErrors.expiresInHours ? styles.inputError : ''}`}
                min={1}
                max={720}
                value={formValues.expiresInHours}
                onChange={(e) => setFormValues((v) => ({ ...v, expiresInHours: e.target.value }))}
              />
              {fieldErrors.expiresInHours ? <p className={styles.fieldError}>{fieldErrors.expiresInHours}</p> : null}
            </div>

            <div className={styles.fieldGroup} style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className={styles.primaryBtn} disabled={submitting}>
                {submitting ? 'Creating...' : 'Create invitation'}
              </button>
            </div>
          </form>
        ) : null}

        <AdminDataTable
          columns={customColumns || defaultColumns}
          rows={paged}
          searchable={searchable}
          searchPlaceholder="Filter invitations by email..."
          searchValue={query.search}
          onSearchChange={(val) => {
            setQuery((q) => ({ ...q, search: val }));
            setPage(1);
          }}
          filters={[
            {
              key: 'status',
              label: 'Status',
              options: [
                { value: 'pending', label: 'Pending' },
                { value: 'accepted', label: 'Accepted' },
                { value: 'revoked', label: 'Revoked' },
                { value: 'expired', label: 'Expired' },
              ],
            },
          ]}
          filterValues={{ status: query.status }}
          onFilterChange={(_k, val) => {
            setQuery((q) => ({ ...q, status: val }));
            setPage(1);
          }}
          sortable={false}
          pagination={pagination}
          page={page}
          pageSize={pageSize}
          total={invitations.length}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          loading={loading}
          error={error}
          onRetry={() => reload()}
          renderLoading={renderLoading}
          renderError={renderError}
        />

        <AdminConfirmDialog
          open={revokeDialog.open}
          title="Revoke invitation"
          message={`Revoke pending invitation${revokeDialog.invitation?.email ? ` for ${revokeDialog.invitation.email}` : ''}?`}
          confirmLabel="Revoke invitation"
          tone="danger"
          requireReason={null}
          loading={revokeDialog.loading}
          onCancel={() => setRevokeDialog({ open: false, invitation: null, loading: false })}
          onConfirm={async () => {
            setRevokeDialog((d) => ({ ...d, loading: true }));
            try {
              await doRevoke(revokeDialog.invitation);
              setRevokeDialog({ open: false, invitation: null, loading: false });
            } catch (err) {
              setSubmitErr(err?.message || 'Failed to revoke invitation.');
              setRevokeDialog((d) => ({ ...d, loading: false }));
            }
          }}
        />
      </section>
    </AdminGuard>
  );
}
