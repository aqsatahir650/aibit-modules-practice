import React, { useEffect } from 'react';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { usePermissions, useRoles } from '../../hooks/index.js';
import { useRouterAdapter } from '../../context/RouterAdapterContext.jsx';
import { LoadingSpinner } from './Feedback.jsx';
import { resolveUnauthenticatedDestination } from '../../utils/navigation.js';

/**
 * @param {{
 *   children?: any,
 *   requiredRoles?: string[],
 *   requiredPermissions?: string[],
 *   redirectTo?: string | null,
 *   fallback?: any,
 * }} props
 */
export function ProtectedRoute({
  children,
  requiredRoles = [],
  requiredPermissions = [],
  redirectTo = null,
  fallback = null,
}) {
  const { isLoading, isAuthenticated, clientConfig } = useAuthContext();
  const { hasAnyRole } = useRoles();
  const { hasAllPermissions } = usePermissions();
  const nav = useRouterAdapter();

  const roleOk = requiredRoles.length === 0 || hasAnyRole(requiredRoles);
  const permOk = requiredPermissions.length === 0 || hasAllPermissions(requiredPermissions);

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      nav.replace(
        resolveUnauthenticatedDestination(
          redirectTo || clientConfig.routes.login,
          clientConfig,
          clientConfig.routes.login,
        ),
      );
    } else if (!roleOk || !permOk) {
      nav.replace(clientConfig.routes.unauthorized);
    }
  }, [isLoading, isAuthenticated, roleOk, permOk, nav, redirectTo, clientConfig]);

  if (isLoading) {
    return fallback || (
      <div style={{ padding: 48, display: 'flex', justifyContent: 'center' }}>
        <LoadingSpinner label="Verifying session..." />
      </div>
    );
  }

  if (!isAuthenticated || !roleOk || !permOk) {
    return null;
  }

  return <>{children}</>;
}

export function PermissionGuard({
  roles = [],
  permissions = [],
  feature = null,
  fallback = null,
  children,
}) {
  const { features } = useAuthContext();
  const { hasAnyRole } = useRoles();
  const { hasAllPermissions } = usePermissions();

  if (feature && !features?.[feature]) return fallback;
  if (roles.length > 0 && !hasAnyRole(roles)) return fallback;
  if (permissions.length > 0 && !hasAllPermissions(permissions)) return fallback;
  return <>{children}</>;
}
