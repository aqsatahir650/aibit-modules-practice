'use client';

import React, { useRef } from 'react';
import { AlertTriangle, CheckCircle2, Trash2, X } from 'lucide-react';
import common from '../../styles/common.module.css';
import { OverlayPortal, useOverlayLayer } from './OverlayPortal.jsx';

/**
 * Centralized, reusable confirmation dialog for destructive, financial,
 * irreversible, approval, and significant booking/admin status actions.
 *
 * Supports:
 * - tone: 'danger' | 'warning' | 'primary'
 * - affectedLabel / affectedCount
 * - consequences (string or array of strings)
 * - feeSummary: [{ label, value, highlight? }]
 * - skippedItems: [{ id?, label, reason }] (for bulk actions)
 * - Keyboard Escape dismissal (top-of-stack only), portal stacking,
 *   loading lock (prevents double submission), and responsive action buttons.
 */
export function ConfirmDialog({
  open,
  title,
  message,
  affectedLabel = null,
  affectedCount = null,
  consequences = null,
  feeSummary = null,
  skippedItems = null,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  tone = null, // 'danger' | 'warning' | 'primary'
  loading = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
  children,
}) {
  const effectiveTone = tone || (destructive ? 'danger' : 'primary');
  const dialogRef = useRef(null);

  const { zIndex } = useOverlayLayer({
    open,
    onEscape: loading ? null : onCancel,
    lockScroll: true,
    containerRef: dialogRef,
  });

  if (!open) return null;

  const iconBg =
    effectiveTone === 'danger'
      ? 'rgba(220, 38, 38, 0.12)'
      : effectiveTone === 'warning'
      ? 'rgba(217, 119, 6, 0.14)'
      : 'var(--ub-accent-soft, rgba(13, 148, 136, 0.12))';
  const iconColor =
    effectiveTone === 'danger'
      ? 'var(--ub-danger, #dc2626)'
      : effectiveTone === 'warning'
      ? 'var(--ub-warning, #b45309)'
      : 'var(--ub-accent, #0d9488)';

  const confirmStyle =
    effectiveTone === 'warning'
      ? { background: '#b45309', color: '#fff', borderColor: '#b45309' }
      : undefined;

  const consequenceList = Array.isArray(consequences)
    ? consequences.filter(Boolean)
    : consequences
    ? [consequences]
    : [];

  return (
    <OverlayPortal open={open}>
      <div
        className={common.modalBackdrop}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ub-confirm-title"
        aria-describedby={message ? 'ub-confirm-desc' : undefined}
        style={{ zIndex: Math.max(zIndex, 1050) }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !loading && onCancel) onCancel();
        }}
      >
        <div ref={dialogRef} tabIndex={-1} className={common.modalPanel} style={{ maxWidth: 500, width: '100%', outline: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 }}>
            <div
              aria-hidden="true"
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: iconBg,
                color: iconColor,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {effectiveTone === 'danger' ? (
                <Trash2 size={18} />
              ) : effectiveTone === 'warning' ? (
                <AlertTriangle size={18} />
              ) : (
                <CheckCircle2 size={18} />
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 id="ub-confirm-title" className={common.title} style={{ fontSize: '1.125rem', margin: 0 }}>
                {title}
              </h3>
              {(affectedLabel || affectedCount != null) && (
                <div style={{ fontSize: '0.8125rem', color: 'var(--ub-text-muted)', marginTop: 4, fontWeight: 500 }}>
                  {affectedLabel || `${affectedCount} record${Number(affectedCount) === 1 ? '' : 's'} selected`}
                </div>
              )}
            </div>
          </div>
          {onCancel && (
            <button
              type="button"
              className={common.btnGhost}
              onClick={onCancel}
              disabled={loading}
              aria-label="Close confirmation dialog"
              style={{ padding: 6, minHeight: 32 }}
            >
              <X size={16} />
            </button>
          )}
        </div>

        {message && (
          <p id="ub-confirm-desc" className={common.subtitle} style={{ marginTop: 12, marginBottom: 0, fontSize: '0.9rem', lineHeight: 1.5 }}>
            {message}
          </p>
        )}

        {consequenceList.length > 0 && (
          <ul
            style={{
              margin: '12px 0 0',
              padding: '10px 14px 10px 28px',
              background: 'var(--ub-surface-subtle)',
              borderRadius: 'var(--ub-radius-sm)',
              border: '1px solid var(--ub-border)',
              fontSize: '0.8125rem',
              color: 'var(--ub-text-muted)',
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            {consequenceList.map((c, idx) => (
              <li key={idx}>{c}</li>
            ))}
          </ul>
        )}

        {Array.isArray(feeSummary) && feeSummary.length > 0 && (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 'var(--ub-radius-sm)',
              border: '1px solid var(--ub-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              fontSize: '0.8125rem',
            }}
          >
            {feeSummary.map((row, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'baseline',
                  gap: 12,
                  fontWeight: row.highlight ? 600 : 400,
                  color: row.tone === 'danger' ? 'var(--ub-danger)' : row.tone === 'success' ? 'var(--ub-success)' : 'var(--ub-text)',
                }}
              >
                <span>{row.label}</span>
                <span className={common.mono}>{row.value}</span>
              </div>
            ))}
          </div>
        )}

        {Array.isArray(skippedItems) && skippedItems.length > 0 && (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 'var(--ub-radius-sm)',
              border: '1px solid rgba(217, 119, 6, 0.35)',
              background: 'rgba(217, 119, 6, 0.06)',
              fontSize: '0.8125rem',
            }}
          >
            <div style={{ fontWeight: 600, color: '#92400e', marginBottom: 4 }}>
              {skippedItems.length} record{skippedItems.length === 1 ? '' : 's'} cannot be updated and will be skipped:
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ub-text-muted)', maxHeight: 110, overflowY: 'auto' }}>
              {skippedItems.slice(0, 8).map((sk, idx) => (
                <li key={sk.id ?? idx}>
                  {sk.label}: {sk.reason}
                </li>
              ))}
              {skippedItems.length > 8 && <li>...and {skippedItems.length - 8} more</li>}
            </ul>
          </div>
        )}

        {children && <div style={{ marginTop: 14 }}>{children}</div>}

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 10,
            marginTop: 22,
          }}
        >
          <button
            type="button"
            className={common.btnSecondary}
            onClick={onCancel}
            disabled={loading}
            style={{ flex: '1 1 120px', maxWidth: 180 }}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={effectiveTone === 'danger' ? common.btnDanger : common.btnPrimary}
            style={{ ...confirmStyle, flex: '1 1 140px', maxWidth: 220 }}
            onClick={onConfirm}
            disabled={loading || confirmDisabled}
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
      </div>
    </OverlayPortal>
  );
}
