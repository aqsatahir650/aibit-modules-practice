/**
 * Browser navigation tests for the reactive Vite advanced path router.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const {
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    buildAdvancedPathRouterSource
} = require('../../packages/module-cli/src/adapters/vite-auth-advanced');

const ROOT = path.resolve(__dirname, '..', '..');

function createBrowserNavigationAdapter() {
    return {
        push(path) {
            if (typeof window !== 'undefined') {
                window.history.pushState({}, '', path);
                window.dispatchEvent(new PopStateEvent('popstate'));
            }
        },
        replace(path) {
            if (typeof window !== 'undefined') {
                window.history.replaceState({}, '', path);
                window.dispatchEvent(new PopStateEvent('popstate'));
            }
        },
        getPathname() {
            return typeof window !== 'undefined'
                ? window.location.pathname
                : '/';
        },
        getSearchParam(key) {
            return typeof window !== 'undefined'
                ? new URLSearchParams(window.location.search).get(key)
                : null;
        }
    };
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
            try {
                process.kill(-pid, 'SIGKILL');
            } catch {
                process.kill(pid, 'SIGKILL');
            }
        }
    } catch {
        // ignore
    }
}

function waitForUrl(url, timeoutMs = 60000) {
    const started = Date.now();

    return new Promise((resolve, reject) => {
        const attempt = () => {
            const req = http.get(url, res => {
                res.resume();
                if (res.statusCode && res.statusCode < 500) {
                    resolve();
                    return;
                }
                retry();
            });

            req.on('error', retry);
        };

        const retry = () => {
            if (Date.now() - started > timeoutMs) {
                reject(new Error(`Timed out waiting for ${url}`));
                return;
            }
            setTimeout(attempt, 400);
        };

        attempt();
    });
}

test('createBrowserNavigationAdapter dispatches popstate on push/replace', () => {
    const events = [];
    const originalWindow = global.window;
    const originalPopStateEvent = global.PopStateEvent;

    class FakePopStateEvent {
        constructor(type) {
            this.type = type;
        }
    }

    const location = {
        pathname: '/',
        search: ''
    };

    const history = {
        pushState(_state, _title, target) {
            const value = String(target);
            const [pathname, search = ''] = value.split('?');
            location.pathname = pathname;
            location.search = search ? `?${search}` : '';
        },
        replaceState(state, title, target) {
            this.pushState(state, title, target);
        }
    };

    global.PopStateEvent = FakePopStateEvent;
    global.window = {
        location,
        history,
        dispatchEvent(event) {
            events.push(event.type);
        }
    };

    try {
        const nav = createBrowserNavigationAdapter();
        nav.push('/register?invite=1');
        assert.equal(location.pathname, '/register');
        assert.equal(location.search, '?invite=1');
        assert.ok(events.includes('popstate'));

        events.length = 0;
        nav.replace('/login');
        assert.equal(location.pathname, '/login');
        assert.ok(events.includes('popstate'));
    } finally {
        global.window = originalWindow;
        global.PopStateEvent = originalPopStateEvent;
    }
});

test('integrate repairs a non-reactive advanced path router', () => {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-nav-repair-')
    );
    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    try {
        write(
            path.join(client, 'package.json'),
            JSON.stringify({
                name: 'client',
                private: true,
                dependencies: {
                    react: '19.0.0',
                    'react-dom': '19.0.0',
                    vite: '6.0.0'
                }
            })
        );

        write(
            path.join(client, 'src', 'main.jsx'),
            "import { StrictMode } from 'react';\n" +
            "import { createRoot } from 'react-dom/client';\n" +
            "import App from './App.jsx';\n" +
            "import { AuthAdvancedProvider } from './aibit/AuthAdvancedProvider.jsx';\n" +
            "import { AiBitAuthAdvancedPathRouter } from './aibit/AiBitAuthAdvancedPathRouter.jsx';\n" +
            "createRoot(document.getElementById('root')).render(\n" +
            '  <StrictMode>\n' +
            '    <AuthAdvancedProvider>\n' +
            '      <AiBitAuthAdvancedPathRouter>\n' +
            '        <App />\n' +
            '      </AiBitAuthAdvancedPathRouter>\n' +
            '    </AuthAdvancedProvider>\n' +
            '  </StrictMode>,\n' +
            ')\n'
        );

        write(
            path.join(client, 'src', 'App.jsx'),
            'export default function App() { return <div>Home</div>; }\n'
        );

        write(
            path.join(client, 'vite.config.js'),
            "import { defineConfig } from 'vite';\n" +
            'export default defineConfig({});\n'
        );

        // Intentionally non-reactive router (the pre-fix shape).
        write(
            path.join(client, 'src', 'aibit', 'AiBitAuthAdvancedPathRouter.jsx'),
            "export function AiBitAuthAdvancedPathRouter({ children }) {\n" +
            "  const pathname = typeof window !== 'undefined' ? window.location.pathname : '/';\n" +
            "  if (pathname === '/login') return <div>Login</div>;\n" +
            '  return children;\n' +
            '}\n' +
            'export default AiBitAuthAdvancedPathRouter;\n'
        );

        write(
            path.join(client, 'src', 'aibit', 'AuthAdvancedProvider.jsx'),
            'export function AuthAdvancedProvider({ children }) { return children; }\n' +
            'export default AuthAdvancedProvider;\n'
        );

        write(
            path.join(server, 'package.json'),
            JSON.stringify({
                name: 'server',
                private: true,
                dependencies: { express: '5.0.0', mysql2: '3.14.0' }
            })
        );

        write(
            path.join(server, 'src', 'index.js'),
            "const express = require('express');\n" +
            'const app = express();\n' +
            'app.listen(4000);\n'
        );

        for (const [dir, name, version] of [
            [client, 'react', '19.0.0'],
            [client, 'react-dom', '19.0.0'],
            [client, 'vite', '6.0.0'],
            [server, 'express', '5.0.0'],
            [server, 'mysql2', '3.14.0']
        ]) {
            write(
                path.join(dir, 'node_modules', name, 'package.json'),
                JSON.stringify({ name, version })
            );
        }

        const result = applyApplicationIntegration(
            'auth-advanced',
            {
                frontendDir: client,
                backendDir: server
            },
            {
                apply: true,
                features: {
                    login: true,
                    'email-login': true,
                    signup: true,
                    'forgot-password': true
                },
                installAdmin: false
            }
        );

        assert.equal(result.complete, true, JSON.stringify(result));

        const router = fs.readFileSync(
            path.join(
                client,
                'src',
                'aibit',
                'AiBitAuthAdvancedPathRouter.jsx'
            ),
            'utf8'
        );

        assert.match(router, /useBrowserLocation/);
        assert.match(router, /popstate/);
        assert.match(router, /hashchange/);
        assert.doesNotMatch(
            router,
            /const pathname = typeof window !== 'undefined' \? window\.location\.pathname/
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('browser navigation updates auth pages without refresh', async (t) => {
    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-nav-browser-')
    );
    const appDir = path.join(root, 'app');
    const port = 5200 + Math.floor(Math.random() * 400);

    t.after(() => {
        try {
            fs.rmSync(root, { recursive: true, force: true });
        } catch {
            // Windows may briefly lock vite/playwright files.
        }
    });

    const routerSource = buildAdvancedPathRouterSource({
        features: {
            login: true,
            'email-login': true,
            signup: true,
            'forgot-password': true,
            'reset-password': true,
            'profile-management': true,
            'admin-user-management': true
        },
        installAdmin: true,
        moduleImport: './stubs.jsx',
        adminImport: './adminStubs.jsx'
    });

    write(
        path.join(appDir, 'package.json'),
        JSON.stringify({
            name: 'aibit-nav-browser',
            private: true,
            type: 'module',
            dependencies: {
                react: '^19.0.0',
                'react-dom': '^19.0.0'
            },
            devDependencies: {
                vite: '^6.0.0',
                '@vitejs/plugin-react': '^4.3.0',
                playwright: '^1.49.0'
            }
        }, null, 2)
    );

    write(
        path.join(appDir, 'index.html'),
        '<!doctype html><html><body><div id="root"></div>' +
        '<script type="module" src="/src/main.jsx"></script></body></html>'
    );

    write(
        path.join(appDir, 'vite.config.js'),
        "import { defineConfig } from 'vite';\n" +
        "import react from '@vitejs/plugin-react';\n" +
        'export default defineConfig({ plugins: [react()] });\n'
    );

    write(
        path.join(appDir, 'src', 'stubs.jsx'),
        "import { createBrowserNavigationAdapter } from './nav.js';\n" +
        'const nav = createBrowserNavigationAdapter();\n' +
        'function Page({ title, links }) {\n' +
        '  return (\n' +
        '    <div>\n' +
        '      <h1 data-testid="page-title">{title}</h1>\n' +
        '      {links.map(([label, to]) => (\n' +
        '        <button key={to} data-testid={`go-${to}`} onClick={() => nav.push(to)}>{label}</button>\n' +
        '      ))}\n' +
        '    </div>\n' +
        '  );\n' +
        '}\n' +
        'export function AuthLayout({ children }) { return children; }\n' +
        'export function ProtectedRoute({ children }) { return children; }\n' +
        "export function LoginForm() { return <Page title=\"Login\" links={[['Register','/register'],['Forgot','/forgot-password'],['Profile','/profile']]} />; }\n" +
        "export function RegisterForm() { return <Page title=\"Register\" links={[['Sign in','/login']]} />; }\n" +
        "export function ForgotPasswordForm() { return <Page title=\"Forgot\" links={[['Reset','/reset-password'],['Sign in','/login']]} />; }\n" +
        "export function ResetPasswordForm() { return <Page title=\"Reset\" links={[['Sign in','/login']]} />; }\n" +
        "export function ProfileForm() { return <Page title=\"Profile\" links={[['Sign in','/login'],['Admin','/admin/users']]} />; }\n" +
        "export function ProfileScreen() { return <Page title=\"Profile\" links={[['Sign in','/login'],['Admin','/admin/users']]} />; }\n" +
        "export function LogoutButton() { return <button type=\"button\">Log out</button>; }\n"
    );

    write(
        path.join(appDir, 'src', 'adminStubs.jsx'),
        "import { createBrowserNavigationAdapter } from './nav.js';\n" +
        'const nav = createBrowserNavigationAdapter();\n' +
        'export function AuthAdminProvider({ children }) { return children; }\n' +
        'export function AdminGuard({ children }) { return children; }\n' +
        'export function AdminUserManagement() {\n' +
        '  return (\n' +
        '    <div>\n' +
        '      <h1 data-testid="page-title">AdminUsers</h1>\n' +
        "      <button data-testid=\"go-/login\" onClick={() => nav.push('/login')}>Sign in</button>\n" +
        '    </div>\n' +
        '  );\n' +
        '}\n'
    );

    write(
        path.join(appDir, 'src', 'nav.js'),
        fs.readFileSync(
            path.join(
                ROOT,
                'registry',
                'auth-advanced',
                'frontend',
                'utils',
                'adapters.js'
            ),
            'utf8'
        )
    );

    write(
        path.join(appDir, 'src', 'AiBitAuthAdvancedPathRouter.jsx'),
        routerSource
    );

    write(
        path.join(appDir, 'src', 'App.jsx'),
        'export default function App() {\n' +
        '  return <div data-testid="page-title">Home</div>;\n' +
        '}\n'
    );

    write(
        path.join(appDir, 'src', 'main.jsx'),
        "import { StrictMode } from 'react';\n" +
        "import { createRoot } from 'react-dom/client';\n" +
        "import App from './App.jsx';\n" +
        "import { AiBitAuthAdvancedPathRouter } from './AiBitAuthAdvancedPathRouter.jsx';\n" +
        "createRoot(document.getElementById('root')).render(\n" +
        '  <StrictMode>\n' +
        '    <AiBitAuthAdvancedPathRouter>\n' +
        '      <App />\n' +
        '    </AiBitAuthAdvancedPathRouter>\n' +
        '  </StrictMode>\n' +
        ');\n'
    );

    execNpm(['install', '--no-fund', '--no-audit'], {
        cwd: appDir,
        stdio: 'pipe'
    });

    // Always use the fixture playwright + its browser binaries.
    const playwright = require(
        path.join(appDir, 'node_modules', 'playwright')
    );

    spawnSync(
        process.execPath,
        [
            path.join(appDir, 'node_modules', 'playwright', 'cli.js'),
            'install',
            'chromium'
        ],
        {
            cwd: appDir,
            encoding: 'utf8',
            windowsHide: true,
            timeout: 300000
        }
    );

    const viteBin = path.join(
        appDir,
        'node_modules',
        'vite',
        'bin',
        'vite.js'
    );

    let viteLog = '';
    const server = spawn(
        process.execPath,
        [
            viteBin,
            '--host',
            '127.0.0.1',
            '--port',
            String(port),
            '--strictPort'
        ],
        {
            cwd: appDir,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        }
    );

    server.stdout.on('data', chunk => {
        viteLog += chunk.toString();
    });
    server.stderr.on('data', chunk => {
        viteLog += chunk.toString();
    });

    t.after(() => {
        killTree(server.pid);
    });

    await waitForUrl(`http://127.0.0.1:${port}/`);

    const browser = await playwright.chromium.launch({
        headless: true
    });
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', err => pageErrors.push(String(err)));
    page.setDefaultTimeout(15000);

    try {
        await page.goto(`http://127.0.0.1:${port}/login`, {
            waitUntil: 'domcontentloaded'
        });
        await page.waitForSelector('[data-testid="page-title"]');
        assert.equal(
            await page.textContent('[data-testid="page-title"]'),
            'Login'
        );

        await page.click('[data-testid="go-/register"]');
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Register'
        );
        assert.match(page.url(), /\/register/);

        await page.click('[data-testid="go-/login"]');
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Login'
        );

        await page.click('[data-testid="go-/forgot-password"]');
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Forgot'
        );
        assert.match(page.url(), /\/forgot-password/);

        await page.click('[data-testid="go-/reset-password"]');
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Reset'
        );

        await page.click('[data-testid="go-/login"]');
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Login'
        );

        await page.click('[data-testid="go-/profile"]');
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Profile'
        );

        await page.click('[data-testid="go-/admin/users"]');
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'AdminUsers'
        );
        assert.match(page.url(), /\/admin\/users/);

        await page.goBack();
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Profile'
        );

        await page.goForward();
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'AdminUsers'
        );

        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'AdminUsers'
        );

        await page.goto(`http://127.0.0.1:${port}/login?next=%2Fprofile#top`, {
            waitUntil: 'domcontentloaded'
        });
        await page.waitForFunction(
            () => document.querySelector('[data-testid="page-title"]')?.textContent === 'Login'
        );
        assert.match(page.url(), /next=%2Fprofile/);
        assert.match(page.url(), /#top/);
    } catch (error) {
        const body = await page.content().catch(() => '');
        throw new Error(
            String(error && error.message ? error.message : error) +
            `\nurl=${page.url()}` +
            `\npageErrors=${pageErrors.join(' | ')}` +
            `\nviteLog=${viteLog.slice(-800)}` +
            `\nbody=${body.slice(0, 800)}`
        );
    } finally {
        await browser.close();
    }
});
