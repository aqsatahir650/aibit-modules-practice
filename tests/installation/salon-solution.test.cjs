const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CLI = path.join(ROOT, 'packages', 'module-cli', 'bin', 'manage.js');
const REGISTRY_DIR = path.join(ROOT, 'packages', 'module-registry', 'registry');

const {
    loadRegistry,
    loadModule,
    loadSolution,
    listSolutions
} = require('../../packages/module-cli/src/source-registry');

function tempProject() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-salon-'));
}

function runCli(cwd, args, extraEnv = {}) {
    return spawnSync(process.execPath, [CLI, ...args, '--registry-dir', REGISTRY_DIR], {
        cwd,
        encoding: 'utf8',
        windowsHide: true,
        env: { ...process.env, ...extraEnv }
    });
}

function walkFiles(directory, relative = '') {
    const files = [];
    if (!fs.existsSync(directory)) {
        return files;
    }
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const next = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            files.push(...walkFiles(path.join(directory, entry.name), next));
        } else {
            files.push(next);
        }
    }
    return files;
}

function assertNoSensitiveFiles(directory) {
    const files = walkFiles(directory);
    for (const file of files) {
        const base = path.basename(file);
        assert.notEqual(base, '.env');
        assert.notEqual(base, '.env.local');
        assert.equal(/dump.*\.sql$/i.test(base), false, file);
        assert.equal(/credentials.*\.json$/i.test(base), false, file);
        assert.equal(base.endsWith('.zip'), false, file);
        assert.equal(file.includes('node_modules/'), false, file);
    }
}

