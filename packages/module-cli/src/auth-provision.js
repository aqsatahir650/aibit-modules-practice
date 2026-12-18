const fs = require('node:fs');
const path = require('node:path');

const {
    isInteractiveTerminal
} = require('./terminal');

function requireFrom(packageName, fromDir) {

    return require(
        require.resolve(packageName, {
            paths: [fromDir, __dirname]
        })
    );
}

async function hashPassword(password, backendDir) {

    const bcrypt = requireFrom('bcryptjs', backendDir);
    return bcrypt.hash(password, 12);
}

function loadBackendEnv(backendDir) {

    const envFile = path.join(backendDir, '.env');

    if (!fs.existsSync(envFile)) {
        throw new Error(
            'Backend .env is required for user provisioning'
        );
    }

    const { parseEnv } = require('./environment');

    return parseEnv(
        fs.readFileSync(envFile, 'utf8')
    );
}

async function createAuthUser({
    backendDir,
    username,
    password,
    role = 'customer',
    database = null
} = {}) {

    if (!username || !password) {
        throw new Error(
            'Username and password are required'
        );
    }

    if (
        typeof password !== 'string' ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {
        throw new Error(
            'Password must be 8-72 UTF-8 bytes'
        );
    }

    const allowedRoles = new Set([
        'customer',
        'admin',
        'user'
    ]);

    const normalizedRole =
        role === 'user' ? 'customer' : role;

    if (!allowedRoles.has(normalizedRole)) {
        throw new Error(
            `Unsupported role: ${role}`
        );
    }

    let connection = database;
    let shouldClose = false;

    if (!connection) {

        const values = loadBackendEnv(backendDir);
        const mysql2 = requireFrom('mysql2', backendDir);

        connection = await mysql2.createConnection({
            host:
                values.DB_HOST ||
                values.MYSQL_HOST ||
                '127.0.0.1',
            port: Number(
                values.DB_PORT ||
                values.MYSQL_PORT ||
                3306
            ),
            user:
                values.DB_USER ||
                values.MYSQL_USER,
            password:
                values.DB_PASSWORD ||
                values.MYSQL_PASSWORD ||
                '',
            database:
                values.DB_NAME ||
                values.MYSQL_DATABASE ||
                values.MYSQL_DB
        });

        shouldClose = true;
    }

    try {

        const [existing] = await connection.query(
            'SELECT userId FROM users WHERE username = ? LIMIT 1',
            [username]
        );

        if (existing.length) {
            throw new Error(
                `User already exists: ${username}`
            );
        }

        const passwordHash = await hashPassword(
            password,
            backendDir
        );

        const [result] = await connection.query(
            'INSERT INTO users (username, password) VALUES (?, ?)',
            [username, passwordHash]
        );

        const userId = result.insertId;

        const roleName =
            normalizedRole === 'admin'
                ? 'admin'
                : 'customer';

        const [roles] = await connection.query(
            'SELECT role_id FROM aibit_roles WHERE role_name = ? LIMIT 1',
            [roleName]
        );

        if (roles.length) {

            await connection.query(
                'INSERT IGNORE INTO aibit_user_roles (user_id, role_id) VALUES (?, ?)',
                [userId, roles[0].role_id]
            );
        }

        return {
            id: userId,
            username,
            role: roleName
        };

    } finally {

        if (shouldClose && connection) {
            await connection.end();
        }
    }
}

async function promptCreateAuthUser(backendDir) {

    if (!isInteractiveTerminal()) {
        throw new Error(
            'Interactive user provisioning requires a TTY. ' +
            'Use: aibit auth create-user --username <name> --password-env AIBIT_USER_PASSWORD'
        );
    }

    const { input, password, confirm } =
        await import('@inquirer/prompts');

    const username = await input({
        message: 'Username:',
        validate: value =>
            String(value || '').trim().length > 0 ||
            'Username is required'
    });

    const first = await password({
        message: 'Password:',
        mask: '*'
    });

    const second = await password({
        message: 'Confirm password:',
        mask: '*'
    });

    if (first !== second) {
        throw new Error('Passwords do not match');
    }

    let role = 'customer';

    const grantAdmin = await confirm({
        message:
            'Grant administrative role? (default: customer)',
        default: false
    });

    if (grantAdmin) {
        role = 'admin';
    }

    return createAuthUser({
        backendDir,
        username: username.trim(),
        password: first,
        role
    });
}

module.exports = {
    createAuthUser,
    promptCreateAuthUser,
    hashPassword
};
