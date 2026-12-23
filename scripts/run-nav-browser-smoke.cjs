const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const {
    buildAdvancedPathRouterSource
} = require('../packages/module-cli/src/adapters/vite-auth-advanced');

const ROOT = path.resolve(__dirname, '..');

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
    return execFileSync(process.execPath, [npmCli, ...args], {
        encoding: 'utf8',
        windowsHide: true,
        ...options
    });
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

async function main() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-nav-smoke-'));
    const appDir = path.join(root, 'app');
    console.log('fixture', appDir);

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
            name: 'aibit-nav-smoke',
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
        'export default defineConfig({ plugins: [react()], server: { host: \"127.0.0.1\", port: 5177, strictPort: true } });\n'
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
        "export function ProfileForm() { return <Page title=\"Profile\" links={[['Sign in','/login'],['Admin','/admin/users']]} />; }\n"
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
        path.join(appDir, 'src', 'AiBitAuthAdvancedPathRouter.jsx'),
        routerSource
    );
    write(
        path.join(appDir, 'src', 'App.jsx'),
        'export default function App() { return <div data-testid="page-title">Home</div>; }\n'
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

    console.log('npm install...');
    execNpm(['install', '--no-fund', '--no-audit'], {
        cwd: appDir,
        stdio: 'inherit'
    });

    const pwCli = path.join(appDir, 'node_modules', 'playwright', 'cli.js');
    console.log('playwright install chromium...');
    const install = spawnSync(
        process.execPath,
        [pwCli, 'install', 'chromium'],
        { cwd: appDir, encoding: 'utf8', windowsHide: true, timeout: 300000 }
    );
    if (install.status !== 0) {
        console.error(install.stdout);
        console.error(install.stderr);
        throw new Error('playwright install failed');
    }

    const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
    const server = spawn(
        process.execPath,
        [viteBin, '--host', '127.0.0.1', '--port', '5177', '--strictPort'],
        { cwd: appDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }
    );

    let viteLog = '';
    server.stdout.on('data', chunk => {
        viteLog += chunk.toString();
    });
    server.stderr.on('data', chunk => {
        viteLog += chunk.toString();
    });

    try {
        await waitForUrl('http://127.0.0.1:5177/');
        const { chromium } = require(
            path.join(appDir, 'node_modules', 'playwright')
        );
        const browser = await chromium.launch({ headless: true });
        const page = await browser.newPage();

        const title = async () =>
            page.textContent('[data-testid="page-title"]');

        await page.goto('http://127.0.0.1:5177/login', {
            waitUntil: 'networkidle'
        });
        if ((await title()) !== 'Login') {
            throw new Error(`expected Login, got ${await title()}`);
        }

        await page.click('[data-testid="go-/register"]');
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'Register'
        );

        await page.click('[data-testid="go-/login"]');
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'Login'
        );

        await page.click('[data-testid="go-/forgot-password"]');
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'Forgot'
        );

        await page.click('[data-testid="go-/reset-password"]');
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'Reset'
        );

        await page.click('[data-testid="go-/login"]');
        await page.click('[data-testid="go-/profile"]');
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'Profile'
        );

        await page.click('[data-testid="go-/admin/users"]');
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'AdminUsers'
        );

        await page.goBack();
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'Profile'
        );
        await page.goForward();
        await page.waitForFunction(
            () =>
                document.querySelector('[data-testid="page-title"]')
                    ?.textContent === 'AdminUsers'
        );

        await page.reload({ waitUntil: 'networkidle' });
        if ((await title()) !== 'AdminUsers') {
            throw new Error('reload failed to keep admin page');
        }

        await page.goto(
            'http://127.0.0.1:5177/login?next=%2Fprofile#top',
            { waitUntil: 'networkidle' }
        );
        if ((await title()) !== 'Login') {
            throw new Error('query/hash login render failed');
        }

        await browser.close();
        console.log('BROWSER NAVIGATION SMOKE PASSED');
    } catch (error) {
        console.error('VITE LOG:\n', viteLog);
        console.error(error);
        process.exitCode = 1;
    } finally {
        server.kill('SIGTERM');
        setTimeout(() => {
            try {
                server.kill('SIGKILL');
            } catch {
                // ignore
            }
            fs.rmSync(root, { recursive: true, force: true });
        }, 1000).unref?.();
    }
}

main();
