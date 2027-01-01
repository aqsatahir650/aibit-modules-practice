'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CLI = path.join(ROOT, 'packages', 'module-cli', 'bin', 'manage.js');
const REGISTRY_DIR = path.join(ROOT, 'packages', 'module-registry', 'registry');

function tempProject() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-multibranch-'));
}

function runCli(cwd, args) {
    return spawnSync(
        process.execPath,
        [CLI, ...args, '--registry-dir', REGISTRY_DIR],
        { cwd, encoding: 'utf8', windowsHide: true }
    );
}

function npmInstall(directory) {
    const result = spawnSync(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['ci', '--workspaces=false'],
        {
            cwd: directory,
            encoding: 'utf8',
            windowsHide: true,
            shell: process.platform === 'win32'
        }
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
}

async function readSettings(serverDir) {
    const mysql = require(require.resolve('mysql2/promise', { paths: [serverDir] }));
    const env = Object.fromEntries(
        fs.readFileSync(path.join(serverDir, '.env'), 'utf8')
            .split(/\r?\n/)
            .filter(line => line && !line.startsWith('#') && line.includes('='))
            .map(line => {
                const index = line.indexOf('=');
                return [line.slice(0, index), line.slice(index + 1)];
            })
    );
    const connection = await mysql.createConnection({
        host: env.MYSQL_HOST || '127.0.0.1',
        port: Number(env.MYSQL_PORT || 3306),
        user: env.MYSQL_USER || 'root',
        password: env.MYSQL_PASSWORD || '',
        database: env.MYSQL_DATABASE
    });
    try {
        const [featureRows] = await connection.query(
            'SELECT setting_value FROM solution_settings WHERE setting_key = ?',
            ['features']
        );
        const [businessRows] = await connection.query(
            'SELECT setting_value FROM solution_settings WHERE setting_key = ?',
            ['business']
        );
        return {
            connection,
            features: JSON.parse(featureRows[0].setting_value),
            business: JSON.parse(businessRows[0].setting_value)
        };
    } catch (error) {
        await connection.end();
        throw error;
    }
}

test('enabling salon.multibranch synchronizes feature flag and branch mode', async (t) => {
    const packageServer = path.join(ROOT, 'packages', 'salon-server');
    const mysqlProbe = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-multibranch-mysql-'));
    fs.cpSync(packageServer, mysqlProbe, { recursive: true });
    if (!fs.existsSync(path.join(mysqlProbe, 'node_modules', 'mysql2'))) {
        npmInstall(mysqlProbe);
    }
    const mysql = require(require.resolve('mysql2/promise', { paths: [mysqlProbe] }));

    let admin;
    try {
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || process.env.MYSQL_HOST || '127.0.0.1',
            user: process.env.DB_USER || process.env.MYSQL_USER || 'root',
            password: process.env.DB_PASSWORD || process.env.MYSQL_PASSWORD || ''
        });
        await admin.query('SELECT 1');
    } catch (error) {
        t.skip(error.message);
        return;
    }

    const dbName = `salon_branch_${crypto.randomBytes(4).toString('hex')}`;
    await admin.query(
        `CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    t.after(async () => {
        try {
            await admin.query(`DROP DATABASE \`${dbName}\``);
        } finally {
            await admin.end();
        }
    });

    const project = tempProject();
    const setup = runCli(project, [
        'setup', 'salon', '--apply', '--skip-install',
        '--targets=server',
        `--mysql-database=${dbName}`,
        '--features=salon.multibranch=false'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);

    const serverDir = path.join(project, 'apps', 'salon-server');
    npmInstall(serverDir);

    const migrated = runCli(project, ['migrate', 'salon', '--apply']);
    assert.equal(migrated.status, 0, migrated.stderr || migrated.stdout);

    let settings = await readSettings(serverDir);
    assert.equal(settings.features['salon.multibranch'], false);
    assert.equal(settings.business.branchMode, 'single');
    await settings.connection.end();

    const enable = runCli(project, [
        'feature', 'enable', 'salon', 'multibranch', '--apply'
    ]);
    assert.equal(enable.status, 0, enable.stderr || enable.stdout);

    settings = await readSettings(serverDir);
    assert.equal(settings.features['salon.multibranch'], true);
    assert.equal(settings.business.branchMode, 'multi');

    const listed = runCli(project, ['feature', 'list', 'salon']);
    assert.equal(listed.status, 0, listed.stderr || listed.stdout);
    const multiLine = listed.stdout
        .split(/\r?\n/)
        .find(line => line.includes('salon.multibranch'));
    assert.ok(multiLine, listed.stdout);
    assert.match(multiLine, /enabled/);
    assert.match(multiLine, /available/);
    assert.doesNotMatch(multiLine, /unverified/);

    await settings.connection.query(
        `INSERT INTO salons (
            id, name, slug, is_active, is_hq, salon_number, year, month, reference_id
        ) VALUES (?, ?, ?, 1, 0, 2, 2026, 12, ?)`,
        [
            crypto.randomUUID(),
            'Second Branch',
            `second-branch-${crypto.randomBytes(3).toString('hex')}`,
            `SAL-202612-${crypto.randomBytes(2).toString('hex')}`
        ]
    );
    await settings.connection.end();

    const blocked = runCli(project, [
        'feature', 'disable', 'salon', 'multibranch', '--apply'
    ]);
    assert.notEqual(blocked.status, 0);
    assert.match(
        blocked.stderr || blocked.stdout,
        /more than one active salon/
    );
    const record = JSON.parse(
        fs.readFileSync(path.join(project, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(record.features['salon.multibranch'], true);

    settings = await readSettings(serverDir);
    assert.equal(settings.features['salon.multibranch'], true);
    assert.equal(settings.business.branchMode, 'multi');
    await settings.connection.end();
});

test('salon enable/disable, update, and repair still preserve recorded selections', () => {
    const project = tempProject();
    const setup = runCli(project, [
        'setup', 'salon', '--apply', '--accept-feature-defaults', '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    const disable = runCli(project, [
        'feature', 'disable', 'salon', 'reviews', '--apply'
    ]);
    assert.equal(disable.status, 0, disable.stderr || disable.stdout);
    const customFile = path.join(project, 'apps', 'salon-web', 'src', 'App.jsx');
    fs.appendFileSync(customFile, '\n// client customization\n');
    const update = runCli(project, ['update', 'salon', '--apply', '--skip-install']);
    assert.equal(update.status, 0, update.stderr || update.stdout);
    const repair = runCli(project, ['repair', 'salon', '--apply', '--skip-install']);
    assert.equal(repair.status, 0, repair.stderr || repair.stdout);
    assert.match(fs.readFileSync(customFile, 'utf8'), /client customization/);
    const record = JSON.parse(
        fs.readFileSync(path.join(project, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(record.features['salon.reviews'], false);
    const enable = runCli(project, [
        'feature', 'enable', 'salon', 'reviews', '--apply'
    ]);
    assert.equal(enable.status, 0, enable.stderr || enable.stdout);
});
