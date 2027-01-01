const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    resolveApplicationOriginConfig,
    ensureApplicationOriginEnv,
    collectFrontendUrlCandidates,
    normalizeOriginUrl
} = require('../../packages/module-cli/src/frontend-url');

const {
    applyApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

function tempProject(prefix = 'aibit-origin-') {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    return {
        root,
        frontend: path.join(root, 'client'),
        backend: path.join(root, 'server')
    };
}

test('detects Vite default origin as http://localhost:5173', () => {
    const { frontend, root } = tempProject();

    try {
        write(
            path.join(frontend, 'package.json'),
            JSON.stringify({
                name: 'client',
                dependencies: { react: '19.0.0', vite: '6.0.0' }
            })
        );
        write(
            path.join(frontend, 'vite.config.js'),
            "import { defineConfig } from 'vite';\nexport default defineConfig({});\n"
        );

        const candidates = collectFrontendUrlCandidates(frontend, {
            framework: 'vite-react'
        });

        assert.ok(
            candidates.some(item => item.url === 'http://localhost:5173')
        );

        const resolved = resolveApplicationOriginConfig({
            frontendDir: frontend,
            framework: 'vite-react'
        });

        assert.equal(resolved.status, 'resolved');
        assert.equal(resolved.appUrl, 'http://localhost:5173');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('detects custom Vite port from vite.config and scripts', () => {
    const { frontend, root } = tempProject();

    try {
        write(
            path.join(frontend, 'package.json'),
            JSON.stringify({
                name: 'client',
                scripts: { dev: 'vite --port 5174' },
                dependencies: { vite: '6.0.0' }
            })
        );
        write(
            path.join(frontend, 'vite.config.js'),
            "export default { server: { port: 5174, host: '127.0.0.1' } };\n"
        );

        const resolved = resolveApplicationOriginConfig({
            frontendDir: frontend,
            framework: 'vite'
        });

        assert.equal(resolved.appUrl, 'http://127.0.0.1:5174');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('detects Next.js default origin as http://localhost:3000', () => {
    const { frontend, root } = tempProject();

    try {
        write(
            path.join(frontend, 'package.json'),
            JSON.stringify({
                name: 'client',
                dependencies: { next: '15.0.0', react: '19.0.0' }
            })
        );

        const resolved = resolveApplicationOriginConfig({
            frontendDir: frontend,
            framework: 'nextjs-app'
        });

        assert.equal(resolved.appUrl, 'http://localhost:3000');
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('preserves production APP_URL and rejects wildcards', () => {
    const { frontend, backend, root } = tempProject();

    try {
        write(
            path.join(frontend, 'package.json'),
            JSON.stringify({
                name: 'client',
                dependencies: { vite: '6.0.0' }
            })
        );
        write(
            path.join(frontend, 'vite.config.js'),
            'export default {};\n'
        );
        write(
            path.join(backend, '.env'),
            'APP_URL=https://app.example.com\nCORS_ORIGINS=*\n'
        );

        const resolved = resolveApplicationOriginConfig({
            frontendDir: frontend,
            backendDir: backend,
            framework: 'vite'
        });

        assert.equal(resolved.appUrl, 'https://app.example.com');
        assert.equal(resolved.action, 'repair');
        assert.ok(!resolved.corsOrigins.includes('*'));

        const written = ensureApplicationOriginEnv({
            frontendDir: frontend,
            backendDir: backend,
            framework: 'vite',
            apply: true
        });

        const env = fs.readFileSync(path.join(backend, '.env'), 'utf8');
        assert.match(env, /APP_URL=https:\/\/app\.example\.com/);
        assert.match(env, /CORS_ORIGINS=https:\/\/app\.example\.com/);
        assert.doesNotMatch(env, /CORS_ORIGINS=\*/);
        assert.equal(written.changed, true);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('repairs missing Vite APP_URL via integrate --apply', () => {
    const { frontend, backend, root } = tempProject();

    try {
        write(
            path.join(frontend, 'package.json'),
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
            path.join(frontend, 'vite.config.js'),
            "import { defineConfig } from 'vite';\nexport default defineConfig({});\n"
        );
        write(
            path.join(frontend, 'src', 'main.jsx'),
            "import { StrictMode } from 'react';\n" +
            "import { createRoot } from 'react-dom/client';\n" +
            "import App from './App.jsx';\n" +
            "createRoot(document.getElementById('root')).render(\n" +
            '  <StrictMode><App /></StrictMode>\n);\n'
        );
        write(
            path.join(frontend, 'src', 'App.jsx'),
            'export default function App() { return <div>Home</div>; }\n'
        );
        write(
            path.join(frontend, 'src', 'aibit', 'AuthAdvancedProvider.jsx'),
            'export function AuthAdvancedProvider({ children }) { return children; }\n' +
            'export default AuthAdvancedProvider;\n'
        );
        write(
            path.join(frontend, 'src', 'aibit', 'AiBitAuthAdvancedPathRouter.jsx'),
            'export function AiBitAuthAdvancedPathRouter({ children }) { return children; }\n' +
            'export default AiBitAuthAdvancedPathRouter;\n'
        );

        write(
            path.join(backend, 'package.json'),
            JSON.stringify({
                name: 'server',
                private: true,
                dependencies: { express: '5.0.0', mysql2: '3.14.0' }
            })
        );
        write(
            path.join(backend, 'src', 'index.js'),
            "const express = require('express');\n" +
            'const app = express();\n' +
            '// <aibit:auth-advanced>\n' +
            "const __aibitAuth = { config: { apiPrefix: '/api/v1/auth', trustProxy: 1 }, customerRouter: (req,res,next)=>next() };\n" +
            "app.set('trust proxy', 1);\n" +
            "app.use('/api/v1/auth', __aibitAuth.customerRouter);\n" +
            '// </aibit:auth-advanced>\n' +
            'app.listen(5000);\n'
        );
        write(path.join(backend, '.env'), 'PORT=5000\n');

        for (const [dir, name, version] of [
            [frontend, 'react', '19.0.0'],
            [frontend, 'react-dom', '19.0.0'],
            [frontend, 'vite', '6.0.0'],
            [backend, 'express', '5.0.0'],
            [backend, 'mysql2', '3.14.0']
        ]) {
            write(
                path.join(dir, 'node_modules', name, 'package.json'),
                JSON.stringify({ name, version })
            );
        }

        const result = applyApplicationIntegration(
            'auth-advanced',
            {
                frontendDir: frontend,
                backendDir: backend
            },
            {
                apply: true,
                features: {
                    login: true,
                    'email-login': true,
                    signup: true
                },
                installAdmin: false
            }
        );

        assert.equal(result.complete, true, JSON.stringify(result));
        assert.equal(
            result.applicationOrigin?.appUrl,
            'http://localhost:5173'
        );

        const env = fs.readFileSync(path.join(backend, '.env'), 'utf8');
        assert.match(env, /APP_URL=http:\/\/localhost:5173/);
        assert.match(env, /CORS_ORIGINS=http:\/\/localhost:5173/);

        const server = fs.readFileSync(
            path.join(backend, 'src', 'index.js'),
            'utf8'
        );
        assert.match(server, /CORS_ORIGINS/);
        assert.match(server, /value !== '\*'/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('explicit appUrl wins when detection is ambiguous', () => {
    const { frontend, backend, root } = tempProject();

    try {
        write(
            path.join(frontend, 'package.json'),
            JSON.stringify({
                name: 'client',
                scripts: { dev: 'vite --port 5173' },
                dependencies: { vite: '6.0.0' }
            })
        );
        write(
            path.join(frontend, 'vite.config.js'),
            'export default { server: { port: 5174 } };\n'
        );
        write(path.join(frontend, '.env'), 'APP_URL=http://localhost:5180\n');
        write(path.join(backend, '.env'), '');

        const ambiguous = resolveApplicationOriginConfig({
            frontendDir: frontend,
            backendDir: backend,
            framework: 'vite'
        });

        // High-confidence candidates from env + vite.config ports differ.
        assert.ok(
            ambiguous.status === 'ambiguous' ||
            ambiguous.status === 'resolved'
        );

        const explicit = ensureApplicationOriginEnv({
            frontendDir: frontend,
            backendDir: backend,
            framework: 'vite',
            appUrl: 'http://localhost:5199',
            apply: true
        });

        assert.equal(explicit.appUrl, 'http://localhost:5199');
        assert.equal(
            normalizeOriginUrl(
                fs.readFileSync(path.join(backend, '.env'), 'utf8')
                    .match(/APP_URL=(.*)/)[1]
            ),
            'http://localhost:5199'
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});


test('repairs stale localhost:3000 APP_URL for Vite apps', () => {
    const { frontend, backend, root } = tempProject();

    try {
        write(
            path.join(frontend, 'package.json'),
            JSON.stringify({
                name: 'client',
                dependencies: { vite: '6.0.0' }
            })
        );
        write(
            path.join(frontend, 'vite.config.js'),
            'export default {};\n'
        );
        write(
            path.join(backend, '.env'),
            'APP_URL=http://localhost:3000\n'
        );

        const written = ensureApplicationOriginEnv({
            frontendDir: frontend,
            backendDir: backend,
            framework: 'vite',
            apply: true
        });

        assert.equal(written.appUrl, 'http://localhost:5173');
        assert.equal(written.action, 'repair');
        assert.match(
            fs.readFileSync(path.join(backend, '.env'), 'utf8'),
            /APP_URL=http:\/\/localhost:5173/
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
