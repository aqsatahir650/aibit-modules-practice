import React from 'react';
import styles from '../../styles/auth.module.css';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { useFeature } from '../../hooks/index.js';
import { ProfileForm } from './ProfileForm.jsx';
import { LogoutButton } from './LogoutButton.jsx';

export function ProfileScreen() {
  const { user, t } = useAuthContext();
  const profileEnabled = useFeature('profile-management');
  const displayName =
    user?.profile?.firstName ||
    user?.username ||
    user?.email ||
    'Account';

  return (
    <div className={styles.form}>
      <div className={styles.profileHeader}>
        <div>
          <h1 className={styles.title}>{t('profileTitle', 'Your profile')}</h1>
          <p className={styles.subtitle}>{displayName}</p>
        </div>
        <LogoutButton />
      </div>
      {profileEnabled ? <ProfileForm showLogout={false} /> : (
        <p className={styles.subtitle}>You are signed in. Use log out to end this session.</p>
      )}
    </div>
  );
}
