import React, { useState } from 'react';
import styles from '../../styles/admin.module.css';
import {
  useAdminAuditLogs,
  useAdminFeature,
  useAdminPermissions,
} from '../../hooks/index.js';
import {
  AdminDataTable,
  AdminGuard,
  AdminModal,
  AdminStatusBadge,
} from '../ui/AdminPrimitives.jsx';

export function AdminAuditLogViewer({
  title = 'Security Audit Logs',
  subtitle = 'Review authentication events, administrative actions, and tenant-scoped security history.',
  columns: customColumns = null,
  searchable = true,
  searchPlaceholder = 'Search event type, IP, or user ID...',
  filters: customFilters = null,
  sortable = true,
  pagination = true,
  pageSizeOptions = [10, 20, 50],
  permissions: permOverrides = {},
  statusConfig = null,
  renderLoading = null,
  renderError = null,
}) {
  const { permissionKeys } = useAdminPermissions();
  const enabled = useAdminFeature('security-audit-logs');
  const permReq = permOverrides.read || permissionKeys.readAuditLogs;

  const { logs, total, query, setQuery, loading, error, reload } = useAdminAuditLogs();
  const [detailLog, setDetailLog] = useState(null);

  if (!enabled) return null;

  const defaultColumns = [
    { key: 'event_type', label: 'Event', render: (row) => <span className={styles.mono}>{row.event_type}</span> },
    {
      key: 'severity',
      label: 'Severity',
      render: (row) => <AdminStatusBadge status={row.severity || 'info'} statusConfig={statusConfig} />,
    },
    { key: 'user_id', label: 'User ID', render: (row) => <span className={styles.mono}>{row.user_id || '—'}</span> },
    { key: 'actor_id', label: 'Actor ID', render: (row) => <span className={styles.mono}>{row.actor_id || '—'}</span> },
    { key: 'ip_address', label: 'IP Prefix', render: (row) => <span className={styles.mono}>{row.ip_address || '—'}</span> },
    {
      key: 'created_at',
      label: 'Timestamp',
      sortable: true,
      sortKey: 'created_at',
      render: (row) => (row.created_at ? new Date(row.created_at).toLocaleString() : '—'),
    },
    {
      key: 'details',
      label: 'Metadata',
      render: (row) => (
        <button type="button" className={styles.ghostBtn} onClick={() => setDetailLog(row)}>
          Inspect
        </button>
      ),
    },
  ];

  const defaultFilters = [
    {
      key: 'severity',
      label: 'Severity',
      options: [
        { value: 'info', label: 'Info' },
        { value: 'warning', label: 'Warning' },
        { value: 'critical', label: 'Critical' },
      ],
    },
  ];

  return (
    <AdminGuard featureId="security-audit-logs" requiredPermissions={[permReq]}>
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

        <AdminDataTable
          columns={customColumns || defaultColumns}
          rows={logs}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
          searchValue={query.search}
          onSearchChange={(val) => setQuery((q) => ({ ...q, search: val, page: 1 }))}
          filters={customFilters !== null ? customFilters : defaultFilters}
          filterValues={{ severity: query.severity }}
          onFilterChange={(k, val) => setQuery((q) => ({ ...q, [k]: val, page: 1 }))}
          sortable={sortable}
          sortBy="created_at"
          sortDir={query.sortDir}
          onSortChange={(_k, dir) => setQuery((q) => ({ ...q, sortDir: dir }))}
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

        <AdminModal
          open={Boolean(detailLog)}
          title={detailLog?.event_type || 'Audit Event Details'}
          subtitle={detailLog?.created_at ? new Date(detailLog.created_at).toLocaleString() : undefined}
          onClose={() => setDetailLog(null)}
        >
          <pre className={styles.preBox}>
            {detailLog
              ? JSON.stringify(
                  {
                    id: detailLog.id,
                    eventType: detailLog.event_type,
                    severity: detailLog.severity,
                    userId: detailLog.user_id,
                    actorId: detailLog.actor_id,
                    tenantId: detailLog.tenant_id,
                    ipAddress: detailLog.ip_address,
                    userAgent: detailLog.user_agent,
                    metadata: detailLog.metadata,
                  },
                  null,
                  2,
                )
              : ''}
          </pre>
        </AdminModal>
      </section>
    </AdminGuard>
  );
}
