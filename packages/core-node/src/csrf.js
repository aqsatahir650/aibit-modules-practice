import crypto from 'node:crypto';

const SAFE_METHODS = new Set([
    'GET',
    'HEAD',
    'OPTIONS'
]);

export function createCsrfToken() {
    return crypto.randomBytes(32).toString('hex');
}

export function ensureCsrfToken(req) {

    if (!req.session) {
        throw new Error(
            'Session middleware is required for CSRF protection'
        );
    }

    if (
        typeof req.session.csrfToken !== 'string' ||
        req.session.csrfToken.length < 32
    ) {
        req.session.csrfToken = createCsrfToken();
    }

    return req.session.csrfToken;
}

export function setCsrfCookie(
    res,
    token,
    {
        cookieName = 'aibit.csrf',
        production =
            process.env.NODE_ENV === 'production'
    } = {}
) {

    res.cookie(cookieName, token, {
        httpOnly: false,
        sameSite: 'lax',
        secure: production,
        path: '/'
    });

    return token;
}

export function createCsrfProtection({
    headerName = 'x-csrf-token',
    cookieName = 'aibit.csrf'
} = {}) {

    return function csrfProtection(req, res, next) {

        try {

            const token = ensureCsrfToken(req);

            setCsrfCookie(res, token, { cookieName });

            if (SAFE_METHODS.has(req.method)) {
                return next();
            }

            const provided =
                req.get(headerName) ||
                req.body?._csrf;

            if (
                typeof provided !== 'string' ||
                provided.length < 32 ||
                !timingSafeEqualStrings(
                    provided,
                    token
                )
            ) {

                return res.status(403).json({
                    message: 'Invalid CSRF token'
                });
            }

            return next();

        } catch (error) {

            return next(error);
        }
    };
}

function timingSafeEqualStrings(left, right) {

    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);

    if (leftBuffer.length !== rightBuffer.length) {
        return false;
    }

    return crypto.timingSafeEqual(
        leftBuffer,
        rightBuffer
    );
}
