import express from 'express';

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

    if (config.signup) {

        router.post(
            '/signup',
            controller.signup
        );
    }

    if (config.login) {

        router.post(
            '/login',
            controller.login
        );
    }

    router.get(
        '/me',
        controller.me
    );
    
    router.post(
        '/logout',
        controller.logout
    );
    return router;
}