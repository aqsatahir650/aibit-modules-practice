import test from 'node:test';

import assert from 'node:assert/strict';

import {

    hashPassword,

    verifyPassword,

    createSessionMiddleware,

    requireAuthentication,

    requirePermission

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