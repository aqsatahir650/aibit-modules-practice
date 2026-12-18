const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const Module = require('node:module');
const { pathToFileURL } = require('node:url');

function envConfigured() {

    return Boolean(
        process.env.AIBIT_TEST_DATABASE_URL ||
        process.env.AIBIT_TEST_DB_NAME ||
        (
            process.env.DB_HOST &&
            process.env.DB_USER &&
            process.env.DB_NAME &&
            process.env.AIBIT_ALLOW_HTTP_DB_TESTS === '1'
        )
    );
}

function request(server, method, urlPath, {
    body,
    headers = {},
    cookies = ''
} = {}) {

    return new Promise((resolve, reject) => {

        const address = server.address();

        const req = http.request({
            hostname: '127.0.0.1',
            port: address.port,
            path: urlPath,
            method,
            headers: {
                'content-type': 'application/json',
                cookie: cookies,
                ...headers
            }
        }, res => {

            const chunks = [];

            res.on('data', chunk => chunks.push(chunk));

            res.on('end', () => {

                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    body: Buffer.concat(chunks)
                        .toString('utf8'),
                    cookies:
                        res.headers['set-cookie'] || []
                });
            });
        });

        req.on('error', reject);

        if (body !== undefined) {
            req.write(JSON.stringify(body));
        }

        req.end();
    });
}

function cookieJar(responses) {

    const map = new Map();

    for (const response of responses) {

        for (const entry of response.cookies || []) {

            const pair = entry.split(';')[0];
            const idx = pair.indexOf('=');

            if (idx === -1) {
                continue;
            }

            map.set(
                pair.slice(0, idx),
                pair.slice(idx + 1)
            );
        }
    }

    return [...map.entries()]
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
}

test('authentication HTTP endpoints', async t => {

    if (!envConfigured()) {

        t.skip(
            'Set AIBIT_TEST_DB_NAME to a disposable MySQL database to run HTTP integration tests.'
        );

        return;
    }

    let mysql;

    try {
        mysql = require('mysql');
    } catch {
        mysql = require('mysql2');
    }

    const databaseName =
        process.env.AIBIT_TEST_DB_NAME ||
        process.env.DB_NAME;

        const connection = mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1',
            port: Number(process.env.DB_PORT || 3306),
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            database: databaseName,
            multipleStatements: true
        });

    await new Promise((resolve, reject) => {
        connection.connect(error =>
            error ? reject(error) : resolve()
        );
    });

    const migrationsDir = path.join(
        __dirname,
        '..',
        '..',
        'packages',
        'module-registry',
        'registry',
        'auth',
        'migrations'
    );

    for (const name of fs.readdirSync(migrationsDir)
        .filter(item => item.endsWith('.sql'))
        .sort()
    ) {

        const sql = fs.readFileSync(
            path.join(migrationsDir, name),
            'utf8'
        );

        await new Promise((resolve, reject) => {
            connection.query(sql, error =>
                error ? reject(error) : resolve()
            );
        });
    }

    const express = (await import('express')).default;

    const coreRoot = path.join(
        __dirname,
        '..',
        '..',
        'packages',
        'core-node'
    );

    const originalResolve =
        Module._resolveFilename;

    Module._resolveFilename = function (
        request,
        parent,
        isMain,
        options
    ) {

        if (
            request ===
            '@aqsatahir650/practice-core-node'
        ) {
            return path.join(
                coreRoot,
                'src',
                'index.js'
            );
        }

        return originalResolve.call(
            this,
            request,
            parent,
            isMain,
            options
        );
    };

    try {

        const authPath = pathToFileURL(
            path.join(
                __dirname,
                '..',
                '..',
                'packages',
                'module-registry',
                'registry',
                'auth',
                'backend',
                'index.js'
            )
        ).href;

        const {
            mountAuthModule
        } = await import(authPath);

        const app = express();

        app.use(express.json());

        mountAuthModule(app, {
            database: connection,
            sessionSecret: 'a'.repeat(64),
            production: false,
            routePrefix: '/auth'
        });

        const server = http.createServer(app);

        await new Promise(resolve =>
            server.listen(0, '127.0.0.1', resolve)
        );

        try {

            const csrf = await request(
                server,
                'GET',
                '/auth/csrf'
            );

            assert.equal(csrf.status, 200);

            const csrfToken = JSON.parse(csrf.body)
                .csrfToken;

            let cookies = cookieJar([csrf]);

            const weak = await request(
                server,
                'POST',
                '/auth/signup',
                {
                    cookies,
                    headers: {
                        'x-csrf-token': csrfToken
                    },
                    body: {
                        username: 'user1',
                        password: 'short'
                    }
                }
            );

            assert.equal(weak.status, 400);

            const username = `user_${Date.now()}`;

            const signup = await request(
                server,
                'POST',
                '/auth/signup',
                {
                    cookies,
                    headers: {
                        'x-csrf-token': csrfToken
                    },
                    body: {
                        username,
                        password: 'ValidPass123'
                    }
                }
            );

            assert.equal(signup.status, 200);

            const duplicate = await request(
                server,
                'POST',
                '/auth/signup',
                {
                    cookies,
                    headers: {
                        'x-csrf-token': csrfToken
                    },
                    body: {
                        username,
                        password: 'ValidPass123'
                    }
                }
            );

            assert.equal(duplicate.status, 409);

            const failedLogin = await request(
                server,
                'POST',
                '/auth/login',
                {
                    cookies,
                    headers: {
                        'x-csrf-token': csrfToken
                    },
                    body: {
                        username,
                        password: 'WrongPass123'
                    }
                }
            );

            assert.equal(failedLogin.status, 401);

            const login = await request(
                server,
                'POST',
                '/auth/login',
                {
                    cookies,
                    headers: {
                        'x-csrf-token': csrfToken
                    },
                    body: {
                        username,
                        password: 'ValidPass123'
                    }
                }
            );

            assert.equal(login.status, 200);

            cookies = cookieJar([csrf, login]);

            const loginBody = JSON.parse(login.body);

            assert.equal(
                loginBody.user.role,
                'customer'
            );

            assert.equal(
                loginBody.user.permissions.includes(
                    'auth.admin'
                ),
                false
            );

            const me = await request(
                server,
                'GET',
                '/auth/me',
                { cookies }
            );

            assert.equal(me.status, 200);

            const unauthorized = await request(
                server,
                'GET',
                '/auth/me'
            );

            assert.equal(unauthorized.status, 401);

            const csrfMissing = await request(
                server,
                'POST',
                '/auth/logout',
                { cookies }
            );

            assert.equal(csrfMissing.status, 403);

            const logoutToken =
                loginBody.csrfToken || csrfToken;

            const logout = await request(
                server,
                'POST',
                '/auth/logout',
                {
                    cookies,
                    headers: {
                        'x-csrf-token': logoutToken
                    }
                }
            );

            assert.equal(logout.status, 200);

            const meAfter = await request(
                server,
                'GET',
                '/auth/me',
                { cookies }
            );

            assert.equal(meAfter.status, 401);

        } finally {

            await new Promise(resolve =>
                server.close(resolve)
            );
        }

    } finally {

        Module._resolveFilename = originalResolve;
        connection.end();
    }
});
