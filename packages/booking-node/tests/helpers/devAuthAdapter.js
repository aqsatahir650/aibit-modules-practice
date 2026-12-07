
import {
    PERMISSIONS
} from '../../src/core/authorization/authAdapter.js';

import {
    ForbiddenError
} from '../../src/core/errors/AppError.js';

const ALL_ADMIN_PERMISSIONS = Object.values(PERMISSIONS);

const CUSTOMER_PERMISSIONS = [
    PERMISSIONS.CREATE,
    PERMISSIONS.READ_OWN,
    PERMISSIONS.CANCEL,
    PERMISSIONS.RESCHEDULE
];

export function createDevAuthAdapter() {
    return async function devAuthorize(permission, req) {
        if (process.env.NODE_ENV === 'production') {
            throw new ForbiddenError(
                'Development authorization cannot be used in production.'
            );
        }

        const role = String(
            req.headers['x-dev-role'] || 'guest'
        ).toLowerCase();

        const actorId = req.headers['x-dev-actor']
            ? String(req.headers['x-dev-actor'])
            : null;

        const customerEmail = req.headers['x-dev-customer-email']
            ? String(req.headers['x-dev-customer-email']).toLowerCase()
            : null;

        if (role === 'admin') {
            return {
                authorized: true,
                actor: {
                    id: actorId || 'dev-admin',
                    role: 'admin',
                    permissions: ALL_ADMIN_PERMISSIONS
                }
            };
        }

        if (role === 'customer') {
            return {
                authorized: CUSTOMER_PERMISSIONS.includes(permission),
                actor: {
                    id: actorId || 'dev-customer',
                    role: 'customer',
                    email: customerEmail,
                    permissions: CUSTOMER_PERMISSIONS
                }
            };
        }

        const guestAllowed = [
            PERMISSIONS.CREATE,
            PERMISSIONS.READ_OWN,
            PERMISSIONS.CANCEL,
            PERMISSIONS.RESCHEDULE
        ];

        return {
            authorized: guestAllowed.includes(permission),
            actor: {
                id: 'guest',
                role: 'guest',
                guestToken:
                    req.headers['x-booking-token'] ||
                    req.query?.token ||
                    null,
                permissions: guestAllowed
            }
        };
    };
}
