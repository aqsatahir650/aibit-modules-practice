import {
    validateRegistration,
    validateLogin
} from './auth.validation.js';

import {

    establishSession,

    destroySession

} from '@aqsatahir650/practice-core-node';

function handleError(error, res) {

    if ([400, 401, 409].includes(error.status)) {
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

export function createAuthController(service) {

    function me(req, res) {

        if (!req.user?.id) {
    
            return res.status(401).json({
                message: 'Authentication required'
            });
        }
    
        return res.json({
            user: req.user
        });
    }
    
    async function logout(req, res) {
    
        try {
    
            await destroySession(req);
    
            res.clearCookie('aibit.sid', {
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
    
            await establishSession(
                req,
                user.id
            );
    
            return res.status(200)
                .send('Login successful!');
    
        } catch (error) {
    
            return handleError(error, res);
        }
    }

    return {
        signup,
        login,
        me,
        logout
    };
}