const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    applyApplicationIntegration,
    planApplicationIntegration,
    ensureAuthRoutes,
    wrapMainWithProvider,
    ensureViteProxy,
    detectBackendPort,
    inspectIntegrationState
} = require('../../packages/module-cli/src/integration-engine');

function createBaseProject(overrides = {}) {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-integration-')
    );

    const frontend = path.join(root, 'frontend');
    const backend = path.join(root, 'backend');

    fs.mkdirSync(path.join(frontend, 'src'), {
        recursive: true
    });

    fs.mkdirSync(backend, { recursive: true });

    fs.writeFileSync(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'frontend',
            dependencies: {
                react: '19.0.0',
                vite: '6.0.0'
            }
        })
    );

    fs.writeFileSync(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'backend',
            dependencies: {
                express: '4.19.2'
            }
        })
    );

    const main =
        overrides.main ||
        `import { StrictMode } from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import App from './App.jsx';\n\n` +
        `createRoot(document.getElementById('root')).render(\n` +
        `  <StrictMode>\n` +
        `    <App />\n` +
        `  </StrictMode>,\n` +
        `)\n`;

    const app =
        overrides.app ||
        `export default function App() {\n` +
        `  return <div>Home</div>;\n` +
        `}\n`;

    const vite =
        overrides.vite ||
        `import { defineConfig } from 'vite';\n` +
        `import react from '@vitejs/plugin-react';\n\n` +
        `export default defineConfig({\n` +
        `  plugins: [react()],\n` +
        `})\n`;

    const server =
        overrides.server ||
        `import express from 'express';\n\n` +
        `const app = express();\n` +
        `app.use(express.json());\n\n` +
        `const db = {};\n\n` +
        `app.listen(4000);\n`;

    fs.writeFileSync(
        path.join(frontend, 'src', 'main.jsx'),
        main
    );

    fs.writeFileSync(
        path.join(frontend, 'src', 'App.jsx'),
        app
    );

    fs.writeFileSync(
        path.join(frontend, 'vite.config.js'),
        vite
    );

    fs.writeFileSync(
        path.join(backend, 'index.js'),
        server
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend,
        config: overrides.config || {
            schemaVersion: 1,
            frontend: { directory: 'frontend' },
            backend: { directory: 'backend' }
        }
    };
}

