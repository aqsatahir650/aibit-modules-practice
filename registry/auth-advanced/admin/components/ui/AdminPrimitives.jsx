import React, { useEffect, useState } from 'react';
import styles from '../../styles/admin.module.css';
import { useAuthAdminContext } from '../../context/AdminAuthContext.jsx';
import { useAdminPermissions } from '../../hooks/index.js';

export function AdminLoadingState({ label = 'Loading administrative data...', renderLoading = null }) {
  if (typeof renderLoading === 'function') return renderLoading(label);
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, padding: '12px 0' }} role="status">
      <span className={styles.spinner} aria-hidden="true" />
      <span className={styles.mutedText}>{label}</span>
    </div>
  );
}

export function AdminErrorState({ message, onRetry = null, renderError = null }) {
  if (!message) return null;
  if (typeof renderError === 'function') return renderError({ message, onRetry });
  return (
    <div className={styles.alertError} role="alert">
      <span>{message}</span>
      {onRetry ? (
        <button type="button" className={styles.secondaryBtn} onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </div>
  );
}

export function AdminGuard({
  requiredPermissions = [],
  requiredRoles = [],
  featureId = null,
  fallback = null,
  children,
}) {
  const { isLoading, isAuthenticated, user, features, serverConfig } = useAuthAdminContext();
  const { hasAllPermissions } = useAdminPermissions();

  if (serverConfig?.admin?.enabled === false) {
    return fallback;
  }

  if (featureId && !features?.[featureId]) {
    return fallback;
  }

  if (isLoading) {
    return <AdminLoadingState label="Verifying administrative access..." />;
  }

  if (!isAuthenticated) {
    return (
      fallback || (
        <div className={styles.panel}>
          <div className={styles.alertError}>
            Sign in with an authorized administrator account to access this administrative module.
          </div>
        </div>
      )
    );
  }

  const userRoles = user?.roles || [];
  const roleOk = requiredRoles.length === 0 || requiredRoles.some((r) => userRoles.includes(r));
  const permOk = requiredPermissions.length === 0 || hasAllPermissions(requiredPermissions);

  if (!roleOk || !permOk) {
    return (
      fallback || (
        <div className={styles.panel}>
          <div className={styles.alertError}>
            Access denied. Missing required administrative permissions ({requiredPermissions.join(', ') || requiredRoles.join(', ')}).
          </div>
        </div>
      )
    );
  }

  return children;
}

export function AdminStatusBadge({ status, statusConfig = null }) {
  const { adminConfig } = useAuthAdminContext();
  const cfgMap = statusConfig || adminConfig.statusConfig || {};
  const entry = cfgMap[status] || { label: String(status || 'unknown').replaceAll('_', ' '), tone: 'neutral' };

  const toneClass =
    entry.tone === 'success'
      ? styles.badgeSuccess
      : entry.tone === 'warning'
        ? styles.badgeWarning
        : entry.tone === 'danger'
          ? styles.badgeDanger
          : entry.tone === 'info'
            ? styles.badgeInfo
            : styles.badgeNeutral;

  return <span className={`${styles.badge} ${toneClass}`}>{entry.label}</span>;
}

export function AdminModal({ open, title, subtitle = null, onClose, children, footer = null }) {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className={styles.modalCard}>
        <div className={styles.panelHeader}>
          <div>
            <h3 className={styles.panelTitle}>{title}</h3>
            {subtitle ? <p className={styles.panelSubtitle}>{subtitle}</p> : null}
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={onClose} aria-label="Close dialog">
            Close
          </button>
        </div>
        {children}
        {footer ? <div className={styles.modalFooter}>{footer}</div> : null}
      </div>
    </div>
  );
}

export function AdminConfirmDialog({
  open,
  title = 'Confirm action',
  message = 'Are you sure you want to proceed?',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary', // 'primary' | 'danger'
  requireReason = false,
  reasonLabel = 'Reason (optional)',
  reasonPlaceholder = 'Provide audit reason...',
  loading = false,
  error = null,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState('');
  const [validationErr, setValidationErr] = useState(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setValidationErr(null);
    }
  }, [open]);

  const handleConfirm = async () => {
    if (requireReason && !reason.trim()) {
      setValidationErr('A reason is required to complete this action.');
      return;
    }
    setValidationErr(null);
    await onConfirm?.(reason.trim() || null);
  };

  return (
    <AdminModal
      open={open}
      title={title}
      onClose={loading ? undefined : onCancel}
      footer={
        <>
          <button type="button" className={styles.secondaryBtn} disabled={loading} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={tone === 'danger' ? styles.dangerBtn : styles.primaryBtn}
            disabled={loading}
            onClick={handleConfirm}
          >
            {loading ? <span className={styles.spinner} /> : confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ margin: 0 }}>{message}</p>
      {requireReason !== null ? (
        <div className={styles.fieldGroup}>
          <label className={styles.label}>
            {reasonLabel}
            {requireReason ? <span className={styles.requiredMark}>*</span> : null}
          </label>
          <textarea
            className={styles.textarea}
            placeholder={reasonPlaceholder}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            disabled={loading}
          />
          {validationErr ? <p className={styles.fieldError}>{validationErr}</p> : null}
        </div>
      ) : null}
      {error ? <div className={styles.alertError}>{error}</div> : null}
    </AdminModal>
  );
}

