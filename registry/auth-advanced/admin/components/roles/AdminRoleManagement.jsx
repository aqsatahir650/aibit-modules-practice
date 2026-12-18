import React, { useMemo, useState } from 'react';
import { z } from 'zod';
import styles from '../../styles/admin.module.css';
import { useAuthAdminContext } from '../../context/AdminAuthContext.jsx';
import {
  useAdminFeature,
  useAdminPermissions,
  useAdminPermissionsCatalog,
  useAdminRoles,
} from '../../hooks/index.js';
import {
  AdminDataTable,
  AdminErrorState,
  AdminGuard,
  AdminModal,
  AdminStatusBadge,
} from '../ui/AdminPrimitives.jsx';

const DefaultRoleSchema = z.object({
  slug: z.string().trim().min(2, 'Slug must be at least 2 characters').regex(/^[a-z0-9_:-]+$/, 'Use lowercase letters, numbers, "_", "-", or ":"'),
  name: z.string().trim().min(2, 'Role name is required'),
  description: z.string().trim().max(255).optional(),
  isAdmin: z.boolean().optional(),
});

export function AdminRoleManagement({
  title = 'Role Management',
  subtitle = 'Define RBAC roles and configure assigned permission sets.',
  columns: customColumns = null,
  searchable = true,
  pagination = true,
  pageSize: defaultPageSize = 10,
  fields = {},
  validationSchema = DefaultRoleSchema,
  actions = ['create', 'editPermissions'],
  permissions: permOverrides = {},
  renderLoading = null,
  renderError = null,
}) {
  const { services } = useAuthAdminContext();
  const { hasPermission, permissionKeys } = useAdminPermissions();
  const enabled = useAdminFeature('role-management');
  const permMgmtEnabled = useAdminFeature('permission-management');

  const permReq = {
    read: permOverrides.read || permissionKeys.readRoles,
    write: permOverrides.write || permissionKeys.writeRoles,
    writePerms: permOverrides.writePerms || permissionKeys.writePermissions,
  };

  const { roles, loading, error, reload } = useAdminRoles();
  const { permissions: catalogPerms } = useAdminPermissionsCatalog();

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [formValues, setFormValues] = useState({ slug: '', name: '', description: '', isAdmin: false });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitErr, setSubmitErr] = useState(null);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [editModal, setEditModal] = useState({ open: false, role: null, selected: [], saving: false, err: null });

  const allowedActions = new Set(actions);

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return roles;
    return roles.filter(
      (r) =>
        r.slug?.toLowerCase().includes(q) ||
        r.name?.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q),
    );
  }, [roles, search]);

  const pagedRoles = useMemo(() => {
    if (!pagination) return filteredRoles;
    const start = (page - 1) * pageSize;
    return filteredRoles.slice(start, start + pageSize);
  }, [filteredRoles, pagination, page, pageSize]);

  if (!enabled) return null;

  const handleCreateRole = async (e) => {
    e.preventDefault();
    setFieldErrors({});
    setSubmitErr(null);
    setSubmitSuccess(null);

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
      await services.createRole(parsed.data);
      setFormValues({ slug: '', name: '', description: '', isAdmin: false });
      setSubmitSuccess(`Role "${parsed.data.slug}" created.`);
      await reload();
    } catch (err) {
      setSubmitErr(err?.message || 'Failed to create role.');
    } finally {
      setSubmitting(false);
    }
  };

  const defaultColumns = [
    { key: 'slug', label: 'Slug', render: (r) => <span className={styles.mono}>{r.slug}</span> },
    { key: 'name', label: 'Role Name' },
    {
      key: 'is_admin',
      label: 'Scope',
      render: (r) => (
        <AdminStatusBadge
          status={r.is_admin ? 'warning' : 'info'}
          statusConfig={{
            warning: { label: 'Admin Role', tone: 'warning' },
            info: { label: 'Standard', tone: 'info' },
          }}
        />
      ),
    },
    {
      key: 'permissions',
      label: 'Permissions',
      render: (r) => (
        <span className={styles.mutedText}>
          {(r.permissions || []).length > 0
            ? r.permissions.map((p) => p.keyName).join(', ')
            : 'None assigned'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (r) =>
        allowedActions.has('editPermissions') && permMgmtEnabled && hasPermission(permReq.writePerms) ? (
          <button
            type="button"
            className={styles.ghostBtn}
            onClick={() =>
              setEditModal({
                open: true,
                role: r,
                selected: (r.permissions || []).map((p) => p.keyName),
                saving: false,
                err: null,
              })
            }
          >
            Edit permissions
          </button>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <AdminGuard featureId="role-management" requiredPermissions={[permReq.read]}>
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

        {submitSuccess ? <div className={styles.alertSuccess}>{submitSuccess}</div> : null}
        <AdminErrorState message={submitErr} />

        {allowedActions.has('create') && hasPermission(permReq.write) ? (
          <form onSubmit={handleCreateRole} className={styles.formGrid} noValidate>
            {fields.slug?.hidden ? null : (
              <div className={styles.fieldGroup}>
                <label className={styles.label}>
                  {fields.slug?.label || 'Role slug'}
                  <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  className={`${styles.input} ${fieldErrors.slug ? styles.inputError : ''}`}
                  placeholder={fields.slug?.placeholder || 'support_agent'}
                  value={formValues.slug}
                  onChange={(e) => setFormValues((v) => ({ ...v, slug: e.target.value }))}
                />
                {fieldErrors.slug ? <p className={styles.fieldError}>{fieldErrors.slug}</p> : null}
              </div>
            )}

            {fields.name?.hidden ? null : (
              <div className={styles.fieldGroup}>
                <label className={styles.label}>
                  {fields.name?.label || 'Display name'}
                  <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  className={`${styles.input} ${fieldErrors.name ? styles.inputError : ''}`}
                  placeholder={fields.name?.placeholder || 'Support Agent'}
                  value={formValues.name}
                  onChange={(e) => setFormValues((v) => ({ ...v, name: e.target.value }))}
                />
                {fieldErrors.name ? <p className={styles.fieldError}>{fieldErrors.name}</p> : null}
              </div>
            )}

            {fields.description?.hidden ? null : (
              <div className={styles.fieldGroup}>
                <label className={styles.label}>{fields.description?.label || 'Description'}</label>
                <input
                  className={styles.input}
                  placeholder={fields.description?.placeholder || 'Optional role summary'}
                  value={formValues.description}
                  onChange={(e) => setFormValues((v) => ({ ...v, description: e.target.value }))}
                />
              </div>
            )}

            <div className={styles.fieldGroup} style={{ justifyContent: 'flex-end' }}>
              <label className={styles.checkboxRow} style={{ marginBottom: 4 }}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={formValues.isAdmin}
                  onChange={(e) => setFormValues((v) => ({ ...v, isAdmin: e.target.checked }))}
                />
                <span>{fields.isAdmin?.label || 'Administrative privilege role'}</span>
              </label>
              <button type="submit" className={styles.primaryBtn} disabled={submitting}>
                {submitting ? 'Creating...' : 'Create role'}
              </button>
            </div>
          </form>
        ) : null}

        <AdminDataTable
          columns={customColumns || defaultColumns}
          rows={pagedRoles}
          searchable={searchable}
          searchPlaceholder="Filter roles by slug or name..."
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          sortable={false}
          pagination={pagination}
          page={page}
          pageSize={pageSize}
          total={filteredRoles.length}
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

        <AdminModal
          open={editModal.open}
          title={`Permissions for ${editModal.role?.name || ''}`}
          subtitle={editModal.role?.slug}
          onClose={() => setEditModal((m) => ({ ...m, open: false }))}
          footer={
            <>
              <button type="button" className={styles.secondaryBtn} onClick={() => setEditModal((m) => ({ ...m, open: false }))}>
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={editModal.saving}
                onClick={async () => {
                  setEditModal((m) => ({ ...m, saving: true, err: null }));
                  try {
                    await services.setRolePermissions(editModal.role.id, editModal.selected);
                    setEditModal({ open: false, role: null, selected: [], saving: false, err: null });
                    setSubmitSuccess('Role permissions updated.');
                    await reload();
                  } catch (err) {
                    setEditModal((m) => ({ ...m, saving: false, err: err?.message || 'Failed to save permissions.' }));
                  }
                }}
              >
                Save permissions
              </button>
            </>
          }
        >
          {editModal.err ? <div className={styles.alertError}>{editModal.err}</div> : null}
          <div className={styles.chipGrid}>
            {catalogPerms.map((p) => {
              const checked = editModal.selected.includes(p.key_name);
              return (
                <label key={p.id || p.key_name} className={styles.checkboxRow}>
                  <input
                    type="checkbox"
                    className={styles.checkbox}
                    checked={checked}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...editModal.selected, p.key_name]
                        : editModal.selected.filter((k) => k !== p.key_name);
                      setEditModal((m) => ({ ...m, selected: next }));
                    }}
                  />
                  <span>
                    <span className={styles.mono}>{p.key_name}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </AdminModal>
      </section>
    </AdminGuard>
  );
}
