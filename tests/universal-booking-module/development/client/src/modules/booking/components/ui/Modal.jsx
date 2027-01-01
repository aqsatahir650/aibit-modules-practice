'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import common from '../../styles/common.module.css';
import { ConfirmDialog } from './ConfirmDialog.jsx';
import { OverlayPortal, useOverlayLayer } from './OverlayPortal.jsx';

const SIZE_MAP = {
  sm: common.modalSm,
  md: common.modalMd,
  lg: common.modalLg,
  xl: common.modalXl,
};

/**
 * Reusable accessible modal dialog rendered in a document.body portal with
 * monotonic z-index stacking, focus trapping, scroll lock refcounting,
 * Escape handling, and optional unsaved-changes guard.
 */
export function Modal({
  open,
  onClose,
  title,
  subtitle = null,
  size = 'md',
  isDirty = false,
  dirtyTitle = 'Discard unsaved changes?',
  dirtyMessage = 'You have unsaved changes in this form. If you close now, those changes will be lost.',
  footer = null,
  headerActions = null,
  closeDisabled = false,
  children,
}) {
  const titleId = useId();
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const dialogRef = useRef(null);

  const requestClose = useCallback(() => {
    if (closeDisabled) return;
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    if (onClose) onClose();
  }, [closeDisabled, isDirty, onClose]);

  useEffect(() => {
    if (!open) setConfirmDiscardOpen(false);
  }, [open]);

  const { zIndex } = useOverlayLayer({
    open,
    onEscape: confirmDiscardOpen ? null : requestClose,
    lockScroll: true,
    containerRef: dialogRef,
  });

  if (!open) return null;

  const sizeClass = SIZE_MAP[size] || common.modalMd;

  return (
    <>
      <OverlayPortal open={open}>
        <div
          className={common.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          style={{ zIndex }}
          onClick={(e) => {
            if (e.target === e.currentTarget) requestClose();
          }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            className={`${common.modalDialog} ${sizeClass}`}
            style={{ outline: 'none' }}
          >
            <div className={common.modalHeader}>
              <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                <h3
                  id={titleId}
                  className={common.title}
                  style={{ fontSize: '1.15rem', margin: 0, lineHeight: 1.3 }}
                >
                  {title}
                </h3>
                {subtitle && (
                  <p
                    className={common.subtitle}
                    style={{ marginTop: 4, marginBottom: 0, fontSize: '0.84rem' }}
                  >
                    {subtitle}
                  </p>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {headerActions}
                <button
                  type="button"
                  className={common.btnGhost}
                  onClick={requestClose}
                  disabled={closeDisabled}
                  aria-label="Close dialog"
                  style={{ padding: 6, minHeight: 34, minWidth: 34 }}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className={common.modalBody}>{children}</div>

            {footer && <div className={common.modalFooter}>{footer}</div>}
          </div>
        </div>
      </OverlayPortal>

      <ConfirmDialog
        open={confirmDiscardOpen}
        title={dirtyTitle}
        message={dirtyMessage}
        tone="warning"
        confirmLabel="Discard Changes"
        cancelLabel="Keep Editing"
        onCancel={() => setConfirmDiscardOpen(false)}
        onConfirm={() => {
          setConfirmDiscardOpen(false);
          if (onClose) onClose();
        }}
      />
    </>
  );
}
