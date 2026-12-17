import { verifyAccessToken } from '../utils/jwt.js';
import { AuthError, ERROR_CODES } from '../utils/errors.js';

export function createAuthMiddleware({ config, userRepo, sessionRepo, rbacRepo }) {
  return async (req, _res, next) => {
    try {
      let token = req.cookies?.[config.cookies.accessCookieName];
      if (!token) {
        const authHeader = req.headers.authorization || '';
        if (authHeader.startsWith('Bearer ')) {
          token = authHeader.slice(7).trim();
        }
      }

      if (!token) {
        return next(new AuthError(ERROR_CODES.UNAUTHORIZED, 'Authentication required.', 401));
      }

      let payload;
      try {
        payload = await verifyAccessToken(token, config.tokens);
      } catch (err) {
        const isExpired = err?.code === 'ERR_JWT_EXPIRED';
        return next(
          new AuthError(
            isExpired ? ERROR_CODES.TOKEN_EXPIRED : ERROR_CODES.TOKEN_INVALID,
            isExpired ? 'Access token expired.' : 'Invalid access token.',
            401,
          ),
        );
      }

      const session = await sessionRepo.findSessionById(payload.sid);
      const now = Date.now();
      if (
        !session ||
        session.user_id !== payload.sub ||
        session.revoked_at ||
        new Date(session.absolute_expires_at).getTime() <= now ||
        new Date(session.idle_expires_at).getTime() <= now
      ) {
        return next(new AuthError(ERROR_CODES.SESSION_REVOKED, 'Session has been revoked or expired.', 401));
      }

      const user = await userRepo.findById(payload.sub);
      if (!user || user.account_status !== 'active') {
        return next(new AuthError(ERROR_CODES.UNAUTHORIZED, 'User account is not active.', 401));
      }

      const rbac = await rbacRepo.getUserRolesAndPermissions(user.id);
      req.auth = {
        userId: user.id,
        sessionId: session.id,
        tenantId: session.active_tenant_id || payload.tid || null,
        user,
        roles: rbac.roles,
        permissions: rbac.permissions,
      };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
