'use client';

import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { DEMO_ROLE_OPTIONS } from '../fixtures/demoAuthFixture.js';
import styles from '../styles/demoRoleToolbar.module.css';

export function DemoRoleToolbar({ roleKey, onRoleChange, theme, onToggleTheme }) {
  return (
    <div className={styles.toolbar}>
      {roleKey ? (
        <div className={styles.group}>
          <span className={styles.label}>Demo Auth Fixture Role (Dev Only):</span>
          {DEMO_ROLE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => onRoleChange(opt.key)}
              className={`${styles.roleButton} ${roleKey === opt.key ? styles.roleButtonActive : ''}`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      ) : (
        <div />
      )}
      {typeof onToggleTheme === 'function' ? (
        <button type="button" onClick={onToggleTheme} className={styles.themeButton}>
          {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          <span>{theme === 'light' ? 'Dark Mode' : 'Light Mode'}</span>
        </button>
      ) : null}
    </div>
  );
}
