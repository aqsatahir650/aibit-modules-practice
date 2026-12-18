import React from 'react';
import styles from '../../styles/auth.module.css';

export function LoadingSpinner({ label = 'Loading...' }) {
  return (
    <span role="status" aria-live="polite" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
      <span className={styles.spinner} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function FormError({ message }) {
  if (!message) return null;
  return (
    <div role="alert" className={styles.alertError}>
      {message}
    </div>
  );
}

export function FormSuccess({ message }) {
  if (!message) return null;
  return (
    <div role="status" aria-live="polite" className={styles.alertSuccess}>
      {message}
    </div>
  );
}
