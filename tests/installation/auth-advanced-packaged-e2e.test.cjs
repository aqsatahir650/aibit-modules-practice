/**
 * End-to-end validation against PACKAGED CLI + registry artifacts.
 * Uses disposable projects and a dedicated MySQL test database when available.
 *
 * PowerShell-compatible feature selection (explicit =true/=false):
 *   aibit setup auth-advanced --apply --features "login=true,email-login=true,signup=false"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const RELEASES = path.join(ROOT, 'releases');

const CLI_TGZ = path.join(
    RELEASES,
    'aqsatahir650-practice-module-cli-3.0.0.tgz'
);
const REGISTRY_TGZ = path.join(
    RELEASES,
    'aqsatahir650-practice-module-registry-3.0.0.tgz'
);

const ADVANCED_FEATURES = Object.keys(
    JSON.parse(
        fs.readFileSync(
            path.join(
                ROOT,
                'registry',
                'auth-advanced',
                'module.json'
            ),
            'utf8'
        )
    ).features
);

function haveArtifacts() {
    return fs.existsSync(CLI_TGZ) && fs.existsSync(REGISTRY_TGZ);
}

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function resolveNpm() {
    const candidates = [
        process.env.npm_execpath,
        path.join(
            path.dirname(process.execPath),
            'node_modules/npm/bin/npm-cli.js'
        )
    ].filter(Boolean);

    return candidates.find(
        file => fs.existsSync(file) && /npm-cli\.js$/i.test(file)
    );
}

function npmPackInstall(tgz, cwd) {
    const npmCli = resolveNpm();
    assert.ok(npmCli, 'npm-cli.js required');

    const result = spawnSync(
        process.execPath,
        [npmCli, 'install', tgz, '--no-save', '--no-fund', '--no-audit'],
        {
            cwd,
            encoding: 'utf8',
            windowsHide: true,
            env: { ...process.env, npm_config_fund: 'false' },
            timeout: 180000
        }
    );

    if (result.status !== 0) {
        throw new Error(
            `npm install ${path.basename(tgz)} failed:\n` +
            `${result.stdout}\n${result.stderr}`
        );
    }
}

function featureSpec(enabledIds) {
    const enabled = new Set(enabledIds);

    return ADVANCED_FEATURES.map(id =>
        `${id}=${enabled.has(id) ? 'true' : 'false'}`
    ).join(',');
}

function createClientProject() {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-adv-e2e-')
    );
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    write(
        path.join(client, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            scripts: { build: 'next build' },
            dependencies: {
                next: '15.1.0',
                react: '19.0.0',
                'react-dom': '19.0.0',
                'react-hook-form': '7.56.1',
                zod: '3.24.2'
            }
        }, null, 2)
    );

    write(
        path.join(client, 'next.config.mjs'),
        'const nextConfig = { eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } };\nexport default nextConfig;\n'
    );

    write(
        path.join(client, 'src', 'app', 'layout.jsx'),
        'export default function RootLayout({ children }) {\n' +
        '  return (<html lang="en"><body>{children}</body></html>);\n' +
        '}\n'
    );

    write(
        path.join(client, 'src', 'app', 'page.jsx'),
        'export default function Home(){ return <main>Home</main>; }\n'
    );

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'commonjs',
            dependencies: {
                express: '^5.0.0',
                mysql2: '^3.14.0',
                dotenv: '^16.4.0',
                'cookie-parser': '^1.4.6',
                cors: '^2.8.5',
                helmet: '^8.0.0',
                jose: '^6.0.10',
                argon2: '^0.44.0',
                zod: '^3.24.2',
                multer: '^2.0.0',
                nodemailer: '^7.0.3',
                otpauth: '^9.4.0',
                qrcode: '^1.5.4',
                '@simplewebauthn/server': '^13.0.0'
            }
        }, null, 2)
    );

    write(
        path.join(server, 'src', 'index.js'),
        "require('dotenv').config();\n" +
        "const express = require('express');\n" +
        'const app = express();\n' +
        'const PORT = process.env.PORT || 4000;\n' +
        'app.get(\'/health\', (_req, res) => res.json({ ok: true }));\n' +
        'app.use((_req, res) => res.status(404).json({ error: \'Not found\' }));\n' +
        'if (require.main === module) {\n' +
        '  app.listen(PORT, () => {});\n' +
        '}\n' +
        'module.exports = app;\n'
    );

    const dbName =
        'aibit_adv_' +
        crypto.randomBytes(4).toString('hex');

    write(
        path.join(server, '.env'),
        [
            'DB_HOST=127.0.0.1',
            'DB_USER=root',
            'DB_PASSWORD=',
            `DB_NAME=${dbName}`,
            'APP_URL=http://localhost:3000',
            'AUTH_TABLE_PREFIX=auth_',
            'NODE_ENV=test',
            ''
        ].join('\n')
    );

    write(
        path.join(root, 'package.json'),
        JSON.stringify({ name: 'host', private: true }, null, 2)
    );

    return { root, client, server, dbName };
}

function unpackRegistry(projectRoot) {
    const registryDir = path.join(projectRoot, '.aibit-registry');
    fs.mkdirSync(registryDir, { recursive: true });

    const unpack = spawnSync(
        'tar',
        ['-xzf', REGISTRY_TGZ, '-C', registryDir],
        { encoding: 'utf8', windowsHide: true }
    );

    assert.equal(unpack.status, 0, unpack.stderr);

    return path.join(registryDir, 'package', 'registry');
}

function aibitBin(projectRoot) {
    return path.join(
        projectRoot,
        'node_modules',
        '@aqsatahir650',
        'practice-module-cli',
        'bin',
        'manage.js'
    );
}

function runAibit(projectRoot, args) {
    return spawnSync(
        process.execPath,
        [aibitBin(projectRoot), ...args],
        {
            cwd: projectRoot,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 300000,
            env: { ...process.env }
        }
    );
}

async function withMysql(fn) {
    let mysql;
    try {
        mysql = require('mysql2/promise');
    } catch {
        return { skipped: true, reason: 'mysql2 missing' };
    }

    let admin;
    try {
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || ''
        });
        await admin.query('SELECT 1');
    } catch (error) {
        return { skipped: true, reason: error.message };
    }

    try {
        return await fn(admin);
    } finally {
        try {
            await admin.end();
        } catch {
            // ignore
        }
    }
}

test(
    'packaged CLI+registry: minimal install, migrate, prefix, repair, feature enable',
    async (t) => {

        if (!haveArtifacts()) {
            t.skip(
                'Release artifacts for CLI 3.0.0 / registry 3.0.0 are missing; run release:prepare first'
            );
            return;
        }

        const mysqlResult = await withMysql(async (admin) => {
            const project = createClientProject();

            try {
                await admin.query(
                    `CREATE DATABASE IF NOT EXISTS \`${project.dbName}\``
                );

                npmPackInstall(CLI_TGZ, project.root);

                // Confirm aibit executable ships in the package.
                const pkgJson = JSON.parse(
                    fs.readFileSync(
                        path.join(
                            project.root,
                            'node_modules',
                            '@aqsatahir650',
                            'practice-module-cli',
                            'package.json'
                        ),
                        'utf8'
                    )
                );
                assert.equal(pkgJson.bin?.aibit, 'bin/manage.js');
                assert.equal(pkgJson.version, '3.0.0');

                const registryRoot = unpackRegistry(project.root);
                const npmCli = resolveNpm();

                for (const cwd of [project.client, project.server]) {
                    const npmInstall = spawnSync(
                        process.execPath,
                        [
                            npmCli,
                            'install',
                            '--no-fund',
                            '--no-audit',
                            '--ignore-scripts'
                        ],
                        {
                            cwd,
                            encoding: 'utf8',
                            windowsHide: true,
                            timeout: 600000
                        }
                    );

                    if (npmInstall.status !== 0) {
                        return {
                            skipped: true,
                            reason:
                                `npm install failed in ${path.basename(cwd)}: ` +
                                (npmInstall.stderr ||
                                    npmInstall.stdout).slice(0, 500)
                        };
                    }
                }

                const minimal = featureSpec([
                    'login',
                    'email-login'
                ]);

                const setup = runAibit(project.root, [
                    'setup',
                    'auth-advanced',
                    '--features',
                    minimal,
                    '--apply',
                    '--accept-feature-defaults',
                    '--approve-deps',
                    '--registry-dir',
                    registryRoot
                ]);

                assert.equal(
                    setup.status,
                    0,
                    setup.stdout + '\n' + setup.stderr
                );

                assert.ok(
                    fs.existsSync(
                        path.join(
                            project.client,
                            'src',
                            'modules',
                            'auth-advanced',
                            'index.js'
                        )
                    )
                );

                assert.equal(
                    fs.existsSync(
                        path.join(
                            project.client,
                            'src',
                            'modules',
                            'auth-admin'
                        )
                    ),
                    false
                );

                const installation = JSON.parse(
                    fs.readFileSync(
                        path.join(
                            project.client,
                            'aibit-integration',
                            'auth-advanced',
                            'installation.json'
                        ),
                        'utf8'
                    )
                );

                assert.equal(
                    installation.migrations?.tablePrefix,
                    'auth_'
                );
                assert.equal(
                    installation.features?.login,
                    true
                );
                assert.equal(
                    installation.features?.signup,
                    false
                );
                assert.equal(
                    Object.keys(installation.features || {}).length,
                    ADVANCED_FEATURES.length
                );

                const entry = fs.readFileSync(
                    path.join(project.server, 'src', 'index.js'),
                    'utf8'
                );

                assert.match(entry, /createAuthModule/);
                assert.match(entry, /tablePrefix: 'auth_'/);
                assert.match(entry, /'signup': false/);
                assert.match(entry, /'login': true/);

                const migrateDry = runAibit(project.root, [
                    'migrate',
                    'auth-advanced',
                    '--registry-dir',
                    registryRoot
                ]);

                assert.equal(
                    migrateDry.status,
                    0,
                    migrateDry.stdout + migrateDry.stderr
                );
                assert.match(migrateDry.stdout, /Table prefix:\s*auth_/);

                const migrateApply = runAibit(project.root, [
                    'migrate',
                    'auth-advanced',
                    '--apply',
                    '--registry-dir',
                    registryRoot
                ]);

                assert.equal(
                    migrateApply.status,
                    0,
                    migrateApply.stdout + migrateApply.stderr
                );

                const [tables] = await admin.query(
                    `SHOW TABLES FROM \`${project.dbName}\``
                );
                const tableNames = tables.map(
                    row => Object.values(row)[0]
                );
                assert.ok(
                    tableNames.includes('auth_users'),
                    JSON.stringify(tableNames)
                );

                // Load-check createAuthModule from the installed backend copy.
                const backendIndex = path.join(
                    project.server,
                    'modules',
                    'auth-advanced',
                    'index.js'
                );
                const loadScript = path.join(
                    project.server,
                    'aibit-load-check.mjs'
                );
                const featuresLiteral = JSON.stringify(
                    installation.features
                );

                write(
                    loadScript,
                    'import { pathToFileURL } from \'node:url\';\n' +
                    `const { createAuthModule } = await import(pathToFileURL(${JSON.stringify(backendIndex)}).href);\n` +
                    'if (typeof createAuthModule !== \'function\') process.exit(2);\n' +
                    'const auth = createAuthModule({\n' +
                    '  pool: null,\n' +
                    '  config: {\n' +
                    '    nodeEnv: \'test\',\n' +
                    '    appUrl: \'http://localhost:3000\',\n' +
                    '    csrf: { enabled: false },\n' +
                    '    email: { provider: \'test\' },\n' +
                    '    tablePrefix: \'auth_\',\n' +
                    `    features: ${featuresLiteral}\n` +
                    '  }\n' +
                    '});\n' +
                    'if (auth.config.features.signup !== false) process.exit(3);\n' +
                    'if (auth.config.identifiers.email !== true) process.exit(4);\n' +
                    'if (auth.config.identifiers.phone !== false) process.exit(5);\n' +
                    'console.log(\'ok\');\n'
                );

                const loadCheck = spawnSync(
                    process.execPath,
                    [loadScript],
                    {
                        cwd: project.server,
                        encoding: 'utf8',
                        windowsHide: true,
                        timeout: 60000
                    }
                );

                assert.equal(
                    loadCheck.status,
                    0,
                    loadCheck.stdout + loadCheck.stderr
                );

                const loginFile = path.join(
                    project.client,
                    'src',
                    'modules',
                    'auth-advanced',
                    'components',
                    'forms',
                    'LoginForm.jsx'
                );
                const before = fs.readFileSync(loginFile, 'utf8');
                fs.writeFileSync(
                    loginFile,
                    before + '\n/* CLIENT_CUSTOM_MARKER */\n'
                );

                const repair = runAibit(project.root, [
                    'repair',
                    'auth-advanced',
                    '--apply',
                    '--registry-dir',
                    registryRoot
                ]);

                assert.equal(
                    repair.status,
                    0,
                    repair.stdout + repair.stderr
                );
                assert.match(
                    fs.readFileSync(loginFile, 'utf8'),
                    /CLIENT_CUSTOM_MARKER/
                );

                for (const featureId of [
                    'signup',
                    'forgot-password',
                    'reset-password',
                    'profile-management',
                    'session-management'
                ]) {
                    const enable = runAibit(project.root, [
                        'feature',
                        'enable',
                        'auth-advanced',
                        featureId,
                        '--apply',
                        '--registry-dir',
                        registryRoot
                    ]);

                    assert.equal(
                        enable.status,
                        0,
                        `${featureId}:\n${enable.stdout}\n${enable.stderr}`
                    );
                }

                assert.ok(
                    fs.existsSync(
                        path.join(
                            project.client,
                            'src',
                            'modules',
                            'auth-advanced',
                            'components',
                            'forms',
                            'RegisterForm.jsx'
                        )
                    )
                );

                assert.match(
                    fs.readFileSync(loginFile, 'utf8'),
                    /CLIENT_CUSTOM_MARKER/
                );

                // Module update / repair must keep client customizations.
                const update = runAibit(project.root, [
                    'update',
                    'auth-advanced',
                    '--apply',
                    '--registry-dir',
                    registryRoot
                ]);

                assert.equal(
                    update.status,
                    0,
                    update.stdout + update.stderr
                );
                assert.match(
                    fs.readFileSync(loginFile, 'utf8'),
                    /CLIENT_CUSTOM_MARKER/
                );

                // Advanced + admin: enabling admin-user-management installs
                // the auth-admin target (separate admin SPA remains a
                // documented limitation).
                const enableAdmin = runAibit(project.root, [
                    'feature',
                    'enable',
                    'auth-advanced',
                    'admin-user-management',
                    '--apply',
                    '--registry-dir',
                    registryRoot
                ]);

                assert.equal(
                    enableAdmin.status,
                    0,
                    enableAdmin.stdout + enableAdmin.stderr
                );

                assert.ok(
                    fs.existsSync(
                        path.join(
                            project.client,
                            'src',
                            'modules',
                            'auth-admin'
                        )
                    )
                );

                return { ok: true };
            } finally {
                try {
                    await admin.query(
                        `DROP DATABASE IF EXISTS \`${project.dbName}\``
                    );
                } catch {
                    // ignore
                }
                fs.rmSync(project.root, {
                    recursive: true,
                    force: true
                });
            }
        });

        if (mysqlResult?.skipped) {
            t.skip(mysqlResult.reason);
            return;
        }

        assert.equal(mysqlResult.ok, true);
    }
);
