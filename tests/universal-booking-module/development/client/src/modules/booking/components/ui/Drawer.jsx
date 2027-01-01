'use client';

import React, { useId, useRef } from 'react';
import { X } from 'lucide-react';
import common from '../../styles/common.module.css';
import { OverlayPortal, useOverlayLayer } from './OverlayPortal.jsx';

/**
 * Reusable right-side slide-over Drawer panel rendered in a document.body portal
 * with monotonic z-index stacking, focus trapping, scroll lock refcounting,
 * and top-of-stack Escape dismissal.
 */
export function Drawer({
  open,
  onClose,
  title,
  subtitle = null,
  size = 'md',
  footer = null,
  headerActions = null,
  closeDisabled = false,
  children,
}) {
  const titleId = useId();
  const panelRef = useRef(null);

  const { zIndex } = useOverlayLayer({
    open,
    onEscape: closeDisabled ? null : onClose,
    lockScroll: true,
    containerRef: panelRef,
  });

  if (!open) return null;

  return (
    <OverlayPortal open={open}>
      <div
        className={common.drawerBackdrop}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        style={{ zIndex }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !closeDisabled && onClose) onClose();
        }}
      >
        <div
          ref={panelRef}
          tabIndex={-1}
          className={`${common.drawerPanel}${size === 'lg' ? ` ${common.drawerPanelLg}` : ''}`}
          style={{ outline: 'none' }}
        >
          <div className={common.modalHeader}>
            <div style={{ minWidth: 0, flex: '1 1 auto' }}>
              <h3
                id={titleId}
                className={common.title}
                style={{ fontSize: '1.125rem', margin: 0, lineHeight: 1.3 }}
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
                onClick={onClose}
                disabled={closeDisabled}
                aria-label="Close panel"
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
  );
}
