import React, { useMemo, useState } from 'react';
import { z } from 'zod';
import styles from '../../styles/admin.module.css';
import { useAuthAdminContext } from '../../context/AdminAuthContext.jsx';
import {
  useAdminFeature,
  useAdminPermissions,
  useAdminPermissionsCatalog,
} from '../../hooks/index.js';
import { AdminDataTable, AdminErrorState, AdminGuard } from '../ui/AdminPrimitives.jsx';

const DefaultPermissionSchema = z.object({
  keyName: z.string().trim().min(3, 'Permission key must be at least 3 characters').regex(/^[a-z0-9_:-]+$/, 'Use lowercase segments separated by ":"'),
  name: z.string().trim().min(2, 'Display name is required'),
  category: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(255).optional(),
});

export function AdminPermissionManagement({
  title = 'Permission Management',
  subtitle = 'Inspect system capabilities and define custom fine-grained permissions.',
  columns: customColumns = null,
  searchable = true,
  pagination = true,
  pageSize: defaultPageSize = 15,
  fields = {},
  validationSchema = DefaultPermissionSchema,
  actions = ['create'],
  permissions: permOverrides = {},
  renderLoading = null,
  renderError = null,
}) {
  const { services } = useAuthAdminContext();
  const { hasPermission, permissionKeys } = useAdminPermissions();
  const enabled = useAdminFeature('permission-management');

  const permReq = {
    read: permOverrides.read || permissionKeys.readPermissions,
    write: permOverrides.write || permissionKeys.writePermissions,
  };

  const { permissions: catalog, loading, error, reload } = useAdminPermissionsCatalog();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  const [formValues, setFormValues] = useState({ keyName: '', name: '', category: 'custom', description: '' });
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitErr, setSubmitErr] = useState(null);
  const [submitSuccess, setSubmitSuccess] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const categories = useMemo(
    () => Array.from(new Set(catalog.map((p) => p.category).filter(Boolean))).sort(),
    [catalog],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((p) => {
      if (categoryFilter && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.key_name?.toLowerCase().includes(q) ||
        p.name?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q)
      );
    });
  }, [catalog, search, categoryFilter]);

  const paged = useMemo(() => {
    if (!pagination) return filtered;
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, pagination, page, pageSize]);

  if (!enabled) return null;

  const handleCreate = async (e) => {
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
      await services.createPermission(parsed.data);
      setFormValues({ keyName: '', name: '', category: 'custom', description: '' });
      setSubmitSuccess(`Permission "${parsed.data.keyName}" created.`);
      await reload();
    } catch (err) {
      setSubmitErr(err?.message || 'Failed to create permission.');
    } finally {
      setSubmitting(false);
    }
  };

  const defaultColumns = [
    { key: 'key_name', label: 'Key', render: (p) => <span className={styles.mono}>{p.key_name}</span> },
    { key: 'name', label: 'Name' },
    { key: 'category', label: 'Category' },
    { key: 'description', label: 'Description' },
  ];

  return (
    <AdminGuard featureId="permission-management" requiredPermissions={[permReq.read]}>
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

        {actions.includes('create') && hasPermission(permReq.write) ? (
          <form onSubmit={handleCreate} className={styles.formGrid} noValidate>
            <div className={styles.fieldGroup}>
              <label className={styles.label}>
                {fields.keyName?.label || 'Permission key'}
                <span className={styles.requiredMark}>*</span>
              </label>
              <input
                className={`${styles.input} ${fieldErrors.keyName ? styles.inputError : ''}`}
                placeholder={fields.keyName?.placeholder || 'billing:invoices:read'}
                value={formValues.keyName}
                onChange={(e) => setFormValues((v) => ({ ...v, keyName: e.target.value }))}
              />
              {fieldErrors.keyName ? <p className={styles.fieldError}>{fieldErrors.keyName}</p> : null}
            </div>

            <div className={styles.fieldGroup}>
              <label className={styles.label}>
                {fields.name?.label || 'Display name'}
                <span className={styles.requiredMark}>*</span>
              </label>
              <input
                className={`${styles.input} ${fieldErrors.name ? styles.inputError : ''}`}
                placeholder={fields.name?.placeholder || 'Read Billing Invoices'}
                value={formValues.name}
                onChange={(e) => setFormValues((v) => ({ ...v, name: e.target.value }))}
              />
              {fieldErrors.name ? <p className={styles.fieldError}>{fieldErrors.name}</p> : null}
            </div>

            <div className={styles.fieldGroup}>
              <label className={styles.label}>{fields.category?.label || 'Category'}</label>
              <input
                className={styles.input}
                placeholder="custom"
                value={formValues.category}
                onChange={(e) => setFormValues((v) => ({ ...v, category: e.target.value }))}
              />
            </div>

            <div className={styles.fieldGroup} style={{ justifyContent: 'flex-end' }}>
              <button type="submit" className={styles.primaryBtn} disabled={submitting}>
                {submitting ? 'Adding...' : 'Add permission'}
              </button>
            </div>
          </form>
        ) : null}

        <AdminDataTable
          columns={customColumns || defaultColumns}
          rows={paged}
          searchable={searchable}
          searchPlaceholder="Filter permissions..."
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          filters={[
            {
              key: 'category',
              label: 'Category',
              options: categories.map((c) => ({ value: c, label: c })),
            },
          ]}
          filterValues={{ category: categoryFilter }}
          onFilterChange={(_k, val) => {
            setCategoryFilter(val);
            setPage(1);
          }}
          sortable={false}
          pagination={pagination}
          page={page}
          pageSize={pageSize}
          total={filtered.length}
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
      </section>
    </AdminGuard>
  );
}
