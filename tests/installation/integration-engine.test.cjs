const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    applyApplicationIntegration,
    planApplicationIntegration
} = require('../../packages/module-cli/src/integration-engine');

function createFixture() {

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

    fs.writeFileSync(
        path.join(frontend, 'src', 'main.jsx'),
        `import { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\n\ncreateRoot(document.getElementById('root')).render(<App />);\n`
    );

    fs.writeFileSync(
        path.join(frontend, 'src', 'App.jsx'),
        `import { Routes, Route } from 'react-router-dom';\n\nexport default function App() {\n  return (\n    <Routes>\n      <Route path="/" element={<div>Home</div>} />\n    </Routes>\n  );\n}\n`
    );

    fs.writeFileSync(
        path.join(frontend, 'vite.config.js'),
        `import { defineConfig } from 'vite';\n\nexport default defineConfig({\n  server: {\n    port: 5173\n  }\n});\n`
    );

    fs.writeFileSync(
        path.join(backend, 'index.js'),
        `import express from 'express';\n\nconst app = express();\napp.use(express.json());\n\nconst db = {};\n\napp.listen(5000);\n`
    );

    return {
        root,
        frontendDir: frontend,
        backendDir: backend
    };
}

test('plans deterministic frontend and backend integration', () => {

    const project = createFixture();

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

test('applies integration without destroying existing routes', () => {

    const project = createFixture();

    const originalApp = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const result = applyApplicationIntegration(
        'auth',
        project,
        { apply: true }
    );

    assert.equal(result.applied, true);

    const updatedApp = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'App.jsx'),
        'utf8'
    );

    const updatedMain = fs.readFileSync(
        path.join(project.frontendDir, 'src', 'main.jsx'),
        'utf8'
    );

    const updatedServer = fs.readFileSync(
        path.join(project.backendDir, 'index.js'),
        'utf8'
    );

    assert.match(updatedApp, /Home/);
    assert.match(updatedApp, /Login/);
    assert.match(updatedMain, /AiBitProvider/);
    assert.match(updatedServer, /mountAuthModule/);
    assert.match(updatedServer, /express\.json/);
    assert.notEqual(updatedApp, originalApp);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});

test('detects existing /auth route conflicts', () => {

    const project = createFixture();

    fs.writeFileSync(
        path.join(project.backendDir, 'index.js'),
        `import express from 'express';\nconst app = express();\napp.use('/auth', (req, res) => res.end());\napp.listen(5000);\n`
    );

    const result = applyApplicationIntegration(
        'auth',
        project,
        { apply: true }
    );

    assert.equal(result.applied, false);
    assert.ok(result.blockers?.length);

    fs.rmSync(project.root, {
        recursive: true,
        force: true
    });
});
