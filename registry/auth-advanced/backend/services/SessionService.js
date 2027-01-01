import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class SessionService {
  constructor({ sessionRepo, auditRepo }) {
    this.sessionRepo = sessionRepo;
    this.auditRepo = auditRepo;
  }

  async listUserSessions(userId, currentSessionId) {
    const sessions = await this.sessionRepo.listActiveSessions(userId);
    return sessions.map((s) => ({
      id: s.id,
      isCurrent: s.id === currentSessionId,
      rememberMe: Boolean(s.remember_me),
      deviceLabel: s.device_label || 'Unknown device',
      userAgentSummary: s.user_agent_summary,
      ipPrefix: s.ip_prefix,
      activeTenantId: s.active_tenant_id,
      lastActiveAt: s.last_active_at,
      idleExpiresAt: s.idle_expires_at,
      absoluteExpiresAt: s.absolute_expires_at,
      createdAt: s.created_at,
    }));
  }

  async revokeSession(userId, sessionId) {
    const ok = await this.sessionRepo.revokeSession(sessionId, userId, 'user_revoked');
    if (!ok) throw new AuthError(ERROR_CODES.NOT_FOUND, 'Session not found.', 404);
    await this.auditRepo.logEvent({ userId, eventType: 'auth.session_revoked', metadata: { sessionId } });
    return { revoked: true };
  }

  async revokeOtherSessions(userId, currentSessionId) {
    await this.sessionRepo.revokeAllUserSessions(userId, 'user_revoked_others', currentSessionId);
    await this.auditRepo.logEvent({ userId, eventType: 'auth.other_sessions_revoked' });
    return { revoked: true };
  }

  async revokeAllSessions(userId) {
    await this.sessionRepo.revokeAllUserSessions(userId, 'logout_all_devices', null);
    await this.auditRepo.logEvent({ userId, eventType: 'auth.logout_all_devices' });
    return { revoked: true };
  }
}
