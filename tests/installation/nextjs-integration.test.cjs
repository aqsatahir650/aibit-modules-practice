const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const {
    applyApplicationIntegration,
    planApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

const {
    detectProjectPaths
} = require('../../packages/module-cli/src/project-config');

const ROOT = path.resolve(__dirname, '..', '..');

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

    // Installable auth module stubs for import resolution during build tests.
    write(
        path.join(client, 'src', 'modules', 'auth', 'index.js'),
        "export function Login(){ return null; }\n" +
        "export function Register(){ return null; }\n" +
        "export function resolveAuthConfig(){ return {}; }\n"
    );

    return {
        root,
        frontendDir: client,
        backendDir: server,
        language,
        router
    };
}

test('plans Next.js App Router authentication integration', () => {

    const project = createNextExpressFixture({
        router: 'app',
        language: 'typescript',
        backendPort: 4000
    });

    const detected = detectProjectPaths(project.root);

    assert.equal(detected.frontend.framework, 'nextjs');

    const plan = planApplicationIntegration(
        'auth',
        detected
    );

    assert.equal(plan.supported, true);
    assert.equal(plan.framework, 'nextjs');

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
        'auth',
        detected,
        { apply: true }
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

    assert.match(layout, /AiBitClientProvider/);
    assert.match(layout, /\{children\}/);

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
    assert.match(config, /\/auth\/:path\*/);
    assert.match(config, /localhost:4000/);

    const server = fs.readFileSync(
        path.join(project.backendDir, 'src', 'index.js'),
        'utf8'
    );

    assert.match(server, /__aibitMountAuth/);
    assert.match(server, /dynamic import|await import/);
    assert.match(
        server,
        /import\(['"]\.\.\/modules\/auth\/index\.js['"]\)/
    );
    assert.match(server, /signup:\s*true/);

    // Catch-all 404 must run after await __aibitMountAuth inside start.
    const startBody = server.match(
        /async function __aibitStart\(\) \{([\s\S]*?)\n\}/
    );

    assert.ok(startBody, 'expected __aibitStart bootstrap');
    assert.match(startBody[1], /await __aibitMountAuth/);
    assert.match(startBody[1], /status\(404\)/);
    assert.ok(
        startBody[1].indexOf('await __aibitMountAuth') <
        startBody[1].indexOf('status(404)')
    );

    const again = applyApplicationIntegration(
        'auth',
        detected,
        { apply: true }
    );

    assert.equal(again.complete, true);
    assert.equal(again.changes.length, 0);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('applies Next.js Pages Router TypeScript integration', () => {

    const project = createNextExpressFixture({
        router: 'pages',
        language: 'typescript',
        backendPort: 4100
    });

    const detected = detectProjectPaths(project.root);

    const result = applyApplicationIntegration(
        'auth',
        detected,
        {
            apply: true,
            features: { signup: false }
        }
    );

    assert.equal(result.complete, true, JSON.stringify({
        status: result.status,
        blockers: result.blockers,
        instructions: result.instructions
    }));

    assert.ok(
        fs.existsSync(
            path.join(
                project.frontendDir,
                'pages',
                'login.tsx'
            )
        )
    );

    assert.equal(
        fs.existsSync(
            path.join(
                project.frontendDir,
                'pages',
                'register.tsx'
            )
        ),
        false
    );

    const server = fs.readFileSync(
        path.join(project.backendDir, 'src', 'index.js'),
        'utf8'
    );

    assert.match(server, /signup:\s*false/);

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
        'auth',
        detectProjectPaths(project.root),
        { apply: true }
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

    // Use real auth components for a meaningful compile.
    fs.cpSync(
        path.join(ROOT, 'registry', 'auth', 'frontend'),
        path.join(
            project.frontendDir,
            'src',
            'modules',
            'auth'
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
                axios: '^1.7.0',
                '@aqsatahir650/practice-core-react':
                    `file:${path.join(
                        ROOT,
                        'packages',
                        'core-react'
                    ).replace(/\\/g, '/')}`
            }
        }, null, 2)
    );

    const detected = detectProjectPaths(project.root);

    const result = applyApplicationIntegration(
        'auth',
        detected,
        { apply: true }
    );

    assert.equal(result.complete, true);

    execFileSync(
        'npm',
        ['install', '--no-fund', '--no-audit'],
        {
            cwd: project.frontendDir,
            stdio: 'pipe',
            windowsHide: true,
            shell: process.platform === 'win32'
        }
    );

    execFileSync(
        'npx',
        ['next', 'build'],
        {
            cwd: project.frontendDir,
            stdio: 'pipe',
            windowsHide: true,
            shell: process.platform === 'win32',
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
