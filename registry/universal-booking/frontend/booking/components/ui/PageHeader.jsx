'use client';

import React from 'react';
import common from '../../styles/common.module.css';

/**
 * Standard responsive page header across Admin Panel, Customer Portal, and Staff Portal.
 * Renders heading + optional badge/description on the left, and action buttons/controls
 * on the right (same row on desktop, neatly stacked on narrow viewports).
 */
export function PageHeader({
  eyebrow = null,
  title,
  description = null,
  badge = null,
  actions = null,
  headingTag = 'h2',
  className = '',
  style = undefined,
}) {
  const Heading = headingTag;

  return (
    <header
      className={`${common.pageHeader}${className ? ` ${className}` : ''}`}
      style={style}
    >
      <div className={common.pageHeaderText}>
        {eyebrow && <div className={common.pageEyebrow}>{eyebrow}</div>}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
          <Heading className={common.title} style={{ margin: 0 }}>
            {title}
          </Heading>
          {badge}
        </div>
        {description && (
          <p className={common.subtitle} style={{ marginTop: 4, marginBottom: 0 }}>
            {description}
          </p>
        )}
      </div>
      {actions && <div className={common.pageHeaderActions}>{actions}</div>}
    </header>
  );
}
