import React from 'react';

import { useAiBit } from '@aqsatahir650/practice-core-react';

import {
    resolveAuthConfig
} from '../config/auth.config.js';

export default function ProtectedRoute({
    children,
    permission,
    fallback = null,
    ...overrides
}) {

    const config = resolveAuthConfig(overrides);
    const {
        user,
        loading,
        isAuthenticated,
        hasPermission
    } = useAiBit();

    if (loading) {
        return fallback;
    }

    if (!isAuthenticated) {

        if (typeof window !== 'undefined') {
            window.location.assign(config.loginPath);
        }

        return fallback;
    }

    if (
        permission &&
        !hasPermission(permission)
    ) {
        return fallback;
    }

    return children;
}

export function PermissionGate({
    permission,
    children,
    fallback = null
}) {

    const { hasPermission } = useAiBit();

    if (!hasPermission(permission)) {
        return fallback;
    }

    return children;
}
