export function createRateLimiter({
    windowMs = 15 * 60 * 1000,
    max = 100,
    keyGenerator = defaultKey,
    message = 'Too many requests'
} = {}) {

    if (
        !Number.isSafeInteger(windowMs) ||
        windowMs <= 0 ||
        !Number.isSafeInteger(max) ||
        max <= 0
    ) {
        throw new Error(
            'Invalid rate limiter configuration'
        );
    }

    const hits = new Map();

    function prune(now) {

        for (const [key, entry] of hits) {

            if (entry.resetAt <= now) {
                hits.delete(key);
            }
        }
    }

    return function rateLimiter(req, res, next) {

        const now = Date.now();

        prune(now);

        const key = keyGenerator(req);
        const existing = hits.get(key);

        if (!existing || existing.resetAt <= now) {

            hits.set(key, {
                count: 1,
                resetAt: now + windowMs
            });

            return next();
        }

        existing.count += 1;

        if (existing.count > max) {

            const retryAfter = Math.ceil(
                (existing.resetAt - now) / 1000
            );

            res.setHeader(
                'Retry-After',
                String(Math.max(retryAfter, 1))
            );

            return res.status(429).json({
                message
            });
        }

        return next();
    };
}

export function createAuthRateLimiter(options = {}) {

    return createRateLimiter({
        windowMs: 15 * 60 * 1000,
        max: 20,
        message:
            'Too many authentication attempts. Try again later.',
        ...options,
        keyGenerator(req) {
            return `auth:${defaultKey(req)}`;
        }
    });
}

function defaultKey(req) {
    return req.ip ||
        req.socket?.remoteAddress ||
        'unknown';
}