import {
    validateRegistration,
    validateLogin
} from './auth.validation.js';

import {
    resolveLoginSessionMaxAge,
    isRememberMeFeatureEnabled,
    DEFAULT_REMEMBER_ME_MAX_AGE
} from './session-lifetime.js';

import {
    DEFAULT_SESSION_MAX_AGE,
    establishSession,
    destroySession,
    ensureCsrfToken,
    setCsrfCookie
} from '@aqsatahir650/practice-core-node';

function handleError(error, res) {

    if ([400, 401, 403, 409, 429].includes(error.status)) {
        return res.status(error.status)
            .send(error.message);
    }

    console.error(
        'Authentication error:',
        error.code || error.name
    );

    return res.status(500)
        .send('Authentication request failed');
}

export function createAuthController(
    service,
    options = {}
) {

    const rememberMeEnabled =
        options.rememberMeEnabled === true ||
        isRememberMeFeatureEnabled(options.features);

    const sessionMaxAge =
        options.sessionMaxAge ||
        DEFAULT_SESSION_MAX_AGE;

    const rememberMeMaxAge =
        options.rememberMeMaxAge ||
        DEFAULT_REMEMBER_ME_MAX_AGE;

    function me(req, res) {

        if (!req.user?.id) {

            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        const csrfToken = setCsrfCookie(
            res,
            ensureCsrfToken(req)
        );

        return res.json({
            user: req.user,
            csrfToken
        });
    }

    function csrf(req, res) {

        const csrfToken = setCsrfCookie(
            res,
            ensureCsrfToken(req)
        );

        return res.json({
            csrfToken
        });
    }

    async function logout(req, res) {

        try {

            await destroySession(req);

            res.clearCookie('aibit.sid', {
                path: '/'
            });

            res.clearCookie('aibit.csrf', {
                path: '/'
            });

            return res.status(200).json({
                message: 'Logged out successfully'
            });

        } catch (error) {

            return handleError(error, res);
        }
    }

    async function signup(req, res) {

        const validationError =
            validateRegistration(req.body);

        if (validationError) {

            return res.status(400)
                .send(validationError);
        }

        try {

            const result = await service.register({
                username: req.body.username,
                password: req.body.password
            });

            return res.status(200).send(result);

        } catch (error) {

            return handleError(error, res);
        }
    }

    async function login(req, res) {

        const validationError =
            validateLogin(req.body);

        if (validationError) {

            return res.status(400)
                .send(validationError);
        }

        try {

            const user = await service.login({

                username: req.body.username,

                password: req.body.password
            });

            const maxAge = resolveLoginSessionMaxAge({
                rememberMeRequested:
                    req.body?.rememberMe === true,
                rememberMeEnabled,
                sessionMaxAge,
                rememberMeMaxAge
            });

            await establishSession(
                req,
                user.id,
                { maxAge }
            );

            const csrfToken = setCsrfCookie(
                res,
                ensureCsrfToken(req)
            );

            return res.status(200).json({
                message: 'Login successful!',
                user: {
                    id: user.id,
                    username: user.username,
                    role: user.role,
                    permissions: user.permissions
                },
                csrfToken
            });

        } catch (error) {

            return handleError(error, res);
        }
    }

    return {
        signup,
        login,
        me,
        logout,
        csrf
    };
}
