import React, { useMemo, useState } from 'react';
import styles from '../../styles/admin.module.css';
import { useAuthAdminContext } from '../../context/AdminAuthContext.jsx';
import { useAdminFeature, useAdminPermissions, useAdminRoles, useAdminUsers } from '../../hooks/index.js';
import {
  AdminConfirmDialog,
  AdminDataTable,
  AdminErrorState,
  AdminGuard,
  AdminModal,
  AdminStatusBadge,
} from '../ui/AdminPrimitives.jsx';

export function AdminUserManagement({
  title = 'User Management',
  subtitle = 'Search, verify, approve, suspend, assign roles, and revoke active sessions.',
  columns: customColumns = null,
  searchable = true,
  searchPlaceholder = 'Search email, username, or name...',
  filters: customFilters = null,
  sortable = true,
  pagination = true,
  pageSizeOptions = [10, 15, 25, 50],
  actions = ['approve', 'suspend', 'activate', 'deactivate', 'assignRoles', 'verify', 'revokeSessions'],
  permissions = {},
  statusConfig = null,
  confirmations = {},
  renderLoading = null,
  renderError = null,
  onActionSuccess = null,
}) {
  const { services, adminConfig } = useAuthAdminContext();
  const { hasPermission, permissionKeys } = useAdminPermissions();
  const enabled = useAdminFeature('admin-user-management');
  const canApproveFeature = useAdminFeature('account-approval');
  const canSuspendFeature = useAdminFeature('account-suspension');
  const canRoleFeature = useAdminFeature('role-management');

  const permReq = {
    read: permissions.read || permissionKeys.readUsers,
    write: permissions.write || permissionKeys.writeUsers,
    roles: permissions.roles || permissionKeys.writeRoles,
    revokeSessions: permissions.revokeSessions || permissionKeys.revokeSessions,
  };

  const { users, total, query, setQuery, loading, error, reload } = useAdminUsers();
  const { roles: catalogRoles } = useAdminRoles();

  const [actionMsg, setActionMsg] = useState(null);
  const [actionErr, setActionErr] = useState(null);
  const [confirmState, setConfirmState] = useState({ open: false, type: null, user: null });
  const [confirmLoading, setConfirmLoading] = useState(false);

  const [roleDialog, setRoleDialog] = useState({ open: false, user: null, selected: [], saving: false, err: null });
  const [verifyDialog, setVerifyDialog] = useState({
    open: false,
    user: null,
    emailVerified: false,
    phoneVerified: false,
    saving: false,
    err: null,
  });

  const allowedActions = new Set(actions);
  const confirmCfg = { ...adminConfig.confirmations, ...confirmations };

  const defaultFilters = useMemo(
    () => [
      {
        key: 'status',
        label: 'Status',
        options: [
          { value: 'active', label: 'Active' },
          { value: 'pending_approval', label: 'Pending Approval' },
          { value: 'pending_verification', label: 'Pending Verification' },
          { value: 'locked', label: 'Locked' },
          { value: 'suspended', label: 'Suspended' },
          { value: 'deactivated', label: 'Deactivated' },
        ],
      },
      {
        key: 'verified',
        label: 'Verification',
        options: [
          { value: 'true', label: 'Email Verified' },
          { value: 'false', label: 'Unverified' },
        ],
      },
      ...(catalogRoles.length > 0
        ? [
            {
              key: 'roleSlug',
              label: 'Role',
              options: catalogRoles.map((r) => ({ value: r.slug, label: r.name || r.slug })),
            },
          ]
        : []),
    ],
    [catalogRoles],
  );

  const runDirectAction = async (type, user, reason = null) => {
    setActionErr(null);
    setActionMsg(null);
    try {
      if (type === 'approve') await services.approveUser(user.id);
      else if (type === 'activate') await services.activateUser(user.id);
      else if (type === 'suspend') await services.suspendUser(user.id, reason || 'Suspended by administrator');
      else if (type === 'deactivate') await services.deactivateUser(user.id);
      else if (type === 'revokeSessions') await services.revokeUserSessions(user.id);

      setActionMsg(`Action "${type}" completed for ${user.email || user.username || user.id}.`);
      await reload();
      onActionSuccess?.(type, user);
    } catch (err) {
      setActionErr(err?.message || `Failed to run ${type}.`);
    }
  };

  const triggerAction = (type, user) => {
    if (confirmCfg[type] === false) {
      runDirectAction(type, user);
      return;
    }
    setActionErr(null);
    setConfirmState({ open: true, type, user });
  };

  const renderUserActions = (u) => (
    <div className={styles.actionsRow}>
      {allowedActions.has('approve') && canApproveFeature && hasPermission(permReq.write) && u.accountStatus === 'pending_approval' ? (
        <button type="button" className={styles.ghostBtn} onClick={() => triggerAction('approve', u)}>
          Approve
        </button>
      ) : null}
      {allowedActions.has('suspend') && canSuspendFeature && hasPermission(permReq.write) && u.accountStatus === 'active' ? (
        <button type="button" className={`${styles.ghostBtn} ${styles.ghostDangerBtn}`} onClick={() => triggerAction('suspend', u)}>
          Suspend
        </button>
      ) : null}
      {allowedActions.has('activate') && canSuspendFeature && hasPermission(permReq.write) && (u.accountStatus === 'suspended' || u.accountStatus === 'locked' || u.accountStatus === 'deactivated') ? (
        <button type="button" className={styles.ghostBtn} onClick={() => triggerAction('activate', u)}>
          Activate
        </button>
      ) : null}
      {allowedActions.has('verify') && hasPermission(permReq.write) ? (
        <button
          type="button"
          className={styles.ghostBtn}
          onClick={() =>
            setVerifyDialog({
              open: true,
              user: u,
              emailVerified: Boolean(u.emailVerified),
              phoneVerified: Boolean(u.phoneVerified),
              saving: false,
              err: null,
            })
          }
        >
          Verify
        </button>
      ) : null}
      {allowedActions.has('assignRoles') && canRoleFeature && hasPermission(permReq.roles) ? (
        <button
          type="button"
          className={styles.ghostBtn}
          onClick={() =>
            setRoleDialog({
              open: true,
              user: u,
              selected: [...(u.roles || [])],
              saving: false,
              err: null,
            })
          }
        >
          Roles
        </button>
      ) : null}
      {allowedActions.has('revokeSessions') && hasPermission(permReq.revokeSessions) ? (
        <button type="button" className={styles.ghostBtn} onClick={() => triggerAction('revokeSessions', u)}>
          Revoke sessions
        </button>
      ) : null}
      {allowedActions.has('deactivate') && hasPermission(permReq.write) && u.accountStatus !== 'deactivated' ? (
        <button type="button" className={`${styles.ghostBtn} ${styles.ghostDangerBtn}`} onClick={() => triggerAction('deactivate', u)}>
          Deactivate
        </button>
      ) : null}
    </div>
  );

  const defaultColumns = [
    {
      key: 'user',
      label: 'User',
      sortable: true,
      sortKey: 'email',
      render: (u) => (
        <div>
          <div style={{ fontWeight: 600 }}>{u.fullName || u.username || u.email || u.id}</div>
          <div className={styles.mutedText}>{u.email || u.phoneNumber || u.id}</div>
        </div>
      ),
    },
    {
      key: 'roles',
      label: 'Roles',
      render: (u) => (
        <div className={styles.actionsRow}>
          {(u.roles || []).length > 0 ? (
            u.roles.map((r) => (
              <span key={r} className={`${styles.badge} ${styles.badgeInfo}`}>
                {r}
              </span>
            ))
          ) : (
            <span className={styles.mutedText}>none</span>
          )}
        </div>
      ),
    },
    {
      key: 'verification',
      label: 'Verification',
      render: (u) => (
        <div className={styles.actionsRow}>
          <AdminStatusBadge
            status={u.emailVerified ? 'verified' : 'unverified'}
            statusConfig={statusConfig}
          />
          {u.phoneNumber ? (
            <span className={styles.mutedText}>Phone: {u.phoneVerified ? 'Yes' : 'No'}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'accountStatus',
      label: 'Status',
      sortable: true,
      sortKey: 'status',
      render: (u) => <AdminStatusBadge status={u.accountStatus} statusConfig={statusConfig} />,
    },
    {
      key: 'mfaEnabled',
      label: 'MFA',
      render: (u) => (u.mfaEnabled ? 'Enabled' : 'Off'),
    },
    {
      key: 'created_at',
      label: 'Created',
      sortable: true,
      sortKey: 'created_at',
      render: (u) => (u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: renderUserActions,
    },
  ];

  const resolvedColumns = customColumns || defaultColumns;
  const resolvedFilters = customFilters !== null ? customFilters : defaultFilters;

  const confirmCopyMap = {
    approve: { title: 'Approve user account', message: 'Approve this pending registration and mark account active?', tone: 'primary', requireReason: null },
    activate: { title: 'Activate user account', message: 'Restore this user account to active status?', tone: 'primary', requireReason: null },
    suspend: { title: 'Suspend user account', message: 'Suspend this user and immediately revoke all active sessions.', tone: 'danger', requireReason: true },
    deactivate: { title: 'Deactivate user account', message: 'Deactivate this account and revoke active sessions?', tone: 'danger', requireReason: null },
    revokeSessions: { title: 'Revoke all sessions', message: 'Force-sign out this user across all active browsers and devices?', tone: 'danger', requireReason: null },
  };
  const activeCopy = confirmCopyMap[confirmState.type] || {};

  if (!enabled) return null;

  return (
    <AdminGuard featureId="admin-user-management" requiredPermissions={[permReq.read]}>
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

        {actionMsg ? <div className={styles.alertSuccess}>{actionMsg}</div> : null}
        <AdminErrorState message={actionErr} />

        <AdminDataTable
          columns={resolvedColumns}
          rows={users}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
          searchValue={query.search}
          onSearchChange={(val) => setQuery((q) => ({ ...q, search: val, page: 1 }))}
          filters={resolvedFilters}
          filterValues={{ status: query.status, verified: query.verified, roleSlug: query.roleSlug }}
          onFilterChange={(k, v) => setQuery((q) => ({ ...q, [k]: v, page: 1 }))}
          sortable={sortable}
          sortBy={query.sortBy}
          sortDir={query.sortDir}
          onSortChange={(sortBy, sortDir) => setQuery((q) => ({ ...q, sortBy, sortDir }))}
          pagination={pagination}
          page={query.page}
          pageSize={query.pageSize}
          pageSizeOptions={pageSizeOptions}
          total={total}
          onPageChange={(page) => setQuery((q) => ({ ...q, page }))}
          onPageSizeChange={(pageSize) => setQuery((q) => ({ ...q, pageSize, page: 1 }))}
          loading={loading}
          error={error}
          onRetry={() => reload()}
          renderLoading={renderLoading}
          renderError={renderError}
        />

        <AdminConfirmDialog
          open={confirmState.open}
          title={activeCopy.title}
          message={activeCopy.message}
          tone={activeCopy.tone}
          requireReason={activeCopy.requireReason}
          loading={confirmLoading}
          onCancel={() => setConfirmState({ open: false, type: null, user: null })}
          onConfirm={async (reason) => {
            setConfirmLoading(true);
            try {
              await runDirectAction(confirmState.type, confirmState.user, reason);
              setConfirmState({ open: false, type: null, user: null });
            } finally {
              setConfirmLoading(false);
            }
          }}
        />

        <AdminModal
          open={roleDialog.open}
          title="Assign User Roles"
          subtitle={roleDialog.user?.email || roleDialog.user?.username}
          onClose={() => setRoleDialog((d) => ({ ...d, open: false }))}
          footer={
            <>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setRoleDialog((d) => ({ ...d, open: false }))}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={roleDialog.saving}
                onClick={async () => {
                  setRoleDialog((d) => ({ ...d, saving: true, err: null }));
                  try {
                    await services.assignUserRoles(roleDialog.user.id, roleDialog.selected);
                    setRoleDialog({ open: false, user: null, selected: [], saving: false, err: null });
                    setActionMsg('User roles updated.');
                    await reload();
                  } catch (err) {
                    setRoleDialog((d) => ({ ...d, saving: false, err: err?.message || 'Failed to update roles.' }));
                  }
                }}
              >
                Save roles
              </button>
            </>
          }
        >
          {roleDialog.err ? <div className={styles.alertError}>{roleDialog.err}</div> : null}
          <div className={styles.chipGrid}>
            {catalogRoles.map((role) => {
              const checked = roleDialog.selected.includes(role.slug);
              return (
                <label key={role.id || role.slug} className={styles.checkboxRow}>
                  <input
                    type="checkbox"
                    className={styles.checkbox}
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...roleDialog.selected, role.slug]
                        : roleDialog.selected.filter((s) => s !== role.slug);
                      setRoleDialog((d) => ({ ...d, selected: next }));
                    }}
                  />
                  <span>
                    <strong>{role.name}</strong> <span className={styles.mutedText}>({role.slug})</span>
                  </span>
                </label>
              );
            })}
          </div>
        </AdminModal>

        <AdminModal
          open={verifyDialog.open}
          title="Manage Verification Status"
          subtitle={verifyDialog.user?.email || verifyDialog.user?.phoneNumber || verifyDialog.user?.id}
          onClose={() => setVerifyDialog((d) => ({ ...d, open: false }))}
          footer={
            <>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setVerifyDialog((d) => ({ ...d, open: false }))}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={verifyDialog.saving}
                onClick={async () => {
                  setVerifyDialog((d) => ({ ...d, saving: true, err: null }));
                  try {
                    await services.updateVerificationStatus(verifyDialog.user.id, {
                      ...(verifyDialog.user?.email ? { emailVerified: verifyDialog.emailVerified } : {}),
                      ...(verifyDialog.user?.phoneNumber ? { phoneVerified: verifyDialog.phoneVerified } : {}),
                    });
                    setVerifyDialog((d) => ({ ...d, open: false, saving: false }));
                    setActionMsg('Verification status updated.');
                    await reload();
                  } catch (err) {
                    setVerifyDialog((d) => ({
                      ...d,
                      saving: false,
                      err: err?.message || 'Failed to update verification status.',
                    }));
                  }
                }}
              >
                Save verification
              </button>
            </>
          }
        >
          {verifyDialog.err ? <div className={styles.alertError}>{verifyDialog.err}</div> : null}
          {verifyDialog.user?.email ? (
            <label className={styles.checkboxRow}>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={verifyDialog.emailVerified}
                onChange={(e) => setVerifyDialog((d) => ({ ...d, emailVerified: e.target.checked }))}
              />
              <span>Email verified ({verifyDialog.user.email})</span>
            </label>
          ) : null}
          {verifyDialog.user?.phoneNumber ? (
            <label className={styles.checkboxRow}>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={verifyDialog.phoneVerified}
                onChange={(e) => setVerifyDialog((d) => ({ ...d, phoneVerified: e.target.checked }))}
              />
              <span>Phone verified ({verifyDialog.user.phoneNumber})</span>
            </label>
          ) : null}
        </AdminModal>
      </section>
    </AdminGuard>
  );
}
