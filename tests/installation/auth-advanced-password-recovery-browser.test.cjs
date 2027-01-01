const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const {
    loadRegistry,
    loadModule
} = require('../../packages/module-cli/src/source-registry');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const {
    applySingleModuleSetup
} = require('../../packages/module-cli/src/setup-runner');

const {
    resolveFeatures
} = require('../../packages/module-cli/src/feature-resolver');

const ROOT = path.resolve(__dirname, '..', '..');
const REGISTRY = path.join(ROOT, 'packages', 'module-registry', 'registry');
const MIGRATIONS = path.join(ROOT, 'registry', 'auth-advanced', 'migrations');
const PREFIX = 'auth_';
const PASSWORD = 'CorrectHorse1!';
const NEW_PASSWORD = 'CorrectHorse2!';
const DEPENDENCY_ROOT = path.join(
    process.env.AUTH_ADVANCED_SOURCE || 'E:\\Documents\\auth-module\\universal-auth',
    'server',
    'node_modules'
);

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function parseEnv(contents) {
    const values = {};
    for (const line of String(contents).split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
        if (match) values[match[1]] = match[2];
    }
    return values;
}

function resolveNpm() {
    const candidates = [
        process.env.npm_execpath,
        path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
    ].filter(Boolean);
    return candidates.find(file => fs.existsSync(file) && /npm-cli\.js$/i.test(file));
}

function execNpm(args, options = {}) {
    const npmCli = resolveNpm();
    assert.ok(npmCli, 'npm-cli.js required');
    return execFileSync(process.execPath, [npmCli, ...args], {
        encoding: 'utf8',
        windowsHide: true,
        ...options
    });
}

function killTree(pid) {
    if (!pid) return;
    try {
        if (process.platform === 'win32') {
            spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
                windowsHide: true,
                stdio: 'ignore'
            });
        } else {
            process.kill(pid, 'SIGKILL');
        }
    } catch {
        // already exited
    }
}

async function waitForUrl(url, timeoutMs = 60000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const response = await fetch(url);
            if (response.ok || response.status < 500) return;
        } catch {
            // retry
        }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error(`Timed out waiting for ${url}`);
}

function createProject(framework) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `aibit-recover-${framework}-`));
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    if (framework === 'nextjs') {
        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                dependencies: { next: '16.5.3', react: '^19.0.0', 'react-dom': '^19.0.0' }
            }, null, 2)
        );
        write(
            path.join(client, 'src', 'app', 'layout.jsx'),
            'export default function RootLayout({ children }) {\n  return (<html lang="en"><body>{children}</body></html>);\n}\n'
        );
        write(
            path.join(client, 'src', 'app', 'page.jsx'),
            'export default function Home() {\n  return <main>Home</main>;\n}\n'
        );
    } else {
        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                type: 'module',
                dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
                devDependencies: { vite: '^6.0.0', '@vitejs/plugin-react': '^4.3.0' }
            }, null, 2)
        );
        write(
            path.join(client, 'index.html'),
            '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>'
        );
        write(
            path.join(client, 'src', 'main.jsx'),
            "import { StrictMode } from 'react';\nimport { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\ncreateRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);\n"
        );
        write(path.join(client, 'src', 'App.jsx'), 'export default function App() {\n  return <div>Home</div>;\n}\n');
        write(
            path.join(client, 'vite.config.js'),
            "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()] });\n"
        );
    }

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'commonjs',
            dependencies: { express: '^5.0.0', mysql2: '^3.14.0', 'cookie-parser': '^1.4.7' }
        }, null, 2)
    );
    write(
        path.join(server, 'src', 'index.js'),
        'const express = require("express");\nconst app = express();\napp.listen(4000);\n'
    );
    write(path.join(server, '.env'), 'NODE_ENV=development\n');

    for (const [dir, name, version] of [
        [client, 'react', '19.0.0'],
        [client, 'react-dom', '19.0.0'],
        [client, framework === 'nextjs' ? 'next' : 'vite', framework === 'nextjs' ? '16.5.3' : '6.0.0'],
        [server, 'express', '5.0.0'],
        [server, 'mysql2', '3.14.0'],
        [server, 'cookie-parser', '1.4.7']
    ]) {
        write(path.join(dir, 'node_modules', name, 'package.json'), JSON.stringify({ name, version }));
    }

    return { root, frontendDir: client, backendDir: server };
}

