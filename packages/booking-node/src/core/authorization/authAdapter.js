
import crypto from 'crypto';

import {
    ForbiddenError,
    UnauthorizedError
} from '../errors/AppError.js';

export const PERMISSIONS = {
    CREATE: 'booking.create',
    READ: 'booking.read',
    READ_OWN: 'booking.readOwn',
    UPDATE: 'booking.update',
    CANCEL: 'booking.cancel',
    RESCHEDULE: 'booking.reschedule',
    APPROVE: 'booking.approve',
    MANAGE_SERVICES: 'booking.manageServices',
    MANAGE_RESOURCES: 'booking.manageResources',
    MANAGE_CUSTOMERS: 'booking.manageCustomers',
    MANAGE_AVAILABILITY: 'booking.manageAvailability',
    MANAGE_SETTINGS: 'booking.manageSettings',
    MANAGE_THEMES: 'booking.manageThemes',
    VIEW_REPORTS: 'booking.viewReports',
    EXPORT: 'booking.export'
};

const EPHEMERAL_DEV_SECRET =
    crypto.randomBytes(32).toString('hex');

function getOwnershipSecret(options = {}) {
    const secret =
        options.ownershipSecret ||
        process.env.BOOKING_OWNERSHIP_SECRET;

    if (secret) {
        return secret;
    }

    if (
        process.env.NODE_ENV === 'production' ||
        options.nodeEnv === 'production'
    ) {
        throw new Error(
            'BOOKING_OWNERSHIP_SECRET must be configured in production.'
        );
    }

    return EPHEMERAL_DEV_SECRET;
}

export function generateGuestOwnershipToken(
    bookingReference,
    email,
    options = {}
) {
    const secret = getOwnershipSecret(options);

    return crypto
        .createHmac('sha256', secret)
        .update(
            `${String(bookingReference).toUpperCase()}:${String(email).trim().toLowerCase()}`
        )
        .digest('hex');
}

export function hashGuestToken(token) {
    return crypto
        .createHash('sha256')
        .update(String(token))
        .digest('hex');
}

export function verifyGuestToken(token, storedHash) {
    if (!token || !storedHash) {
        return false;
    }

    const candidate = hashGuestToken(token);

    const a = Buffer.from(candidate, 'hex');
    const b = Buffer.from(storedHash, 'hex');

    if (a.length !== b.length) {
        return false;
    }

    return crypto.timingSafeEqual(a, b);
}

export function createAuthorizationGuard({
    authorize
} = {}) {
    const resolvedAuthorize =
        typeof authorize === 'function'
            ? authorize
            : null;

    return {
        async check(permission, req) {
            if (!resolvedAuthorize) {
                throw new UnauthorizedError(
                    'No authorization provider configured for booking operations.'
                );
            }

            const result = await resolvedAuthorize(
                permission,
                req
            );

            if (result === true && req.user) {
                return {
                    authorized: true,
                    actor: req.user
                };
            }

            if (
                result &&
                typeof result === 'object' &&
                result.authorized === true &&
                result.actor &&
                result.actor.role &&
                result.actor.id != null
            ) {
                return result;
            }

            throw new ForbiddenError(
                `Missing required permission: ${permission}`
            );
        },

        requirePermission(permission) {
            return async (req, res, next) => {
                try {
                    const authResult = await this.check(
                        permission,
                        req
                    );

                    req.bookingActor = authResult.actor;

                    next();
                } catch (err) {
                    next(err);
                }
            };
        }
    };
}
