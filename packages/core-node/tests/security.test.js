import test from 'node:test';

import assert from 'node:assert/strict';

import {

    hashPassword,

    verifyPassword,

    createSessionMiddleware,

    requireAuthentication,

    requirePermission,

    createCsrfProtection,

    createAuthRateLimiter,

    configureTrustedProxy,

    MySQLSessionStore

} from '../src/index.js';

test('hashes and verifies passwords', async () => {

    const password = 'TestPassword123';

    const hash = await hashPassword(password);

    assert.notEqual(hash, password);

    assert.equal(
        await verifyPassword(password, hash),
        true
    );

    assert.equal(
        await verifyPassword('WrongPassword', hash),
        false
    );
});

test('rejects passwords exceeding bcrypt limits', async () => {

    await assert.rejects(

        () => hashPassword('a'.repeat(73)),

        /Invalid password/
    );
});

test('rejects weak session secret', () => {

    assert.throws(

        () => createSessionMiddleware({

            secret: 'weak'
        }),

        /strong session secret/
    );
});

test('establishSession applies bounded cookie maxAge', async () => {

    const {
        establishSession,
        assertValidSessionMaxAge
    } = await import('../src/session.js');

    assert.equal(
        assertValidSessionMaxAge(1000),
        1000
    );

    assert.throws(
        () => assertValidSessionMaxAge(0),
        /Invalid session lifetime/
    );

    const req = {
        session: {
            cookie: {
                maxAge: 8 * 60 * 60 * 1000
            },
            regenerate(callback) {
                callback(null);
            },
            save(callback) {
                callback(null);
            }
        }
    };

    await establishSession(req, '42', {
        maxAge: 30 * 24 * 60 * 60 * 1000
    });

    assert.equal(req.session.userId, '42');
    assert.equal(
        req.session.cookie.maxAge,
        30 * 24 * 60 * 60 * 1000
    );
});

test('requires persistent production store', () => {

    assert.throws(

        () => createSessionMiddleware({

            production: true,

            secret: 'a'.repeat(64)
        }),

        /persistent session store/
    );
});

function response() {

    return {

        statusCode: null,

        status(code) {

            this.statusCode = code;

            return this;
        },

        json(body) {

            this.body = body;

            return this;
        },

        setHeader() {
            return this;
        },

        cookie() {
            return this;
        }
    };
}

test('rejects unauthenticated requests', () => {

    const res = response();

    requireAuthentication(

        {},

        res,

        () => assert.fail('Unexpected access')
    );

    assert.equal(res.statusCode, 401);
});

test('rejects missing permissions', () => {

    const res = response();

    requirePermission('booking.delete')(

        {

            user: {

                id: '1',

                permissions: []
            }
        },

        res,

        () => assert.fail('Unexpected access')
    );

    assert.equal(res.statusCode, 403);
});

test('accepts authorized requests', () => {

    let accepted = false;

    requirePermission('booking.read')(

        {

            user: {

                id: '1',

                permissions: ['booking.read']
            }
        },

        response(),

        () => {

            accepted = true;
        }
    );

    assert.equal(accepted, true);
});

test('rejects state-changing requests without CSRF token', () => {

    const middleware = createCsrfProtection();

    const req = {
        method: 'POST',
        session: {},
        get() {
            return undefined;
        },
        body: {}
    };

    const res = response();

    middleware(
        req,
        res,
        () => assert.fail('CSRF should block')
    );

    assert.equal(res.statusCode, 403);
});

test('allows safe methods while issuing CSRF token', () => {

    const middleware = createCsrfProtection();

    const req = {
        method: 'GET',
        session: {},
        get() {
            return undefined;
        }
    };

    const res = response();
    let nextCalled = false;

    middleware(req, res, () => {
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.ok(req.session.csrfToken);
});

test('rate limits repeated authentication attempts', () => {

    const limiter = createAuthRateLimiter({
        windowMs: 60_000,
        max: 2
    });

    const req = {
        headers: {},
        ip: '203.0.113.10'
    };

    const first = response();
    const second = response();
    const third = response();

    let passed = 0;

    limiter(req, first, () => {
        passed += 1;
    });

    limiter(req, second, () => {
        passed += 1;
    });

    limiter(req, third, () => {
        passed += 1;
    });

    assert.equal(passed, 2);
    assert.equal(third.statusCode, 429);
});

test('configures trusted proxy in production', () => {

    const values = {};

    const app = {
        set(key, value) {
            values[key] = value;
        }
    };

    const result = configureTrustedProxy(app, {
        production: true,
        trustProxy: '1'
    });

    assert.equal(values['trust proxy'], 1);
    assert.equal(result.enabled, true);
});

test('MySQL session store set/get/destroy lifecycle', async () => {

    const rows = new Map();

    const database = {
        query(sql, params, callback) {

            if (sql.includes('INSERT INTO')) {

                rows.set(params[0], {
                    session_data: params[1],
                    expires_at: params[2]
                });

                return callback(null);
            }

            if (sql.includes('SELECT session_data')) {

                const row = rows.get(params[0]);

                if (
                    !row ||
                    row.expires_at <= params[1]
                ) {
                    return callback(null, []);
                }

                return callback(null, [row]);
            }

            if (sql.includes('DELETE FROM aibit_sessions')) {

                if (sql.includes('expires_at')) {

                    for (const [id, row] of rows) {
                        if (
                            row.expires_at <=
                            params[0]
                        ) {
                            rows.delete(id);
                        }
                    }

                    return callback(null);
                }

                rows.delete(params[0]);
                return callback(null);
            }

            return callback(null, []);
        }
    };

    const store = new MySQLSessionStore(database);

    await new Promise((resolve, reject) => {
        store.set(
            'abc',
            {
                cookie: {
                    expires: new Date(
                        Date.now() + 60_000
                    )
                },
                userId: '1'
            },
            error => error ? reject(error) : resolve()
        );
    });

    const loaded = await new Promise(
        (resolve, reject) => {
            store.get('abc', (error, data) =>
                error ? reject(error) : resolve(data)
            );
        }
    );

    assert.equal(loaded.userId, '1');

    await new Promise((resolve, reject) => {
        store.destroy('abc', error =>
            error ? reject(error) : resolve()
        );
    });

    const missing = await new Promise(
        (resolve, reject) => {
            store.get('abc', (error, data) =>
                error ? reject(error) : resolve(data)
            );
        }
    );

    assert.equal(missing, null);
});