function npmInstall(directory) {
    const result = spawnSync(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['ci', '--workspaces=false'],
        { cwd: directory, encoding: 'utf8', windowsHide: true, shell: process.platform === 'win32' }
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('registry exposes salon as a complete business solution', () => {
    const registry = loadRegistry(REGISTRY_DIR);
    const solutions = listSolutions(registry);
    assert.equal(solutions.some(item => item.name === 'salon'), true);
    const salon = loadSolution(registry, 'salon');
    assert.equal(salon.manifest.kind, 'complete-business-solution');
    assert.equal(salon.catalog.features.length, 28);
    assert.equal(salon.catalog.features.filter(item => item.required).length, 9);
    const auth = loadModule(registry, 'auth-advanced');
    assert.equal(auth.manifest.name, 'auth-advanced');
    assert.equal(auth.manifest.version, '1.2.6');
});

test('salon packages exclude sensitive files and destructive scripts', () => {
    for (const name of ['salon-web', 'salon-admin', 'salon-server']) {
        assertNoSensitiveFiles(path.join(ROOT, 'packages', name));
    }
    assert.equal(
        fs.existsSync(path.join(ROOT, 'packages', 'salon-server', 'scripts', 'bootstrap.ts')),
        true
    );
    assert.equal(
        fs.existsSync(path.join(ROOT, 'packages', 'salon-server', 'scripts', 'demo-seed.cjs')),
        false
    );
    assert.equal(
        fs.existsSync(path.join(ROOT, 'packages', 'salon-server', 'database', 'seeds')),
        false
    );
});

test('fresh complete salon installation writes source, env, and feature state', () => {
    const project = tempProject();
    const result = runCli(project, [
        'setup', 'salon', '--apply', '--accept-feature-defaults', '--skip-install'
    ]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.existsSync(path.join(project, 'apps', 'salon-web', 'package.json')), true);
    assert.equal(fs.existsSync(path.join(project, 'apps', 'salon-admin', 'package.json')), true);
    assert.equal(fs.existsSync(path.join(project, 'apps', 'salon-server', 'src', 'server.ts')), true);
    const webEnv = fs.readFileSync(path.join(project, 'apps', 'salon-web', '.env'), 'utf8');
    const adminEnv = fs.readFileSync(path.join(project, 'apps', 'salon-admin', '.env'), 'utf8');
    const serverEnv = fs.readFileSync(path.join(project, 'apps', 'salon-server', '.env'), 'utf8');
    assert.match(webEnv, /VITE_API_URL=http:\/\/localhost:4000/);
    assert.match(adminEnv, /NEXT_PUBLIC_API_URL=http:\/\/localhost:4000/);
    assert.match(serverEnv, /JWT_ACCESS_SECRET=[a-f0-9]{64}/);
    assert.match(serverEnv, /CORS_ORIGINS=/);
    const record = JSON.parse(
        fs.readFileSync(path.join(project, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(record.features['salon.runtime'], true);
    assert.equal(record.features['salon.demo'], false);
    assert.equal(record.providers.stripe, 'unconfigured');
    assert.equal(record.providers.smtp, 'unconfigured');
    assert.equal(record.providers.google, 'unconfigured');
});

test('minimum-feature and full-feature salon selections persist correctly', () => {
    const minProject = tempProject();
    const optionalOff = [
        'salon.multibranch=false',
        'salon.cart=false',
        'salon.packages=false',
        'salon.payments.online=false',
        'salon.payments.deposits=false',
        'salon.pos=false',
        'salon.reviews=false',
        'salon.favorites=false',
        'salon.notifications=false',
        'salon.reminders=false',
        'salon.campaigns=false',
        'salon.coupons=false',
        'salon.reports=false',
        'salon.insights=false',
        'salon.theme=false',
        'salon.support=false',
        'salon.oauth.google=false',
        'salon.website.content=false',
        'salon.demo=false'
    ].join(',');
    const min = runCli(minProject, [
        'setup', 'salon', '--apply', '--skip-install', `--features=${optionalOff}`
    ]);
    assert.equal(min.status, 0, min.stderr || min.stdout);
    const minRecord = JSON.parse(
        fs.readFileSync(path.join(minProject, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(minRecord.features['salon.booking'], true);
    assert.equal(minRecord.features['salon.reviews'], false);
    assert.equal(
        fs.existsSync(path.join(minProject, 'apps', 'salon-web', 'src', 'components', 'Reviews.jsx')),
        true
    );

    const fullProject = tempProject();
    const full = runCli(fullProject, [
        'setup', 'salon', '--apply', '--skip-install',
        '--features=salon.demo=true,salon.reviews=true'
    ]);
    assert.equal(full.status, 0, full.stderr || full.stdout);
    const fullRecord = JSON.parse(
        fs.readFileSync(path.join(fullProject, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(fullRecord.features['salon.demo'], true);
    assert.equal(fullRecord.features['salon.reviews'], true);
});

test('independent website install requires a compatible salon backend', () => {
    const project = tempProject();
    const blocked = runCli(project, [
        'setup', 'salon', '--apply', '--skip-install', '--targets=web'
    ]);
    assert.notEqual(blocked.status, 0);
    const allowed = runCli(project, [
        'setup', 'salon', '--apply', '--skip-install', '--targets=web',
        '--backend-url=http://localhost:4000'
    ]);
    assert.equal(allowed.status, 0, allowed.stderr || allowed.stdout);
    assert.equal(fs.existsSync(path.join(project, 'apps', 'salon-web', 'index.html')), true);
    assert.equal(fs.existsSync(path.join(project, 'apps', 'salon-server')), false);
});

test('required salon features cannot be disabled and optional features can toggle', () => {
    const project = tempProject();
    const setup = runCli(project, [
        'setup', 'salon', '--apply', '--accept-feature-defaults', '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    const required = runCli(project, [
        'feature', 'disable', 'salon', 'salon.booking', '--apply'
    ]);
    assert.notEqual(required.status, 0);
    const disable = runCli(project, [
        'feature', 'disable', 'salon', 'reviews', '--apply'
    ]);
    assert.equal(disable.status, 0, disable.stderr || disable.stdout);
    let record = JSON.parse(
        fs.readFileSync(path.join(project, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(record.features['salon.reviews'], false);
    const enable = runCli(project, [
        'feature', 'enable', 'salon', 'reviews', '--apply'
    ]);
    assert.equal(enable.status, 0, enable.stderr || enable.stdout);
    record = JSON.parse(
        fs.readFileSync(path.join(project, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(record.features['salon.reviews'], true);
});

test('salon update and repair preserve customizations and disabled features', () => {
    const project = tempProject();
    const setup = runCli(project, [
        'setup', 'salon', '--apply', '--accept-feature-defaults', '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    runCli(project, ['feature', 'disable', 'salon', 'reviews', '--apply']);
    const customFile = path.join(project, 'apps', 'salon-web', 'src', 'App.jsx');
    fs.appendFileSync(customFile, '\n// client customization\n');
    const update = runCli(project, ['update', 'salon', '--apply', '--skip-install']);
    assert.equal(update.status, 0, update.stderr || update.stdout);
    assert.match(fs.readFileSync(customFile, 'utf8'), /client customization/);
    const repair = runCli(project, ['repair', 'salon', '--apply', '--skip-install']);
    assert.equal(repair.status, 0, repair.stderr || repair.stdout);
    const record = JSON.parse(
        fs.readFileSync(path.join(project, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(record.features['salon.reviews'], false);
});

test('salon conflicts with installed auth-advanced tracking', () => {
    const project = tempProject();
    fs.mkdirSync(path.join(project, '.aibit', 'auth-advanced'), { recursive: true });
    const result = runCli(project, [
        'setup', 'salon', '--apply', '--accept-feature-defaults', '--skip-install'
    ]);
    assert.notEqual(result.status, 0);
});

test('installed Fastify salon server migrates, bootstraps, and starts', async (t) => {
    const packageServer = path.join(ROOT, 'packages', 'salon-server');
    const mysqlProbe = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-salon-mysql-'));
    fs.cpSync(packageServer, mysqlProbe, { recursive: true });
    if (!fs.existsSync(path.join(mysqlProbe, 'node_modules', 'mysql2'))) {
        npmInstall(mysqlProbe);
    }
    const mysql = require(require.resolve('mysql2/promise', {
        paths: [mysqlProbe]
    }));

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

    const dbName = `salon_cli_${crypto.randomBytes(4).toString('hex')}`;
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
        'setup', 'salon', '--apply', '--accept-feature-defaults',
        '--targets=server', `--mysql-database=${dbName}`, '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    const serverDir = path.join(project, 'apps', 'salon-server');
    npmInstall(serverDir);

    const preview = runCli(project, ['migrate', 'salon']);
    assert.equal(preview.status, 0, preview.stderr || preview.stdout);
    const migrated = runCli(project, ['migrate', 'salon', '--apply']);
    assert.equal(migrated.status, 0, migrated.stderr || migrated.stdout);

    const envFile = path.join(serverDir, '.env');
    let env = fs.readFileSync(envFile, 'utf8');
    const portMatch = env.match(/^PORT=(\d+)/m);
    let port = Number(portMatch ? portMatch[1] : 4000);
    const portBusy = await new Promise((resolve) => {
        const req = http.get(`http://127.0.0.1:${port}/health`, res => {
            res.resume();
            resolve(true);
        });
        req.on('error', () => resolve(false));
    });
    if (portBusy) {
        port = 41000 + Math.floor(Math.random() * 1000);
        env = /^PORT=/m.test(env)
            ? env.replace(/^PORT=.*$/m, `PORT=${port}`)
            : `${env.trim()}\nPORT=${port}\n`;
        fs.writeFileSync(envFile, env);
    }
    const tsxCli = require.resolve('tsx/cli', { paths: [serverDir] });
    const child = spawn(
        process.execPath,
        [tsxCli, 'src/server.ts'],
        {
            cwd: serverDir,
            env: { ...process.env, NODE_ENV: 'development' },
            windowsHide: true,
            stdio: 'ignore'
        }
    );
    t.after(() => {
        if (process.platform === 'win32' && child.pid) {
            spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
                windowsHide: true,
                stdio: 'ignore'
            });
        } else {
            child.kill('SIGTERM');
        }
    });

    const started = await new Promise((resolve) => {
        const deadline = Date.now() + 30000;
        const check = () => {
            const req = http.get(`http://127.0.0.1:${port}/health`, res => {
                res.resume();
                resolve(res.statusCode === 200);
            });
            req.on('error', () => {
                if (Date.now() > deadline) {
                    resolve(false);
                } else {
                    setTimeout(check, 500);
                }
            });
        };
        check();
    });
    assert.equal(started, true);

    const config = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${port}/api/v1/solution/config`, res => {
            let body = '';
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => resolve(JSON.parse(body)));
        }).on('error', reject);
    });
    assert.equal(Boolean(config), true);
});

test('installed website and admin production builds succeed', async (t) => {
    const project = tempProject();
    const setup = runCli(project, [
        'setup', 'salon', '--apply', '--accept-feature-defaults',
        '--targets=web,admin,server', '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);

    const webDir = path.join(project, 'apps', 'salon-web');
    const adminDir = path.join(project, 'apps', 'salon-admin');
    npmInstall(webDir);
    npmInstall(adminDir);

    const webBuild = spawnSync(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['run', 'build'],
        {
            cwd: webDir,
            encoding: 'utf8',
            windowsHide: true,
            shell: process.platform === 'win32',
            env: { ...process.env, VITE_API_URL: 'http://localhost:4000' }
        }
    );
    assert.equal(webBuild.status, 0, webBuild.stderr || webBuild.stdout);

    const adminBuild = spawnSync(
        process.platform === 'win32' ? 'npm.cmd' : 'npm',
        ['run', 'build'],
        {
            cwd: adminDir,
            encoding: 'utf8',
            windowsHide: true,
            shell: process.platform === 'win32',
            env: {
                ...process.env,
                NEXT_PUBLIC_API_URL: 'http://localhost:4000'
            }
        }
    );
    if (adminBuild.status !== 0) {
        t.diagnostic(adminBuild.stderr || adminBuild.stdout);
    }
    assert.equal(adminBuild.status, 0, adminBuild.stderr || adminBuild.stdout);
});
