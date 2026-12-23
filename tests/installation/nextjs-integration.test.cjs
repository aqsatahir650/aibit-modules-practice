const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
    execNpmSync
} = require('../helpers/npm-exec.cjs');

const {
    applyApplicationIntegration,
    planApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const ROOT = path.resolve(__dirname, '..', '..');
const ADVANCED_FRONTEND = path.join(
    ROOT,
    'packages',
    'module-registry',
    'registry',
    'auth-advanced',
    'frontend'
);

const ADVANCED_FEATURES = {
    login: true,
    'email-login': true,
    signup: true
};

function write(file, contents) {

    fs.mkdirSync(path.dirname(file), {
        recursive: true
    });

    fs.writeFileSync(file, contents);
}

function createNextExpressFixture({
    router = 'app',
    language = 'javascript',
    backendPort = 4000
} = {}) {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-next-')
    );

    const client = path.join(root, 'client');
    const server = path.join(root, 'server');

    const ext = language === 'typescript' ? 'tsx' : 'jsx';

    write(
        path.join(client, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            dependencies: {
                next: '15.0.0',
                react: '19.0.0',
                'react-dom': '19.0.0',
                ...(language === 'typescript'
                    ? { typescript: '5.0.0' }
                    : {})
            }
        }, null, 2)
    );

    if (language === 'typescript') {
        write(
            path.join(client, 'tsconfig.json'),
            JSON.stringify({
                compilerOptions: {
                    jsx: 'preserve',
                    module: 'esnext',
                    moduleResolution: 'bundler',
                    strict: true
                }
            }, null, 2)
        );
    }

    if (router === 'app') {

        const appDir = path.join(client, 'src', 'app');

        write(
            path.join(appDir, `layout.${ext}`),
            (
                language === 'typescript'
                    ? "export default function RootLayout({ children }: { children: React.ReactNode }) {\n"
                    : 'export default function RootLayout({ children }) {\n'
            ) +
            '  return (\n' +
            '    <html lang="en">\n' +
            '      <body>{children}</body>\n' +
            '    </html>\n' +
            '  );\n' +
            '}\n'
        );

        write(
            path.join(appDir, `page.${ext}`),
            'export default function Home() {\n' +
            '  return <main>Home Page</main>;\n' +
            '}\n'
        );
    } else {

        const pagesDir = path.join(client, 'pages');

        write(
            path.join(pagesDir, `index.${ext}`),
            'export default function Home() {\n' +
            '  return <main>Home Page</main>;\n' +
            '}\n'
        );
    }

    write(
        path.join(server, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            type: 'commonjs',
            dependencies: {
                express: '^5.0.0',
                mysql2: '^3.11.0'
            }
        }, null, 2)
    );

    write(
        path.join(server, 'src', 'index.js'),
        'require("dotenv").config();\n' +
        'const express = require("express");\n' +
        'const app = express();\n' +
        'app.use(express.json());\n' +
        `const PORT = process.env.PORT || ${backendPort};\n` +
        'app.use((_req, res) => {\n' +
        '  res.status(404).json({ error: "Not found" });\n' +
        '});\n' +
        'app.listen(PORT, () => {\n' +
        '  console.log(`listening on ${PORT}`);\n' +
        '});\n'
    );

    write(
        path.join(client, 'src', 'modules', 'auth-advanced', 'index.js'),
        "export function AuthProvider({ children }){ return children; }\n" +
        "export function createNextNavigationAdapter(){ return {}; }\n" +
        "export function LoginForm(){ return null; }\n" +
        "export function RegisterForm(){ return null; }\n" +
        "export function AuthLayout({ children }){ return children; }\n" +
        "export function ProtectedRoute({ children }){ return children; }\n" +
        "export function ProfileScreen(){ return null; }\n"
    );

    return {
        root,
        frontendDir: client,
        backendDir: server,
        language,
        router
    };
}