test('plans deterministic frontend and backend integration', () => {

    const project = createBaseProject({
        app:
            `import { Routes, Route } from 'react-router-dom';\n\n` +
            `export default function App() {\n` +
            `  return (\n` +
            `    <Routes>\n` +
            `      <Route path="/" element={<div>Home</div>} />\n` +
            `    </Routes>\n` +
            `  );\n` +
            `}\n`,
        vite:
            `import { defineConfig } from 'vite';\n\n` +
            `export default defineConfig({\n` +
            `  server: {\n` +
            `    port: 5173\n` +
            `  }\n` +
            `});\n`,
        server:
            `import express from 'express';\n\n` +
            `const app = express();\n` +
            `app.use(express.json());\n\n` +
            `const db = {};\n\n` +
            `app.listen(5000);\n`
    });

    const plan = planApplicationIntegration(
        'auth',
        project
    );

    assert.equal(plan.supported, true);
    assert.ok(plan.frontend.appFile);
    assert.ok(plan.backend.serverFile);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('integrates standard Vite app without React Router', () => {

    const project = createBaseProject();

    const result = applyApplicationIntegration(
        'auth',
        project,
        { apply: true }
    );

    assert.equal(result.complete, true);
    assert.equal(result.applied, true);

    const app = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const main = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'main.jsx'),
        'utf8'
    );

    const vite = fs.readFileSync(
        path.join(project.frontendDir, 'vite.config.js'),
        'utf8'
    );

    assert.match(app, /AiBitAuthPathRouter/);
    assert.match(app, /<Login\s*\/>/);
    assert.match(app, /<Register\s*\/>/);
    assert.match(app, /function App\(/);
    assert.match(app, /Home/);
    assert.match(main, /AiBitProvider/);
    assert.match(main, /StrictMode/);
    assert.match(vite, /server\s*:/);
    assert.match(vite, /['"]\/auth['"]/);
    assert.match(vite, /localhost:4000/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('wraps StrictMode main.jsx with trailing comma', () => {

    const source =
        `import { StrictMode } from 'react';\n` +
        `import { createRoot } from 'react-dom/client';\n` +
        `import App from './App.jsx';\n\n` +
        `createRoot(document.getElementById('root')).render(\n` +
        `  <StrictMode>\n` +
        `    <App />\n` +
        `  </StrictMode>,\n` +
        `)\n`;

    const result = wrapMainWithProvider(source);

    assert.equal(result.complete, true);
    assert.match(result.source, /AiBitProvider/);
    assert.match(result.source, /StrictMode/);
    assert.match(
        result.source,
        /from '@aqsatahir650\/practice-core-react'/
    );

    const again = wrapMainWithProvider(result.source);
    assert.equal(again.changed, false);
});

test('adds Vite proxy when server section is absent', () => {

    const source =
        `import { defineConfig } from 'vite';\n` +
        `import react from '@vitejs/plugin-react';\n\n` +
        `export default defineConfig({\n` +
        `  plugins: [react()],\n` +
        `})\n`;

    const result = ensureViteProxy(source, '/auth', {
        backendPort: 4000
    });

    assert.equal(result.changed, true);
    assert.match(result.source, /plugins:\s*\[react\(\)\]/);
    assert.match(result.source, /proxy/);
    assert.match(result.source, /localhost:4000/);
});

test('reuses existing compatible Vite proxy', () => {

    const source =
        `export default defineConfig({\n` +
        `  server: {\n` +
        `    proxy: {\n` +
        `      '/auth': {\n` +
        `        target: 'http://localhost:4000',\n` +
        `        changeOrigin: true\n` +
        `      }\n` +
        `    }\n` +
        `  }\n` +
        `})\n`;

    const result = ensureViteProxy(source, '/auth', {
        backendPort: 4000
    });

    assert.equal(result.changed, false);
    assert.match(result.note || '', /retained/i);
});

test('detects conflicting Vite proxy target', () => {

    const source =
        `export default defineConfig({\n` +
        `  server: {\n` +
        `    proxy: {\n` +
        `      '/auth': {\n` +
        `        target: 'http://localhost:9999',\n` +
        `        changeOrigin: true\n` +
        `      }\n` +
        `    }\n` +
        `  }\n` +
        `})\n`;

    const result = ensureViteProxy(source, '/auth', {
        backendPort: 4000
    });

    assert.equal(result.changed, false);
    assert.ok(result.conflicts?.length);
});

test('blocks Vite proxy when backend port is unknown', () => {

    const source =
        `export default defineConfig({\n` +
        `  plugins: []\n` +
        `})\n`;

    const result = ensureViteProxy(source, '/auth', {
        backendPort: null
    });

    assert.equal(result.changed, false);
    assert.ok(result.blockers?.length);
});

test('detects backend port from server source and aibit config', () => {

    const project = createBaseProject({
        server:
            `const app = express();\napp.listen(4100);\n`,
        config: {
            schemaVersion: 1,
            frontend: { directory: 'frontend' },
            backend: {
                directory: 'backend',
                port: 4200
            }
        }
    });

    const fromConfig = detectBackendPort(
        project,
        path.join(project.backendDir, 'index.js')
    );

    assert.equal(fromConfig.port, 4200);

    delete project.config.backend.port;

    const fromSource = detectBackendPort(
        project,
        path.join(project.backendDir, 'index.js')
    );

    assert.equal(fromSource.port, 4100);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('integrates existing React Router app without replacing routes', () => {

    const project = createBaseProject({
        app:
            `import { Routes, Route } from 'react-router-dom';\n\n` +
            `export default function App() {\n` +
            `  return (\n` +
            `    <Routes>\n` +
            `      <Route path="/" element={<div>Home</div>} />\n` +
            `      <Route path="/about" element={<div>About</div>} />\n` +
            `    </Routes>\n` +
            `  );\n` +
            `}\n`,
        server:
            `import express from 'express';\nconst app = express();\n` +
            `app.use(express.json());\nconst db = {};\napp.listen(5000);\n`
    });

    const result = applyApplicationIntegration(
        'auth',
        project,
        { apply: true }
    );

    const app = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    assert.equal(result.complete, true);
    assert.match(app, /path="\/about"/);
    assert.match(app, /path="\/login"/);
    assert.match(app, /path="\/register"/);
    assert.equal(
        (app.match(/<Routes/g) || []).length,
        1
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('duplicate integration attempts are idempotent', () => {

    const project = createBaseProject();

    const first = applyApplicationIntegration(
        'auth',
        project,
        { apply: true }
    );

    const second = applyApplicationIntegration(
        'auth',
        project,
        { apply: true }
    );

    assert.equal(first.complete, true);
    assert.equal(second.complete, true);
    assert.equal(second.changes.length, 0);
    assert.equal(
        second.status,
        'already-integrated'
    );

    const appAfterFirst = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const appAfterSecond = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    assert.equal(appAfterFirst, appAfterSecond);
    assert.match(appAfterSecond, /AiBitAuthPathRouter/);
    assert.equal(
        (appAfterSecond.match(
            /export default function AiBitIntegratedApp/g
        ) || []).length,
        1
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('respects disabled signup feature', () => {

    const source =
        `export default function App() {\n` +
        `  return <div>Home</div>;\n` +
        `}\n`;

    const result = ensureAuthRoutes(source, {
        signupEnabled: false
    });

    assert.equal(result.complete, true);
    assert.match(result.source, /<Login\s*\/>/);
    assert.doesNotMatch(
        result.source,
        /return <Register\s*\/>/
    );
});

test('detects existing /auth route conflicts', () => {

    const project = createBaseProject({
        server:
            `import express from 'express';\n` +
            `const app = express();\n` +
            `app.use('/auth', (req, res) => res.end());\n` +
            `app.listen(5000);\n`
    });

    const beforeApp = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const result = applyApplicationIntegration(
        'auth',
        project,
        { apply: true }
    );

    const afterApp = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    assert.equal(result.applied, false);
    assert.ok(result.blockers?.length);
    assert.equal(beforeApp, afterApp);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('inspectIntegrationState recognizes completed manual integration', () => {

    const project = createBaseProject();

    applyApplicationIntegration('auth', project, {
        apply: true
    });

    const inspection = inspectIntegrationState(
        'auth',
        project
    );

    assert.equal(inspection.alreadyIntegrated, true);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});