async function fillOtp(page, code) {
    const digits = String(code).split('');
    for (let i = 0; i < digits.length; i += 1) {
        await page.locator(`[aria-label="Digit ${i + 1} of ${digits.length}"]`).fill(digits[i]);
    }
}

test('Vite and Next.js browsers complete backend-verified password recovery', async (t) => {
    if (!fs.existsSync(path.join(DEPENDENCY_ROOT, 'mysql2', 'package.json'))) {
        t.skip('backend npm dependencies are not installed');
        return;
    }

    let mysql;
    try {
        mysql = require(require.resolve('mysql2/promise', { paths: [DEPENDENCY_ROOT, ROOT] }));
    } catch (error) {
        t.skip(error.message);
        return;
    }

    let admin;
    try {
        admin = await mysql.createConnection({
            host: process.env.DB_HOST || '127.0.0.1',
            user: process.env.DB_USER || 'root',
            password: process.env.DB_PASSWORD || '',
            multipleStatements: true
        });
        await admin.query('SELECT 1');
    } catch (error) {
        t.skip(error.message);
        return;
    }

    const registry = loadRegistry(REGISTRY);
    const advanced = loadModule(registry, 'auth-advanced');
    const features = resolveFeatures(advanced.manifest.features, {
        login: true,
        'email-login': true,
        signup: true,
        'email-otp': true,
        'forgot-password': true,
        'reset-password': true,
        'password-strength': true,
        'password-visibility': true
    }).features;

    t.after(async () => {
        try { await admin.end(); } catch { /* ignore */ }
    });

    for (const framework of ['vite', 'nextjs']) {
        const project = createProject(framework);
        const dbName = `aibit_rb_${framework}_${crypto.randomBytes(3).toString('hex')}`;
        const backendPort = 4100 + Math.floor(Math.random() * 200);
        const frontendPort = 5300 + Math.floor(Math.random() * 200);
        let backend;
        let frontend;

        t.after(() => {
            killTree(frontend?.pid);
            killTree(backend?.pid);
            try { fs.rmSync(project.root, { recursive: true, force: true }); } catch { /* windows lock */ }
        });

        try {
            const installed = await applySingleModuleSetup(
                advanced,
                detectProjectPaths(project.root),
                {
                    features,
                    skipDependencies: true,
                    installAdmin: false,
                    emailProvider: 'test',
                    appUrl: `http://127.0.0.1:${frontendPort}`
                }
            );
            assert.equal(installed.status, 'installed', JSON.stringify(installed.blockers || installed, null, 2));

            const env = parseEnv(read(path.join(project.backendDir, '.env')));
            assert.equal(env.EMAIL_PROVIDER, 'test');
            assert.ok(env.AUTH_DEV_EMAIL_TOKEN);

            fs.rmSync(path.join(project.frontendDir, 'node_modules'), { recursive: true, force: true });
            const pkgPath = path.join(project.frontendDir, 'package.json');
            const pkg = JSON.parse(read(pkgPath));
            pkg.dependencies = {
                ...(pkg.dependencies || {}),
                'react-hook-form': '^7.56.1',
                zod: '^3.24.2',
                '@hookform/resolvers': '^5.0.1',
                '@simplewebauthn/browser': '^13.1.0'
            };
            pkg.devDependencies = { ...(pkg.devDependencies || {}), playwright: '^1.49.0' };
            fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2));
            execNpm(['install', '--no-fund', '--no-audit'], { cwd: project.frontendDir, stdio: 'pipe' });
            spawnSync(
                process.execPath,
                [path.join(project.frontendDir, 'node_modules', 'playwright', 'cli.js'), 'install', 'chromium'],
                { cwd: project.frontendDir, encoding: 'utf8', windowsHide: true, timeout: 300000 }
            );

            if (framework === 'vite') {
                const viteConfig = path.join(project.frontendDir, 'vite.config.js');
                fs.writeFileSync(
                    viteConfig,
                    read(viteConfig).replace(/localhost:4000|127\.0\.0\.1:4000/g, `127.0.0.1:${backendPort}`)
                );
            } else {
                const nextConfig = path.join(project.frontendDir, 'next.config.mjs');
                if (fs.existsSync(nextConfig)) {
                    let source = read(nextConfig).replace(/localhost:4000|127\.0\.0\.1:4000/g, `127.0.0.1:${backendPort}`);
                    if (!source.includes('cacheComponents')) {
                        source = source.replace(
                            'const nextConfig = {',
                            'const nextConfig = {\n  cacheComponents: true,\n  partialPrefetching: true,'
                        );
                    }
                    fs.writeFileSync(nextConfig, source);
                }
            }

            await admin.query(`CREATE DATABASE \`${dbName}\``);
            await admin.query(`USE \`${dbName}\``);
            for (const file of fs.readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql')).sort()) {
                const sql = read(path.join(MIGRATIONS, file)).replace(/\{\{PREFIX\}\}/g, PREFIX);
                await admin.query(sql);
            }
            await admin.query(
                `INSERT INTO \`${PREFIX}roles\` (id, slug, name, is_system, is_admin, is_default)
                 VALUES (?, 'user', 'User', 1, 0, 1), (?, 'admin', 'Admin', 1, 1, 0)`,
                [crypto.randomUUID(), crypto.randomUUID()]
            );

            const backendModules = path.join(project.backendDir, 'node_modules');
            fs.rmSync(backendModules, { recursive: true, force: true });
            fs.symlinkSync(DEPENDENCY_ROOT, backendModules, 'junction');

            const launcher = path.join(project.backendDir, 'recover-server.mjs');
            write(
                launcher,
                `import express from 'express';
import cookieParser from 'cookie-parser';
import mysql from 'mysql2/promise';
import { createAuthModule } from './modules/auth-advanced/index.js';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME
});
const auth = createAuthModule({
  pool,
  config: {
    nodeEnv: 'development',
    appUrl: process.env.APP_URL,
    tablePrefix: 'auth_',
    corsOrigins: [process.env.APP_URL],
    cookies: { sameSite: 'lax', secure: false },
    email: {
      provider: 'test',
      devAccess: true,
      devToken: process.env.AUTH_DEV_EMAIL_TOKEN
    },
    otp: { resendCooldownSeconds: 2, ttlSeconds: 300, maxAttempts: 5, length: 6 },
    rateLimits: { loginMax: 200, otpMax: 200, generalMax: 400 }
  }
});
const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(auth.config.apiPrefix, auth.router);
app.listen(Number(process.env.PORT), '127.0.0.1', () => {
  console.log('ready');
});
`
            );

            backend = spawn(process.execPath, [launcher], {
                cwd: project.backendDir,
                env: {
                    ...process.env,
                    PORT: String(backendPort),
                    DB_NAME: dbName,
                    APP_URL: `http://127.0.0.1:${frontendPort}`,
                    AUTH_DEV_EMAIL_TOKEN: env.AUTH_DEV_EMAIL_TOKEN,
                    NODE_ENV: 'development'
                },
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe']
            });
            await waitForUrl(`http://127.0.0.1:${backendPort}/api/v1/auth/csrf`);

            const email = `${framework}-${Date.now()}@example.com`;
            const csrf = await fetch(`http://127.0.0.1:${backendPort}/api/v1/auth/csrf`);
            const csrfJson = await csrf.json();
            const cookie = csrf.headers.getSetCookie?.().map(line => line.split(';')[0]).join('; ') || '';
            const register = await fetch(`http://127.0.0.1:${backendPort}/api/v1/auth/register`, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    cookie,
                    'x-csrf-token': csrfJson.data.csrfToken
                },
                body: JSON.stringify({
                    email,
                    password: PASSWORD,
                    confirmPassword: PASSWORD,
                    firstName: 'Browser',
                    lastName: 'User',
                    phoneNumber: `+1415555${crypto.randomInt(1000, 9999)}`,
                    dateOfBirth: '1990-01-15',
                    gender: 'prefer_not_to_say',
                    acceptTerms: true,
                    acceptPrivacy: true
                })
            });
            assert.equal(register.status, 201, await register.text());

            let frontendLog = '';
            const captureFrontend = chunk => {
                frontendLog += chunk.toString();
            };
            if (framework === 'vite') {
                frontend = spawn(
                    process.execPath,
                    [
                        path.join(project.frontendDir, 'node_modules', 'vite', 'bin', 'vite.js'),
                        '--host', '127.0.0.1',
                        '--port', String(frontendPort),
                        '--strictPort'
                    ],
                    { cwd: project.frontendDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
                );
            } else {
                const nextBin = path.join(project.frontendDir, 'node_modules', 'next', 'dist', 'bin', 'next');
                const build = spawnSync(
                    process.execPath,
                    [nextBin, 'build'],
                    {
                        cwd: project.frontendDir,
                        encoding: 'utf8',
                        windowsHide: true,
                        timeout: 300000,
                        env: { ...process.env, NODE_ENV: 'production' }
                    }
                );
                if (build.status !== 0) {
                    throw new Error(`Next.js prerender build failed:\n${build.stdout}\n${build.stderr}`);
                }
                frontend = spawn(
                    process.execPath,
                    [nextBin, 'start', '--hostname', '127.0.0.1', '--port', String(frontendPort)],
                    {
                        cwd: project.frontendDir,
                        windowsHide: true,
                        stdio: ['ignore', 'pipe', 'pipe'],
                        env: { ...process.env, NODE_ENV: 'production' }
                    }
                );
            }
            frontend.stdout.on('data', captureFrontend);
            frontend.stderr.on('data', captureFrontend);
            await waitForUrl(`http://127.0.0.1:${frontendPort}/forgot-password`, 90000);

            const playwright = require(path.join(project.frontendDir, 'node_modules', 'playwright'));
            const browser = await playwright.chromium.launch({ headless: true });
            const page = await browser.newPage();
            page.setDefaultTimeout(45000);

            try {
                const pageErrors = [];
                page.on('pageerror', err => pageErrors.push(String(err)));
                page.on('console', msg => {
                    if (msg.type() === 'error') pageErrors.push(msg.text());
                });
                const configResponse = page.waitForResponse(
                    response => response.url().includes('/api/v1/auth/config') && response.ok(),
                    { timeout: 30000 }
                ).catch(() => null);
                try {
                    await page.goto(`http://127.0.0.1:${frontendPort}/forgot-password`, { waitUntil: 'domcontentloaded', timeout: 60000 });
                } catch (error) {
                    throw new Error(`${framework} could not open forgot-password: ${frontendLog.slice(-2500)}\n${error.message}`);
                }
                try {
                    await page.getByLabel('Email address').waitFor({ timeout: 15000 });
                    await configResponse;
                } catch (error) {
                    const html = await page.content();
                    const overlay = await page.locator('vite-error-overlay').textContent().catch(() => '');
                    throw new Error(`${framework} forgot-password did not render the email field at ${page.url()}: ${overlay || pageErrors.join(' | ') || html.slice(0, 1500)}\n${frontendLog.slice(-2500)}\n${error.message}`);
                }
                await page.getByLabel('Email address').fill('not-an-email');
                const emailValue = await page.getByLabel('Email address').inputValue();
                const noValidate = await page.locator('form').first().evaluate(form => form.noValidate);
                await page.getByRole('button', { name: 'Send Email OTP' }).click();
                try {
                    await page.getByText('Enter a valid email address.').waitFor();
                } catch (error) {
                    throw new Error(`${framework} did not show email validation (value=${emailValue}, noValidate=${noValidate}, url=${page.url()}): ${await page.locator('body').innerText()}\n${pageErrors.join(' | ')}\n${frontendLog.slice(-2500)}\n${error.message}`);
                }

                await page.getByLabel('Email address').fill(email);
                await page.getByRole('button', { name: 'Send Email OTP' }).click();
                await page.getByRole('heading', { name: 'Verify Your Email' }).waitFor();
                await page.locator('[aria-label="Digit 1 of 6"]').waitFor();
                assert.match(page.url(), /\/reset-password/);
                assert.equal(page.url().includes('challengeId='), false);
                assert.equal(await page.getByText('Enter OTP code').count(), 0);
                assert.equal(
                    pageErrors.some(message => /Date\.now\(\)|unstable value/i.test(message)),
                    false,
                    `${framework} reported a prerender error: ${pageErrors.join(' | ')}`
                );
                assert.equal(await page.getByText('unstable value Date.now()').count(), 0);

                const resendButton = page.getByRole('button', { name: /Resend Code/ });
                await resendButton.waitFor();
                assert.equal(await resendButton.isDisabled(), true);

                await page.reload({ waitUntil: 'domcontentloaded' });
                await page.getByRole('heading', { name: 'Verify Your Email' }).waitFor();
                await page.locator('[aria-label="Digit 1 of 6"]').waitFor();
                assert.match(page.url(), /\/reset-password/);
                assert.equal(
                    pageErrors.some(message => /Date\.now\(\)|unstable value/i.test(message)),
                    false,
                    `${framework} reported a prerender error after refresh: ${pageErrors.join(' | ')}`
                );

                const firstOtpResponse = await fetch(
                    `http://127.0.0.1:${backendPort}/api/v1/auth/dev/email-otp?to=${encodeURIComponent(email)}`,
                    { headers: { 'x-dev-email-token': env.AUTH_DEV_EMAIL_TOKEN } }
                );
                const firstOtpJson = await firstOtpResponse.json();
                assert.equal(firstOtpResponse.status, 200, JSON.stringify(firstOtpJson));

                await page.getByRole('button', { name: 'Resend Code' }).waitFor({ timeout: 10000 });
                await page.waitForFunction(() => {
                    const button = [...document.querySelectorAll('button')].find(node => node.textContent === 'Resend Code');
                    return Boolean(button && !button.disabled);
                }, null, { timeout: 10000 });
                await page.getByRole('button', { name: 'Resend Code' }).click();
                await page.getByRole('button', { name: /Resend Code \(/ }).waitFor();

                await fillOtp(page, firstOtpJson.data.otp);
                await page.getByRole('button', { name: 'Verify Code' }).click();
                await page.getByRole('heading', { name: 'Verify Your Email' }).waitFor();
                assert.equal(await page.locator('#ua-newPassword').count(), 0);

                await fillOtp(page, '000000');
                await page.getByRole('button', { name: 'Verify Code' }).click();
                await page.getByRole('heading', { name: 'Verify Your Email' }).waitFor();
                assert.equal(await page.locator('#ua-newPassword').count(), 0);

                const otpResponse = await fetch(
                    `http://127.0.0.1:${backendPort}/api/v1/auth/dev/email-otp?to=${encodeURIComponent(email)}`,
                    { headers: { 'x-dev-email-token': env.AUTH_DEV_EMAIL_TOKEN } }
                );
                const otpJson = await otpResponse.json();
                assert.equal(otpResponse.status, 200, JSON.stringify(otpJson));

                await fillOtp(page, otpJson.data.otp);
                await page.getByRole('button', { name: 'Verify Code' }).click();
                try {
                    await page.locator('#ua-newPassword').waitFor();
                } catch (error) {
                    throw new Error(`${framework} did not reach the password screen after OTP ${otpJson.data.otp}: ${await page.locator('body').innerText()}\n${error.message}`);
                }
                assert.equal(await page.getByRole('button', { name: /Resend Code/ }).count(), 0);
                assert.equal(await page.getByRole('button', { name: 'Re-enter verification code' }).count(), 0);

                await page.locator('#ua-newPassword').fill(NEW_PASSWORD);
                await page.locator('#ua-confirmPassword').fill(NEW_PASSWORD);
                await page.getByRole('button', { name: 'Reset Password' }).click();
                await page.getByText('active sessions have been signed out').waitFor();
                await page.waitForURL(/\/login/, { timeout: 10000 });
                assert.equal(
                    pageErrors.some(message => /Date\.now\(\)|unstable value/i.test(message)),
                    false,
                    `${framework} reported a prerender error during recovery: ${pageErrors.join(' | ')}`
                );

                const login = await fetch(`http://127.0.0.1:${backendPort}/api/v1/auth/login`, {
                    method: 'POST',
                    headers: { 'content-type': 'application/json' }
                }).catch(() => null);
                assert.ok(login);

                const loginCsrf = await fetch(`http://127.0.0.1:${backendPort}/api/v1/auth/csrf`);
                const loginCsrfJson = await loginCsrf.json();
                const loginCookie = loginCsrf.headers.getSetCookie?.().map(line => line.split(';')[0]).join('; ') || '';
                const signedIn = await fetch(`http://127.0.0.1:${backendPort}/api/v1/auth/login`, {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        cookie: loginCookie,
                        'x-csrf-token': loginCsrfJson.data.csrfToken
                    },
                    body: JSON.stringify({ identifier: email, password: NEW_PASSWORD })
                });
                assert.equal(signedIn.status, 200, await signedIn.text());
            } finally {
                await browser.close();
            }
        } finally {
            killTree(frontend?.pid);
            killTree(backend?.pid);
            try { await admin.query(`DROP DATABASE IF EXISTS \`${dbName}\``); } catch { /* ignore */ }
        }
    }
});
