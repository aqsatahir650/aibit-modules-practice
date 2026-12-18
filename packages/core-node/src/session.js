import session from 'express-session';

export function createSessionMiddleware({

    secret,

    store,

    production =
        process.env.NODE_ENV === 'production',

    maxAge = 8 * 60 * 60 * 1000,

    name = 'aibit.sid'

} = {}) {

    if (
        typeof secret !== 'string' ||
        Buffer.byteLength(secret, 'utf8') < 32
    ) {

        throw new Error(
            'A strong session secret is required'
        );
    }

    if (
        production &&
        (
            !store ||
            store instanceof session.MemoryStore
        )
    ) {

        throw new Error(
            'Production requires a persistent session store'
        );
    }

    assertValidSessionMaxAge(maxAge);

    return session({

        name,

        secret,

        ...(store ? { store } : {}),

        resave: false,

        saveUninitialized: false,

        cookie: {

            httpOnly: true,

            secure: production,

            sameSite: 'lax',

            maxAge,

            path: '/'
        }
    });
}

export const DEFAULT_SESSION_MAX_AGE =
    8 * 60 * 60 * 1000;

export function assertValidSessionMaxAge(maxAge) {

    if (
        !Number.isSafeInteger(maxAge) ||
        maxAge <= 0
    ) {
        throw new Error(
            'Invalid session lifetime'
        );
    }

    return maxAge;
}

export async function establishSession(
    req,
    userId,
    options = {}
) {

    if (
        !req.session ||
        userId == null ||
        String(userId).trim() === ''
    ) {

        throw new Error(
            'Cannot establish authentication session'
        );
    }

    const maxAge =
        options &&
        Object.prototype.hasOwnProperty.call(
            options,
            'maxAge'
        )
            ? assertValidSessionMaxAge(options.maxAge)
            : null;

    await new Promise((resolve, reject) => {

        req.session.regenerate(error => {

            if (error) {
                reject(error);
            } else {
                resolve();
            }
        });
    });

    req.session.userId = String(userId);

    if (
        maxAge != null &&
        req.session.cookie
    ) {
        req.session.cookie.maxAge = maxAge;
    }

    await new Promise((resolve, reject) => {

        req.session.save(error => {

            if (error) {
                reject(error);
            } else {
                resolve();
            }
        });
    });
}

export async function destroySession(req) {

    if (!req.session) {
        return;
    }

    await new Promise((resolve, reject) => {

        req.session.destroy(error => {

            if (error) {
                reject(error);
            } else {
                resolve();
            }
        });
    });
}

export async function invalidateUserSessions(
    store,
    userId
) {

    if (
        !store ||
        typeof store.all !== 'function' ||
        userId == null ||
        String(userId).trim() === ''
    ) {
        throw new Error(
            'Cannot invalidate user sessions'
        );
    }

    const target = String(userId);

    const sessions = await new Promise(
        (resolve, reject) => {

            store.all((error, result) => {

                if (error) {
                    reject(error);
                } else {
                    resolve(result || {});
                }
            });
        }
    );

    const removals = [];

    for (const [sessionId, data] of Object.entries(
        sessions
    )) {

        if (String(data?.userId) === target) {

            removals.push(
                new Promise((resolve, reject) => {

                    store.destroy(
                        sessionId,
                        error => {

                            if (error) {
                                reject(error);
                            } else {
                                resolve();
                            }
                        }
                    );
                })
            );
        }
    }

    await Promise.all(removals);

    return removals.length;
}

export function createIdentityMiddleware({
    loadUser
}) {

    if (typeof loadUser !== 'function') {

        throw new Error(
            'A user-loading function is required'
        );
    }

    return async function identity(
        req,
        res,
        next
    ) {

        try {

            req.user = null;

            const userId =
                req.session?.userId;

            if (userId) {

                const user = await loadUser(userId);

                if (user) {

                    req.user = {

                        id: String(user.id),

                        username: user.username,

                        role: user.role || 'customer',

                        permissions: Array.isArray(
                            user.permissions
                        )
                            ? [...user.permissions]
                            : []
                    };
                }
            }

            next();

        } catch (error) {

            next(error);
        }
    };
}