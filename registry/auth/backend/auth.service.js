import {

    hashPassword,

    verifyPassword

} from '@aqsatahir650/practice-core-node';

function authError(message, status) {

    const error = new Error(message);

    error.status = status;

    return error;
}

export function createAuthService(repository) {

    async function register({
        username,
        password
    }) {

        const normalizedUsername =
            username.trim();

        const existingUser =
            await repository.findUserByUsername(
                normalizedUsername
            );

        if (existingUser) {

            throw authError(
                'User already exists',
                409
            );
        }

        const passwordHash =
            await hashPassword(password);

        try {

            await repository.createUser({

                username: normalizedUsername,

                passwordHash
            });

        } catch (error) {

            if (error.code === 'ER_DUP_ENTRY') {

                throw authError(
                    'User already exists',
                    409
                );
            }

            throw error;
        }

        return 'Sign up successful!';
    }

    async function login({
        username,
        password
    }) {

        const user =
            await repository.findUserByUsername(
                username.trim()
            );

        if (!user) {

            throw authError(
                'Username or password invalid',
                401
            );
        }

        const validPassword =
            await verifyPassword(
                password,
                user.password
            );

        if (!validPassword) {

            throw authError(
                'Username or password invalid',
                401
            );
        }

        const identity =
            await repository.findUserById(
                user.userId
            );

        return {

            id: String(user.userId),

            username: user.username,

            role: identity?.role || 'customer',

            permissions:
                identity?.permissions || []
        };
    }

    return {
        register,
        login
    };
}
