import express from 'express';

import {
    createAuthRateLimiter,
    createCsrfProtection,
    requireAuthentication
} from '@aqsatahir650/practice-core-node';

export function createAuthRouter(
    controller,
    features = {}
) {

    const router = express.Router();

    const config = {
        login: true,
        signup: true,
        ...features
    };

    const authLimiter = createAuthRateLimiter();
    const csrfProtection = createCsrfProtection();

    router.use(csrfProtection);

    router.get('/csrf', controller.csrf);

    router.get(
        '/me',
        requireAuthentication,
        controller.me
    );

    if (config.signup) {

        router.post(
            '/signup',
            authLimiter,
            controller.signup
        );
    }

    if (config.login) {

        router.post(
            '/login',
            authLimiter,
            controller.login
        );
    }

    router.post(
        '/logout',
        requireAuthentication,
        controller.logout
    );

    return router;
}
