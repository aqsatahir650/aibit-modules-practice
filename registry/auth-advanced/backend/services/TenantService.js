import { withTransaction } from '../utils/db.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export class TenantService {
  constructor({ pool, tenantRepo, sessionRepo, auditRepo, config }) {
    this.pool = pool;
    this.tenantRepo = tenantRepo;
    this.sessionRepo = sessionRepo;
    this.auditRepo = auditRepo;
    this.config = config;
  }

  async createOrganization(userId, { slug, name }) {
    const cleanSlug = String(slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
    if (cleanSlug.length < 2) {
      throw new AuthError(ERROR_CODES.VALIDATION_ERROR, 'Organization slug must be at least 2 characters.', 400);
    }
    const org = await withTransaction(this.pool, async (conn) => {
      return this.tenantRepo.createOrganization(conn, {
        slug: cleanSlug,
        name: String(name || '').trim(),
        createdBy: userId,
      });
    });
    await this.auditRepo.logEvent({ userId, tenantId: org.orgId, eventType: 'tenant.created' });
    return org;
  }

  async listUserTenants(userId) {
    return this.tenantRepo.listUserTenants(userId);
  }

  /**
   * Lists members of a tenant. The actor must be an active member of the tenant and hold
   * `tenant:read`, `tenant:manage`, or `tenant:members:write`.
   */
  async listMembers(actorUserId, tenantId) {
    const membership = await this.tenantRepo.verifyMembership(actorUserId, String(tenantId || ''));
    if (!membership) {
      throw new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'You are not an active member of this organization.', 403);
    }
    const allowed = ['tenant:read', 'tenant:manage', 'tenant:members:write'];
    const granted = new Set(membership.permissions || []);
    if (!allowed.some((permission) => granted.has(permission))) {
      throw new AuthError(ERROR_CODES.FORBIDDEN, 'You do not have permission to view tenant members.', 403);
    }
    return this.tenantRepo.listMembers(membership.organization_id);
  }

  async switchActiveTenant(userId, sessionId, tenantId) {
    const membership = await this.tenantRepo.verifyMembership(userId, tenantId);
    if (!membership) {
      throw new AuthError(ERROR_CODES.TENANT_ACCESS_DENIED, 'You are not an active member of this organization.', 403);
    }
    await this.sessionRepo.updateActiveTenant(sessionId, userId, tenantId);
    await this.auditRepo.logEvent({ userId, tenantId, eventType: 'tenant.switched' });
    return membership;
  }
}
