
import { EventEmitter } from 'node:events';

export {
    MySQLSessionStore
} from './mysql-session-store.js';

export function createAiBitCore() {

    const modules = new Map();
    const services = new Map();
    const events = new EventEmitter();

    function registerService(name, service) {

        if (services.has(name)) {
            throw new Error(
                `Service already registered: ${name}`
            );
        }

        services.set(name, service);
    }

    function getService(name) {

        if (!services.has(name)) {
            throw new Error(
                `Required service not registered: ${name}`
            );
        }

        return services.get(name);
    }

    function hasService(name) {
        return services.has(name);
    }

    function registerModule(id, moduleInstance) {

        if (modules.has(id)) {
            throw new Error(
                `Module already registered: ${id}`
            );
        }

        if (!moduleInstance) {
            throw new Error(`Invalid module: ${id}`);
        }

        modules.set(id, moduleInstance);
    }

    function getModule(id) {
        return modules.get(id);
    }

    function listModules() {
        return [...modules.keys()];
    }

    function mountModule(app, id, routePrefix) {

        const moduleInstance = getModule(id);

        if (!moduleInstance?.router) {
            throw new Error(
                `Module router not found: ${id}`
            );
        }

        app.use(routePrefix, moduleInstance.router);
    }

    return {
        registerService,
        getService,
        hasService,
        registerModule,
        getModule,
        listModules,
        mountModule,
        events
    };
}

export function createPermissionAuthorizer() {

    return async function authorize(permission, req) {

        const actor = req.user;

        if (
            !actor ||
            actor.id == null ||
            String(actor.id).trim() === '' ||
            !actor.role ||
            !Array.isArray(actor.permissions)
        ) {
            return false;
        }

        if (!actor.permissions.includes(permission)) {
            return false;
        }

        return {
            authorized: true,
            actor: {
                id: String(actor.id),
                email: actor.email,
                role: actor.role,
                permissions: [...actor.permissions]
            }
        };
    };
}
export {
    hashPassword,
    verifyPassword
} from './password.js';

export {
    DEFAULT_SESSION_MAX_AGE,
    assertValidSessionMaxAge,
    createSessionMiddleware,
    establishSession,
    destroySession,
    invalidateUserSessions,
    createIdentityMiddleware
} from './session.js';

export {
    requireAuthentication,
    requirePermission
} from './authorization.js';

export {
    createCsrfToken,
    ensureCsrfToken,
    setCsrfCookie,
    createCsrfProtection
} from './csrf.js';

export {
    createRateLimiter,
    createAuthRateLimiter
} from './rate-limit.js';

export {
    configureTrustedProxy
} from './proxy.js';
