'use client';

import React, { useEffect, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import common from '../../styles/common.module.css';
import { OverlayPortal } from './OverlayPortal.jsx';

/**
 * Overflow dropdown menu positioned in fixed viewport coordinates
 * and rendered in a portal so table overflow containers and drawers never clip row actions.
 */
export function ActionMenu({ items = [], ariaLabel = 'More actions' }) {
  const visibleItems = items.filter(Boolean);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target) &&
        btnRef.current &&
        !btnRef.current.contains(e.target)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    const onScrollOrResize = () => setOpen(false);
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const toggle = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuWidth = 200;
      const estimatedHeight = Math.min(320, visibleItems.length * 38 + 12);
      const top =
        rect.bottom + estimatedHeight > window.innerHeight - 8
          ? Math.max(8, rect.top - estimatedHeight - 4)
          : rect.bottom + 4;
      const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
      setCoords({ top, left });
    }
    setOpen((v) => !v);
  };

  const menuEl = open ? (
    <div
      ref={menuRef}
      role="menu"
      style={{
        position: 'fixed',
        top: coords.top,
        left: coords.left,
        width: 200,
        zIndex: 2000,
        background: 'var(--ub-surface)',
        border: '1px solid var(--ub-border-strong)',
        borderRadius: 'var(--ub-radius-md)',
        boxShadow: 'var(--ub-shadow-md)',
        padding: 6,
        display: 'flex',
        flexDirection: 'column',
        gap: 2,
      }}
    >
      {visibleItems.map((item, idx) => (
            <button
              key={`${item.label}-${idx}`}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false);
                item.onClick?.();
              }}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '8px 10px',
                borderRadius: 'var(--ub-radius-sm)',
                border: 'none',
                background: 'transparent',
                color: item.destructive ? 'var(--ub-danger)' : 'var(--ub-text)',
                fontSize: '0.8125rem',
                fontWeight: item.destructive ? 600 : 500,
                cursor: item.disabled ? 'not-allowed' : 'pointer',
                opacity: item.disabled ? 0.45 : 1,
                whiteSpace: 'nowrap',
              }}
              onMouseEnter={(e) => {
                if (!item.disabled) e.currentTarget.style.background = 'var(--ub-surface-subtle)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'transparent';
              }}
            >
              {item.label}
            </button>
      ))}
    </div>
  ) : null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={common.btnGhost}
        style={{ minHeight: 34, padding: '6px 8px' }}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <MoreVertical size={16} />
      </button>
      {menuEl && <OverlayPortal open={open}>{menuEl}</OverlayPortal>}
    </>
  );
}