test('applyApplicationIntegration throws for discontinued basic auth', () => {

    const project = createNextExpressFixture({
        router: 'app',
        language: 'javascript',
        backendPort: 4000
    });

    const detected = detectProjectPaths(project.root);

    assert.throws(
        () => applyApplicationIntegration('auth', detected, {
            apply: true
        }),
        /no longer distributed/
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('plans Next.js App Router authentication integration', () => {

    const project = createNextExpressFixture({
        router: 'app',
        language: 'typescript',
        backendPort: 4000
    });

    const detected = detectProjectPaths(project.root);

    assert.equal(detected.frontend.framework, 'nextjs');

    const plan = planApplicationIntegration(
        'auth-advanced',
        detected,
        { features: ADVANCED_FEATURES }
    );

    assert.equal(plan.supported, true);
    assert.equal(plan.framework, 'nextjs');
    assert.equal(plan.module, 'auth-advanced');

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('applies Next.js App Router JS integration with rewrite and provider', () => {

    const project = createNextExpressFixture({
        router: 'app',
        language: 'javascript',
        backendPort: 4000
    });

    const detected = detectProjectPaths(project.root);

    const result = applyApplicationIntegration(
        'auth-advanced',
        detected,
        {
            apply: true,
            features: ADVANCED_FEATURES,
            installAdmin: false
        }
    );

    assert.equal(result.complete, true, JSON.stringify({
        status: result.status,
        blockers: result.blockers,
        instructions: result.instructions
    }));

    const layout = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'app',
            'layout.jsx'
        ),
        'utf8'
    );

    assert.match(layout, /AuthAdvancedProvider/);
    assert.match(layout, /\{children\}/);

    assert.ok(
        fs.existsSync(
            path.join(
                project.frontendDir,
                'src',
                'components',
                'AuthAdvancedProvider.jsx'
            )
        )
    );

    assert.ok(
        fs.existsSync(
            path.join(
                project.frontendDir,
                'src',
                'app',
                'login',
                'page.jsx'
            )
        )
    );

    assert.ok(
        fs.existsSync(
            path.join(
                project.frontendDir,
                'src',
                'app',
                'register',
                'page.jsx'
            )
        )
    );

    const loginPage = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'app',
            'login',
            'page.jsx'
        ),
        'utf8'
    );

    assert.match(loginPage, /modules\/auth-advanced/);
    assert.match(loginPage, /LoginForm/);

    const configCandidates = [
        'next.config.mjs',
        'next.config.js',
        'next.config.ts'
    ].map(name => path.join(project.frontendDir, name));

    const configFile = configCandidates.find(
        file => fs.existsSync(file)
    );

    assert.ok(configFile);

    const config = fs.readFileSync(configFile, 'utf8');
    assert.match(config, /\/api\/v1\/auth\/:path\*/);
    assert.match(config, /localhost:4000/);

    const server = fs.readFileSync(
        path.join(project.backendDir, 'src', 'index.js'),
        'utf8'
    );

    assert.match(server, /__aibitMountAuthAdvanced/);
    assert.match(server, /dynamic import|await import/);
    assert.match(
        server,
        /import\(['"]\.\.\/modules\/auth-advanced\/index\.js['"]\)/
    );
    assert.match(server, /'signup':\s*true/);

    const startBody = server.match(
        /async function __aibitAdvancedStart\(\) \{([\s\S]*?)\n\}/
    );

    assert.ok(startBody, 'expected __aibitAdvancedStart bootstrap');
    assert.match(startBody[1], /await __aibitMountAuthAdvanced/);
    assert.match(startBody[1], /status\(404\)/);
    assert.ok(
        startBody[1].indexOf('await __aibitMountAuthAdvanced') <
        startBody[1].indexOf('status(404)')
    );

    const again = applyApplicationIntegration(
        'auth-advanced',
        detected,
        {
            apply: true,
            features: ADVANCED_FEATURES,
            installAdmin: false
        }
    );

    assert.equal(again.complete, true);
    assert.equal(again.changes.length, 0);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('Next.js Pages Router is a blocker for auth-advanced', () => {

    const project = createNextExpressFixture({
        router: 'pages',
        language: 'typescript',
        backendPort: 4100
    });

    const detected = detectProjectPaths(project.root);

    const plan = planApplicationIntegration(
        'auth-advanced',
        detected,
        { features: ADVANCED_FEATURES }
    );

    assert.equal(plan.supported, false);
    assert.ok(
        plan.blockers.some(item =>
            /App Router only|Pages Router is not supported/i.test(item)
        ),
        JSON.stringify(plan.blockers)
    );

    const result = applyApplicationIntegration(
        'auth-advanced',
        detected,
        {
            apply: true,
            features: ADVANCED_FEATURES,
            installAdmin: false
        }
    );

    assert.equal(result.complete, false);
    assert.equal(result.applied, false);
    assert.equal(result.status, 'blocked');
    assert.ok(
        (result.blockers || []).some(item =>
            /App Router only|Pages Router is not supported/i.test(item)
        ),
        JSON.stringify(result.blockers)
    );

    assert.equal(
        fs.existsSync(
            path.join(
                project.frontendDir,
                'pages',
                'login.tsx'
            )
        ),
        false
    );

    const server = fs.readFileSync(
        path.join(project.backendDir, 'src', 'index.js'),
        'utf8'
    );

    assert.doesNotMatch(server, /createAuthModule/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('preserves existing Next.js homepage content', () => {

    const project = createNextExpressFixture({
        router: 'app',
        language: 'javascript'
    });

    const pageFile = path.join(
        project.frontendDir,
        'src',
        'app',
        'page.jsx'
    );

    const before = fs.readFileSync(pageFile, 'utf8');

    applyApplicationIntegration(
        'auth-advanced',
        detectProjectPaths(project.root),
        {
            apply: true,
            features: ADVANCED_FEATURES,
            installAdmin: false
        }
    );

    const after = fs.readFileSync(pageFile, 'utf8');

    assert.equal(before, after);
    assert.match(after, /Home Page/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('Next.js generated login page builds with next build when deps available', async t => {

    const project = createNextExpressFixture({
        router: 'app',
        language: 'javascript',
        backendPort: 4000
    });

    t.after(() => {
        fs.rmSync(project.root, {
            recursive: true,
            force: true
        });
    });

    fs.cpSync(
        ADVANCED_FRONTEND,
        path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth-advanced'
        ),
        { recursive: true }
    );

    write(
        path.join(project.frontendDir, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            scripts: {
                build: 'next build'
            },
            dependencies: {
                next: '15.1.0',
                react: '19.0.0',
                'react-dom': '19.0.0',
                'react-hook-form': '^7.56.1',
                zod: '^3.24.2',
                '@hookform/resolvers': '^5.0.1',
                '@simplewebauthn/browser': '^13.1.0'
            }
        }, null, 2)
    );

    const detected = detectProjectPaths(project.root);

    const result = applyApplicationIntegration(
        'auth-advanced',
        detected,
        {
            apply: true,
            features: ADVANCED_FEATURES,
            installAdmin: false
        }
    );

    assert.equal(result.complete, true, JSON.stringify({
        status: result.status,
        blockers: result.blockers,
        instructions: result.instructions
    }));

    execNpmSync(
        ['install', '--no-fund', '--no-audit'],
        {
            cwd: project.frontendDir,
            stdio: 'pipe',
            windowsHide: true
        }
    );

    execNpmSync(
        ['exec', '--', 'next', 'build'],
        {
            cwd: project.frontendDir,
            stdio: 'pipe',
            windowsHide: true,
            env: {
                ...process.env,
                NEXT_TELEMETRY_DISABLED: '1'
            }
        }
    );

    assert.ok(
        fs.existsSync(
            path.join(project.frontendDir, '.next')
        )
    );
});
