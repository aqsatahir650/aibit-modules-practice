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

const ADVANCED_FEATURES = {
    login: true,
    'email-login': true,
    signup: true
};

function applyAdvanced(project, extra = {}) {
    return applyApplicationIntegration(
        'auth-advanced',
        project,
        {
            apply: true,
            features: ADVANCED_FEATURES,
            installAdmin: false,
            ...extra
        }
    );
}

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

test('planApplicationIntegration throws for discontinued basic auth', () => {

    const project = createBaseProject();

    assert.throws(
        () => planApplicationIntegration('auth', project),
        /no longer distributed/
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('applyApplicationIntegration throws for discontinued basic auth', () => {

    const project = createBaseProject();

    assert.throws(
        () => applyApplicationIntegration('auth', project, {
            apply: true
        }),
        /no longer distributed/
    );

    const app = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    assert.match(app, /Home/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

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
        'auth-advanced',
        project,
        { features: ADVANCED_FEATURES }
    );

    assert.equal(plan.supported, true);
    assert.equal(plan.module, 'auth-advanced');
    assert.ok(plan.frontend.appFile);
    assert.ok(plan.backend.serverFile);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('integrates standard Vite app without React Router', () => {

    const project = createBaseProject();

    const result = applyAdvanced(project);

    assert.equal(result.complete, true, JSON.stringify({
        status: result.status,
        blockers: result.blockers,
        instructions: result.instructions
    }));
    assert.equal(result.applied, true);

    const app = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const main = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'main.jsx'),
        'utf8'
    );

    const router = fs.readFileSync(
        path.join(
            project.frontendDir,
            'src',
            'aibit',
            'AiBitAuthAdvancedPathRouter.jsx'
        ),
        'utf8'
    );

    const vite = fs.readFileSync(
        path.join(project.frontendDir, 'vite.config.js'),
        'utf8'
    );

    const server = fs.readFileSync(
        path.join(project.backendDir, 'index.js'),
        'utf8'
    );

    assert.match(app, /function App\(/);
    assert.match(app, /Home/);
    assert.doesNotMatch(app, /<LoginForm\s*\/>/);
    assert.match(main, /AuthAdvancedProvider/);
    assert.match(main, /AiBitAuthAdvancedPathRouter/);
    assert.match(main, /StrictMode/);
    assert.match(router, /<LoginForm\s*\/>/);
    assert.match(router, /<RegisterForm\s*\/>/);
    assert.match(vite, /server\s*:/);
    assert.match(vite, /['"]\/api\/v1\/auth['"]/);
    assert.match(vite, /localhost:4000/);
    assert.match(server, /createAuthModule/);
    assert.match(server, /modules\/auth-advanced\/index\.js/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('preserves complex App hooks and routes via path router', () => {

    const project = createBaseProject({
        app:
            `import { useState, useEffect } from 'react';\n\n` +
            `export default function App() {\n` +
            `  const [items, setItems] = useState([]);\n` +
            `  const [query, setQuery] = useState('');\n\n` +
            `  useEffect(() => {\n` +
            `    fetch('/api/items')\n` +
            `      .then(response => response.json())\n` +
            `      .then(setItems)\n` +
            `      .catch(() => setItems([]));\n` +
            `  }, []);\n\n` +
            `  function handleSubmit(event) {\n` +
            `    event.preventDefault();\n` +
            `    setQuery('');\n` +
            `  }\n\n` +
            `  return (\n` +
            `    <main>\n` +
            `      <h1>Inventory</h1>\n` +
            `      <form onSubmit={handleSubmit}>\n` +
            `        <input value={query} onChange={event => setQuery(event.target.value)} />\n` +
            `      </form>\n` +
            `      <ul>{items.map(item => <li key={item}>{item}</li>)}</ul>\n` +
            `    </main>\n` +
            `  );\n` +
            `}\n`
    });

    const result = applyAdvanced(project);

    assert.equal(result.complete, true, JSON.stringify({
        status: result.status,
        blockers: result.blockers,
        instructions: result.instructions
    }));

    const app = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const main = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'main.jsx'),
        'utf8'
    );

    assert.match(app, /useState/);
    assert.match(app, /useEffect/);
    assert.match(app, /Inventory/);
    assert.match(main, /AiBitAuthAdvancedPathRouter/);
    assert.match(main, /AuthAdvancedProvider/);

    const again = applyAdvanced(project);

    assert.equal(again.complete, true);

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

    const result = ensureViteProxy(source, '/api/v1/auth', {
        backendPort: 4000
    });

    assert.equal(result.changed, true);
    assert.match(result.source, /plugins:\s*\[react\(\)\]/);
    assert.match(result.source, /proxy/);
    assert.match(result.source, /localhost:4000/);
    assert.match(result.source, /\/api\/v1\/auth/);
});

test('reuses existing compatible Vite proxy', () => {

    const source =
        `export default defineConfig({\n` +
        `  server: {\n` +
        `    proxy: {\n` +
        `      '/api/v1/auth': {\n` +
        `        target: 'http://localhost:4000',\n` +
        `        changeOrigin: true\n` +
        `      }\n` +
        `    }\n` +
        `  }\n` +
        `})\n`;

    const result = ensureViteProxy(source, '/api/v1/auth', {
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
        `      '/api/v1/auth': {\n` +
        `        target: 'http://localhost:9999',\n` +
        `        changeOrigin: true\n` +
        `      }\n` +
        `    }\n` +
        `  }\n` +
        `})\n`;

    const result = ensureViteProxy(source, '/api/v1/auth', {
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

    const result = ensureViteProxy(source, '/api/v1/auth', {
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

    const result = applyAdvanced(project);

    const app = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const main = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'main.jsx'),
        'utf8'
    );

    assert.equal(result.complete, true, JSON.stringify({
        status: result.status,
        blockers: result.blockers,
        instructions: result.instructions
    }));
    assert.match(app, /path="\/about"/);
    assert.match(app, /path="\/login"/);
    assert.match(app, /path="\/register"/);
    assert.match(app, /LoginForm/);
    assert.match(app, /RegisterForm/);
    assert.equal(
        (app.match(/<Routes/g) || []).length,
        1
    );
    assert.match(main, /AuthAdvancedProvider/);
    assert.doesNotMatch(main, /AiBitAuthAdvancedPathRouter/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('duplicate integration attempts are idempotent', () => {

    const project = createBaseProject();

    const first = applyAdvanced(project);
    const second = applyAdvanced(project);

    assert.equal(first.complete, true, JSON.stringify({
        status: first.status,
        blockers: first.blockers,
        instructions: first.instructions
    }));
    assert.equal(second.complete, true);
    assert.equal(second.changes.length, 0);
    assert.equal(
        second.status,
        'already-integrated'
    );

    const mainAfterFirst = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'main.jsx'),
        'utf8'
    );

    const mainAfterSecond = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'main.jsx'),
        'utf8'
    );

    const appAfterSecond = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    assert.equal(mainAfterFirst, mainAfterSecond);
    assert.match(mainAfterSecond, /AiBitAuthAdvancedPathRouter/);
    assert.match(appAfterSecond, /Home/);
    assert.equal(
        (mainAfterSecond.match(
            /AiBitAuthAdvancedPathRouter/g
        ) || []).length >= 2,
        true
    );

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('respects disabled signup feature', () => {

    const routerSource = require(
        '../../packages/module-cli/src/adapters/vite-auth-routing'
    ).buildAuthPathRouterSource(false);

    assert.match(routerSource, /<Login\s*\/>/);
    assert.doesNotMatch(
        routerSource,
        /return <Register\s*\/>/
    );
    assert.doesNotMatch(
        routerSource,
        /from '\.\.\/modules\/auth'[\s\S]*Register/
    );

    const withRouter =
        `import { Routes, Route } from 'react-router-dom';\n` +
        `export default function App() {\n` +
        `  return (\n` +
        `    <Routes>\n` +
        `      <Route path="/" element={<div>Home</div>} />\n` +
        `    </Routes>\n` +
        `  );\n` +
        `}\n`;

    const result = ensureAuthRoutes(withRouter, {
        signupEnabled: false
    });

    assert.equal(result.complete, true);
    assert.match(result.source, /path="\/login"/);
    assert.doesNotMatch(
        result.source,
        /path="\/register"/
    );

    const project = createBaseProject({
        app: withRouter
    });

    const applied = applyApplicationIntegration(
        'auth-advanced',
        project,
        {
            apply: true,
            features: {
                login: true,
                'email-login': true,
                signup: false
            },
            installAdmin: false
        }
    );

    assert.equal(applied.complete, true, JSON.stringify({
        status: applied.status,
        blockers: applied.blockers,
        instructions: applied.instructions
    }));

    const app = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    assert.match(app, /path="\/login"/);
    assert.doesNotMatch(app, /path="\/register"/);
    assert.doesNotMatch(app, /RegisterForm/);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('detects existing /api/v1/auth route conflicts', () => {

    const project = createBaseProject({
        server:
            `import express from 'express';\n` +
            `const app = express();\n` +
            `app.use('/api/v1/auth', (req, res) => res.end());\n` +
            `app.listen(5000);\n`
    });

    const beforeApp = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const result = applyAdvanced(project);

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

    applyAdvanced(project);

    const inspection = inspectIntegrationState(
        'auth-advanced',
        project,
        {
            features: ADVANCED_FEATURES,
            installAdmin: false
        }
    );

    assert.equal(inspection.alreadyIntegrated, true);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});
