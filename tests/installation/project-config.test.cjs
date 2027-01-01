const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    detectProjectPaths,
    saveProjectConfig
} = require(
    '../../packages/module-cli/src/project-config'
);

function createFixture(t) {

    const root = fs.realpathSync(
        fs.mkdtempSync(
            path.join(os.tmpdir(), 'aibit-project-')
        )
    );

    t.after(() => {

        fs.rmSync(root, {
            recursive: true,
            force: true
        });
    });

    return root;
}

function createPackage(root, directory, dependencies) {

    const location = path.join(
        root,
        directory
    );

    fs.mkdirSync(location, {
        recursive: true
    });

    fs.writeFileSync(
        path.join(location, 'package.json'),

        JSON.stringify({
            name: 'test-project',
            dependencies
        })
    );

    return location;
}

const frontendDependencies = {
    react: '^19.0.0',
    vite: '^8.0.0'
};

const backendDependencies = {
    express: '^4.0.0'
};

test('detects root frontend and server backend', t => {

    const root = createFixture(t);

    createPackage(
        root,
        '.',
        frontendDependencies
    );

    const backend = createPackage(
        root,
        'server',
        backendDependencies
    );

    const result = detectProjectPaths(root);

    assert.equal(result.frontendDir, root);

    assert.equal(result.backendDir, backend);
});

test('detects separate frontend and backend directories', t => {

    const root = createFixture(t);

    const frontend = createPackage(
        root,
        'frontend',
        frontendDependencies
    );

    const backend = createPackage(
        root,
        'backend',
        backendDependencies
    );

    const result = detectProjectPaths(root);

    assert.equal(result.frontendDir, frontend);

    assert.equal(result.backendDir, backend);
});

test('detects apps web and api structure', t => {

    const root = createFixture(t);

    const frontend = createPackage(
        root,
        'apps/web',
        frontendDependencies
    );

    const backend = createPackage(
        root,
        'apps/api',
        backendDependencies
    );

    const result = detectProjectPaths(root);

    assert.equal(result.frontendDir, frontend);

    assert.equal(result.backendDir, backend);
});

test('saves and reuses project configuration', t => {

    const root = createFixture(t);

    createPackage(
        root,
        '.',
        frontendDependencies
    );

    createPackage(
        root,
        'server',
        backendDependencies
    );

    const initial = detectProjectPaths(root);

    assert.equal(initial.existingConfig, false);

    assert.equal(
        fs.existsSync(path.join(root, 'aibit.json')),
        false
    );

    saveProjectConfig(initial);

    const saved = detectProjectPaths(root);

    assert.equal(saved.existingConfig, true);

    assert.equal(
        saved.config.backend.directory,
        'server'
    );
});

test('rejects ambiguous backend detection', t => {

    const root = createFixture(t);

    createPackage(
        root,
        '.',
        frontendDependencies
    );

    createPackage(
        root,
        'server',
        backendDependencies
    );

    createPackage(
        root,
        'backend',
        backendDependencies
    );

    assert.throws(
        () => detectProjectPaths(root),
        /Multiple supported backend|Cannot uniquely detect backend/
    );
});

test('detects Next.js App Router client with Express server', t => {

    const root = createFixture(t);

    const frontend = createPackage(
        root,
        'client',
        {
            next: '16.0.0',
            react: '^19.0.0',
            'react-dom': '^19.0.0',
            typescript: '^5.0.0'
        }
    );

    fs.mkdirSync(
        path.join(frontend, 'src', 'app'),
        { recursive: true }
    );

    fs.writeFileSync(
        path.join(frontend, 'src', 'app', 'layout.tsx'),
        'export default function RootLayout({ children }) { return children; }\n'
    );

    fs.writeFileSync(
        path.join(frontend, 'tsconfig.json'),
        '{}\n'
    );

    const backend = createPackage(
        root,
        'server',
        backendDependencies
    );

    const result = detectProjectPaths(root);

    assert.equal(result.frontendDir, frontend);
    assert.equal(result.backendDir, backend);
    assert.equal(result.frontend.framework, 'nextjs');
    assert.equal(result.frontend.nextRouter.router, 'app');
    assert.equal(result.frontend.language, 'typescript');
    assert.equal(result.backend.framework, 'express');
});

test('rejects unsupported Vue frontend', t => {

    const root = createFixture(t);

    createPackage(
        root,
        'client',
        { vue: '^3.0.0' }
    );

    createPackage(
        root,
        'server',
        backendDependencies
    );

    assert.throws(
        () => detectProjectPaths(root),
        /Unsupported frontend|No supported frontend/
    );
});

test('rejects configured paths outside project root', t => {

    const root = createFixture(t);

    fs.writeFileSync(
        path.join(root, 'aibit.json'),

        JSON.stringify({
            schemaVersion: 1,

            frontend: {
                directory: '..'
            },

            backend: {
                directory: 'server'
            }
        })
    );

    assert.throws(
        () => detectProjectPaths(root),
        /outside the project root/
    );
});