/**
 * Reusable, headless-friendly configurable DataTable for admin resources.
 * Supports custom columns, search bar, select filters, column sorting, pagination, loading, error, and empty states.
 */
export function AdminDataTable({
  columns = [],
  rows = [],
  rowKey = (row) => row.id,
  searchable = true,
  searchPlaceholder = 'Search...',
  searchValue = '',
  onSearchChange = null,
  filters = [],
  filterValues = {},
  onFilterChange = null,
  sortable = true,
  sortBy = '',
  sortDir = 'desc',
  onSortChange = null,
  pagination = true,
  page = 1,
  pageSize = 15,
  pageSizeOptions = [10, 15, 25, 50],
  total = 0,
  onPageChange = null,
  onPageSizeChange = null,
  loading = false,
  error = null,
  onRetry = null,
  renderLoading = null,
  renderError = null,
  emptyMessage = 'No records found.',
  toolbarExtra = null,
}) {
  const visibleColumns = columns.filter((col) => col.visible !== false);
  const startIdx = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endIdx = Math.min(page * pageSize, total);
  const totalPages = Math.max(1, Math.ceil(total / Math.max(pageSize, 1)));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {(searchable || filters.length > 0 || toolbarExtra) ? (
        <div className={styles.toolbar}>
          {searchable ? (
            <div className={`${styles.fieldGroup} ${styles.toolbarGrow}`}>
              <label className={styles.label}>Search</label>
              <input
                type="search"
                className={styles.input}
                placeholder={searchPlaceholder}
                value={searchValue}
                onChange={(e) => onSearchChange?.(e.target.value)}
              />
            </div>
          ) : null}

          {filters.map((f) => (
            <div key={f.key} className={`${styles.fieldGroup} ${styles.toolbarItem}`}>
              <label className={styles.label}>{f.label}</label>
              <select
                className={styles.select}
                value={filterValues[f.key] ?? ''}
                onChange={(e) => onFilterChange?.(f.key, e.target.value)}
              >
                <option value="">{f.allLabel || `All ${f.label}`}</option>
                {(f.options || []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ))}

          {toolbarExtra}
        </div>
      ) : null}

      <AdminErrorState message={error} onRetry={onRetry} renderError={renderError} />

      {loading && rows.length === 0 ? (
        <AdminLoadingState label="Loading records..." renderLoading={renderLoading} />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                {visibleColumns.map((col) => {
                  const canSort = sortable && col.sortable;
                  const activeSort = sortBy === (col.sortKey || col.key);
                  return (
                    <th key={col.key} style={col.width ? { width: col.width } : undefined}>
                      {canSort ? (
                        <button
                          type="button"
                          className={styles.sortBtn}
                          onClick={() => {
                            const key = col.sortKey || col.key;
                            const nextDir = activeSort && sortDir === 'asc' ? 'desc' : 'asc';
                            onSortChange?.(key, nextDir);
                          }}
                        >
                          <span>{col.label}</span>
                          {activeSort ? <span>{sortDir === 'asc' ? '↑' : '↓'}</span> : null}
                        </button>
                      ) : (
                        col.label
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={rowKey(row)}>
                  {visibleColumns.map((col) => (
                    <td key={col.key}>
                      {col.render ? col.render(row) : row[col.key] ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length === 0 && !loading ? (
                <tr>
                  <td colSpan={Math.max(visibleColumns.length, 1)} style={{ textAlign: 'center' }} className={styles.mutedText}>
                    {emptyMessage}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      {pagination ? (
        <div className={styles.paginationRow}>
          <span>
            Showing {startIdx}–{endIdx} of {total}
          </span>
          <div className={styles.paginationControls}>
            {pageSizeOptions?.length > 0 && onPageSizeChange ? (
              <select
                aria-label="Rows per page"
                className={styles.select}
                style={{ width: 'auto', minHeight: 32 }}
                value={pageSize}
                onChange={(e) => onPageSizeChange(Number(e.target.value))}
              >
                {pageSizeOptions.map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
            ) : null}
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={page <= 1 || loading}
              onClick={() => onPageChange?.(page - 1)}
            >
              Previous
            </button>
            <span>
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={page >= totalPages || loading}
              onClick={() => onPageChange?.(page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
