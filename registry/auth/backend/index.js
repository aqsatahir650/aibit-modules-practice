import {
    createAuthRepository
} from './auth.repository.js';

import {
    createAuthService
} from './auth.service.js';

import {
    createAuthController
} from './auth.controller.js';

import {
    createAuthRouter
} from './auth.routes.js';

import {
    createSessionMiddleware,
    createIdentityMiddleware,
    MySQLSessionStore,
    configureTrustedProxy,
    requireAuthentication,
    requirePermission
} from '@aqsatahir650/practice-core-node';

export function createAuthModule({
    database,
    features = {}
}) {

    const repository =
        createAuthRepository(database);

    const service =
        createAuthService(repository);

    const controller =
        createAuthController(service);

    const router =
        createAuthRouter(
            controller,
            features
        );

    return {
        router,
        repository,
        service,
        controller
    };
}

export function mountAuthModule(app, {
    database,
    features = {},
    sessionSecret = process.env.SESSION_SECRET,
    production =
        process.env.NODE_ENV === 'production',
    routePrefix = '/auth'
} = {}) {

    if (!app || typeof app.use !== 'function') {
        throw new Error(
            'An Express application is required'
        );
    }

    configureTrustedProxy(app, { production });

    const authModule = createAuthModule({
        database,
        features
    });

    const sessionStore =
        new MySQLSessionStore(database);

    sessionStore.startExpirationCleanup();

    app.use(
        createSessionMiddleware({
            secret: sessionSecret,
            store: sessionStore,
            production
        })
    );

    app.use(
        createIdentityMiddleware({
            loadUser: authModule.repository.findUserById
        })
    );

    app.use(routePrefix, authModule.router);

    return {
        ...authModule,
        sessionStore,
        requireAuthentication,
        requirePermission
    };
}
