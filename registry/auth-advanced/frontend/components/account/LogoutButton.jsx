import React, { useEffect, useId, useRef, useState } from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useLogout } from '../../hooks/index.js';
import { FormError, LoadingSpinner } from '../ui/Feedback.jsx';

const VARIANT_CLASS = {
  primary: styles.primaryBtn,
  secondary: styles.secondaryBtn,
  danger: styles.dangerBtn,
};

export function LogoutButton({
  label = null,
  confirm = true,
  confirmTitle = 'Sign out?',
  confirmMessage = 'You will need to sign in again to access your account.',
  confirmLabel = 'Sign out',
  cancelLabel = 'Stay signed in',
  redirectTo = null,
  className = '',
  variant = 'secondary',
  disabled = false,
  onLoggedOut = null,
  onError = null,
  children = null,
} = {}) {
  const { isAuthenticated, t } = useAuthContext();
  const { logout, loading, error } = useLogout();
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const messageId = useId();
  const confirmRef = useRef(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    confirmRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !loading) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, loading]);

  if (!isAuthenticated) {
    return null;
  }

  const buttonLabel = children || label || t('logoutBtn', 'Log out');
  const buttonClass = [VARIANT_CLASS[variant] || VARIANT_CLASS.secondary, className]
    .filter(Boolean)
    .join(' ');

  const runLogout = async () => {
    try {
      await logout(redirectTo);
      setOpen(false);
      onLoggedOut?.();
    } catch (err) {
      onError?.(err);
    }
  };

  const handleClick = () => {
    if (disabled || loading) {
      return;
    }
    if (confirm) {
      setOpen(true);
      return;
    }
    runLogout();
  };

  return (
    <div className={styles.logoutWrap}>
      <FormError message={error} />
      <button
        type="button"
        className={buttonClass}
        onClick={handleClick}
        disabled={disabled || loading}
      >
        {loading ? <LoadingSpinner label={t('loading', 'Working...')} /> : buttonLabel}
      </button>
      {open ? (
        <div className={styles.dialogOverlay} role="presentation" onClick={() => !loading && setOpen(false)}>
          <div
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={messageId}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className={styles.dialogTitle}>{confirmTitle}</h2>
            <p id={messageId} className={styles.subtitle}>{confirmMessage}</p>
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setOpen(false)}
                disabled={loading}
              >
                {cancelLabel}
              </button>
              <button
                ref={confirmRef}
                type="button"
                className={styles.dangerBtn}
                onClick={runLogout}
                disabled={loading}
              >
                {loading ? <LoadingSpinner label={t('loading', 'Working...')} /> : confirmLabel}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
