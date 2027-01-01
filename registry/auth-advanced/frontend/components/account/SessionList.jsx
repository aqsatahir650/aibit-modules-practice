import React, { useEffect } from 'react';
import styles from '../../styles/auth.module.css';
import { useFeature, useSession } from '../../hooks/index.js';
import { FormError, LoadingSpinner } from '../ui/Feedback.jsx';

export function DeviceList({ sessions, onRevoke }) {
  const deviceEnabled = useFeature('device-management');
  if (!sessions || sessions.length === 0) {
    return <p className={styles.subtitle}>No active sessions found.</p>;
  }

  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>{deviceEnabled ? 'Device' : 'Session'}</th>
            <th>IP Prefix</th>
            <th>Last Active</th>
            <th>Expires</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id}>
              <td>
                <div style={{ fontWeight: 600 }}>
                  {deviceEnabled ? s.deviceLabel : 'Active Session'}
                  {s.isCurrent ? ' (Current)' : ''}
                </div>
                <div className={styles.subtitle} style={{ fontSize: 12 }}>
                  {s.rememberMe ? 'Remember Me active' : 'Standard session'}
                </div>
              </td>
              <td className={styles.mono}>{s.ipPrefix || 'N/A'}</td>
              <td>{new Date(s.lastActiveAt).toLocaleString()}</td>
              <td>{new Date(s.absoluteExpiresAt).toLocaleDateString()}</td>
              <td>
                <button type="button" className={styles.linkBtn} onClick={() => onRevoke(s.id)}>
                  {s.isCurrent ? 'Sign out' : 'Revoke'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SessionList() {
  const sessionEnabled = useFeature('session-management');
  const logoutAllEnabled = useFeature('logout-all-devices');
  const { sessions, loading, error, fetchSessions, revokeSession, revokeOtherSessions, revokeAllSessions } = useSession();

  useEffect(() => {
    if (sessionEnabled) fetchSessions();
  }, [sessionEnabled, fetchSessions]);

  if (!sessionEnabled) return null;

  return (
    <div className={styles.form}>
      <FormError message={error} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span className={styles.subtitle}>
          Active refresh-token sessions tracked on the server.
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className={styles.secondaryBtn} onClick={revokeOtherSessions} disabled={loading}>
            Revoke other sessions
          </button>
          {logoutAllEnabled ? (
            <button type="button" className={styles.dangerBtn} onClick={revokeAllSessions} disabled={loading}>
              Log out everywhere
            </button>
          ) : null}
        </div>
      </div>

      {loading && sessions.length === 0 ? (
        <LoadingSpinner label="Loading sessions..." />
      ) : (
        <DeviceList sessions={sessions} onRevoke={revokeSession} />
      )}
    </div>
  );
}
