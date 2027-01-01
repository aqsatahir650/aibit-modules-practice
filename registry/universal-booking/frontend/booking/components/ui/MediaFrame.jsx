'use client';

import React, { useEffect, useState } from 'react';
import common from '../../styles/common.module.css';
import { initialsOf } from '../../utils/formatters.js';

export function MediaFrame({
  src,
  alt,
  fallbackLabel,
  height = 160,
  variant = 'media', // 'media' | 'avatar'
  objectPosition = null,
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const isAvatar = variant === 'avatar';

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={alt || fallbackLabel || 'Placeholder image'}
        style={{
          height,
          width: '100%',
          background: isAvatar ? 'var(--ub-accent-soft)' : 'var(--ub-surface-subtle)',
          borderBottom: isAvatar ? 'none' : '1px solid var(--ub-border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 12,
          textAlign: 'center',
          color: isAvatar ? 'var(--ub-accent)' : 'var(--ub-text-subtle)',
          fontFamily: 'var(--ub-font-display)',
          fontWeight: 700,
          fontSize: isAvatar ? Math.max(16, Math.min(34, Math.round(height * 0.28))) : '0.875rem',
          letterSpacing: isAvatar ? '0.02em' : 'normal',
        }}
      >
        {isAvatar ? initialsOf(fallbackLabel || alt) : fallbackLabel || alt}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{
        height,
        width: '100%',
        objectFit: 'cover',
        objectPosition: objectPosition || (isAvatar ? 'top center' : 'center'),
        display: 'block',
        borderBottom: isAvatar ? 'none' : '1px solid var(--ub-border)',
      }}
    />
  );
}

export function EmptyState({ title, description, actionLabel, onAction }) {
  return (
    <div className={common.emptyBox}>
      <p style={{ margin: 0, fontWeight: 600, color: 'var(--ub-text)' }}>{title}</p>
      {description && <p style={{ margin: '6px 0 0', fontSize: '0.875rem' }}>{description}</p>}
      {actionLabel && onAction && (
        <div style={{ marginTop: 16 }}>
          <button type="button" className={common.btnPrimary} onClick={onAction}>
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}
