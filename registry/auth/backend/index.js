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