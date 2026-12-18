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
    clampRememberMeMaxAge,
    DEFAULT_REMEMBER_ME_MAX_AGE,
    isRememberMeFeatureEnabled
} from './session-lifetime.js';

import {
    DEFAULT_SESSION_MAX_AGE,
    assertValidSessionMaxAge,
    createSessionMiddleware,
    createIdentityMiddleware,
    MySQLSessionStore,
    configureTrustedProxy,
    requireAuthentication,
    requirePermission
} from '@aqsatahir650/practice-core-node';

export {
    resolveLoginSessionMaxAge,
    clampRememberMeMaxAge,
    isRememberMeFeatureEnabled,
    DEFAULT_REMEMBER_ME_MAX_AGE,
    MIN_REMEMBER_ME_MAX_AGE,
    MAX_REMEMBER_ME_MAX_AGE
} from './session-lifetime.js';

export function createAuthModule({
    database,
    features = {},
    sessionMaxAge = DEFAULT_SESSION_MAX_AGE,
    rememberMeMaxAge = DEFAULT_REMEMBER_ME_MAX_AGE
} = {}) {

    const repository =
        createAuthRepository(database);

    const service =
        createAuthService(repository);

    const controller =
        createAuthController(service, {
            features,
            rememberMeEnabled:
                isRememberMeFeatureEnabled(features),
            sessionMaxAge:
                assertValidSessionMaxAge(sessionMaxAge),
            rememberMeMaxAge:
                clampRememberMeMaxAge(rememberMeMaxAge)
        });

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
    routePrefix = '/auth',
    sessionMaxAge = DEFAULT_SESSION_MAX_AGE,
    rememberMeMaxAge = DEFAULT_REMEMBER_ME_MAX_AGE
} = {}) {

    if (!app || typeof app.use !== 'function') {
        throw new Error(
            'An Express application is required'
        );
    }

    const resolvedSessionMaxAge =
        assertValidSessionMaxAge(sessionMaxAge);

    const resolvedRememberMeMaxAge =
        clampRememberMeMaxAge(rememberMeMaxAge);

    configureTrustedProxy(app, { production });

    const authModule = createAuthModule({
        database,
        features,
        sessionMaxAge: resolvedSessionMaxAge,
        rememberMeMaxAge: resolvedRememberMeMaxAge
    });

    const sessionStore =
        new MySQLSessionStore(database);

    sessionStore.startExpirationCleanup();

    app.use(
        createSessionMiddleware({
            secret: sessionSecret,
            store: sessionStore,
            production,
            maxAge: resolvedSessionMaxAge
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
