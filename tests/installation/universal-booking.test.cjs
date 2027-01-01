'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CLI = path.join(ROOT, 'packages', 'module-cli', 'bin', 'manage.js');
const REGISTRY_DIR = path.join(ROOT, 'packages', 'module-registry', 'registry');

const {
    loadRegistry,
    loadModule,
    listModules
} = require('../../packages/module-cli/src/source-registry');
const {
    resolvePresetKey,
    presetFeatureDefaults
} = require('../../packages/module-cli/src/booking-presets');
const {
    resolveFeatures
} = require('../../packages/module-cli/src/feature-resolver');
const {
    filterInventoryFiles
} = require('../../packages/module-cli/src/feature-source');
const {
    splitSqlStatements,
    inspectSchemaCompatibility
} = require('../../packages/module-cli/src/migrate');

function tempProject() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-universal-booking-'));
}

function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

function createClient(root, { framework = 'vite', withBackend = true } = {}) {
    const frontend = path.join(root, 'client');
    const backend = withBackend ? path.join(root, 'server') : null;

    fs.mkdirSync(frontend, { recursive: true });
    writeJson(path.join(frontend, 'package.json'), {
        name: 'booking-client',
        private: true,
        type: 'module',
        dependencies: {
            react: '^19.0.1',
            'react-dom': '^19.0.1',
            'lucide-react': '^0.546.0',
            ...(framework === 'vite' ? { vite: '^6.0.0' } : { next: '^15.3.2' })
        }
    });

    if (framework === 'vite') {
        fs.mkdirSync(path.join(frontend, 'src'), { recursive: true });
        fs.writeFileSync(
            path.join(frontend, 'src', 'App.jsx'),
            'export default function App() { return <div>Client</div>; }\n'
        );
        fs.writeFileSync(
            path.join(frontend, 'src', 'main.jsx'),
            "import { createRoot } from 'react-dom/client';\nimport App from './App.jsx';\ncreateRoot(document.getElementById('root')).render(<App />);\n"
        );
        fs.writeFileSync(
            path.join(frontend, 'index.html'),
            '<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>\n'
        );
        fs.writeFileSync(
            path.join(frontend, 'vite.config.js'),
            "import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\nexport default defineConfig({ plugins: [react()] });\n"
        );
    } else {
        fs.mkdirSync(path.join(frontend, 'src', 'app'), { recursive: true });
        fs.writeFileSync(
            path.join(frontend, 'src', 'app', 'layout.jsx'),
            'export default function RootLayout({ children }) { return <html><body>{children}</body></html>; }\n'
        );
        fs.writeFileSync(
            path.join(frontend, 'src', 'app', 'page.jsx'),
            'export default function Page() { return <main>Home</main>; }\n'
        );
        fs.writeFileSync(
            path.join(frontend, 'next.config.js'),
            'export default {};\n'
        );
    }

    if (backend) {
        fs.mkdirSync(backend, { recursive: true });
        writeJson(path.join(backend, 'package.json'), {
            name: 'booking-server',
            private: true,
            type: 'module',
            dependencies: {
                express: '^4.21.2',
                mysql2: '^3.14.0',
                cors: '^2.8.5',
                dotenv: '^17.2.3'
            }
        });
        fs.mkdirSync(path.join(backend, 'src'), { recursive: true });
        fs.writeFileSync(
            path.join(backend, 'src', 'index.js'),
            "import express from 'express';\nconst app = express();\napp.use(express.json());\napp.listen(4000);\n"
        );
        for (const [name, version] of [
            ['express', '4.21.2'],
            ['mysql2', '3.14.0'],
            ['cors', '2.8.5'],
            ['dotenv', '17.2.3']
        ]) {
            writeJson(path.join(backend, 'node_modules', name, 'package.json'), { name, version });
        }
    }

    for (const [name, version] of [
        ['react', '19.0.1'],
        ['react-dom', '19.0.1'],
        [framework === 'vite' ? 'vite' : 'next', framework === 'vite' ? '6.0.0' : '15.3.2'],
        ['lucide-react', '0.546.0']
    ]) {
        writeJson(path.join(frontend, 'node_modules', name, 'package.json'), { name, version });
    }

    return { frontend, backend };
}

function runCli(cwd, args) {
    return spawnSync(
        process.execPath,
        [CLI, ...args, '--registry-dir', REGISTRY_DIR],
        { cwd, encoding: 'utf8', windowsHide: true }
    );
}

test('registers universal-booking as a ready reusable module', () => {
    const registry = loadRegistry(REGISTRY_DIR);
    const modules = listModules(registry).map(item => item.name);
    assert.equal(modules.includes('universal-booking'), true);
    assert.equal(modules.includes('booking'), false);
    const moduleData = loadModule(registry, 'universal-booking');
    assert.equal(moduleData.manifest.kind, 'reusable-module');
    assert.equal(Object.keys(moduleData.manifest.features).length, 35);
    assert.equal(Object.keys(moduleData.manifest.presets.catalog).length, 18);
});

test('preset defaults do not enable every optional feature', () => {
    const registry = loadRegistry(REGISTRY_DIR);
    const manifest = loadModule(registry, 'universal-booking').manifest;
    for (const preset of Object.keys(manifest.presets.catalog)) {
        const defaults = presetFeatureDefaults(manifest, preset);
        const resolved = resolveFeatures(manifest.features, defaults).features;
        assert.equal(resolved['appointment-booking'], true);
        assert.equal(resolved['service-management'], true);
        assert.equal(resolved['payment-integration'], false);
        assert.equal(resolved['google-calendar'], false);
        assert.equal(resolved['inventory-integration'], false);
    }
    const hotel = resolveFeatures(
        manifest.features,
        presetFeatureDefaults(manifest, 'hotel-accommodation')
    ).features;
    assert.equal(hotel['overnight-reservations'], true);
    assert.equal(hotel['staff-portal'], false);
    const salon = resolveFeatures(
        manifest.features,
        presetFeatureDefaults(manifest, 'salon-spa')
    ).features;
    assert.equal(salon['overnight-reservations'], false);
    assert.equal(salon['staff-portal'], true);
});

test('unknown presets are rejected', () => {
    const registry = loadRegistry(REGISTRY_DIR);
    const manifest = loadModule(registry, 'universal-booking').manifest;
    assert.throws(() => resolvePresetKey(manifest, 'spaceship', { required: true }));
});

test('reduced salon install physically excludes unused optional files', () => {
    const project = tempProject();
    createClient(project, { framework: 'vite', withBackend: true });
    const setup = runCli(project, [
        'setup',
        'universal-booking',
        '--apply',
        '--preset',
        'salon-spa',
        '--features',
        'booking-reports=false,recurring-bookings=false,staff-portal=false',
        '--skip-install'
    ]);
    assert.equal(setup.status, 0, `${setup.stdout}\n${setup.stderr}`);

    const record = JSON.parse(
        fs.readFileSync(
            path.join(project, 'client', 'aibit-integration', 'universal-booking', 'installation.json'),
            'utf8'
        )
    );
    assert.equal(record.preset, 'salon-spa');
    assert.equal(record.features['appointment-booking'], true);
    assert.equal(record.features['recurring-bookings'], false);
    assert.equal(
        fs.existsSync(path.join(project, 'server', 'modules', 'universal-booking', 'services', 'recurringService.js')),
        false
    );
    assert.equal(
        fs.existsSync(path.join(project, 'client', 'src', 'modules', 'universal-booking', 'booking-staff', 'index.js')),
        false
    );
    assert.equal(
        fs.existsSync(path.join(project, 'client', 'src', 'modules', 'universal-booking', 'booking', 'fixtures', 'demoAuthFixture.js')),
        false
    );
    const adminController = fs.readFileSync(
        path.join(project, 'server', 'modules', 'universal-booking', 'controllers', 'adminController.js'),
        'utf8'
    );
    assert.equal(adminController.includes('../../../../../scripts/'), false);
    assert.equal(
        fs.existsSync(path.join(project, 'server', 'modules', 'universal-booking', 'seedPresetCatalog.js')),
        true
    );
    const barrel = fs.readFileSync(
        path.join(project, 'client', 'src', 'modules', 'universal-booking', 'index.js'),
        'utf8'
    );
    assert.equal(barrel.includes('booking-staff'), false);
    const app = fs.readFileSync(
        path.join(project, 'client', 'src', 'App.jsx'),
        'utf8'
    );
    assert.equal(app.includes("pathname === '/'"), false);
    assert.equal(record.features['payment-integration'], false);
    assert.equal(
        fs.existsSync(path.join(project, 'client', 'booking.config.json')),
        true
    );
});

test('all catalog presets persist through installation tracking', () => {
    const registry = loadRegistry(REGISTRY_DIR);
    const presets = Object.keys(
        loadModule(registry, 'universal-booking').manifest.presets.catalog
    );
    assert.equal(presets.length, 18);
    for (const preset of presets) {
        const project = tempProject();
        createClient(project);
        const setup = runCli(project, [
            'setup',
            'universal-booking',
            '--apply',
            '--preset',
            preset,
            '--accept-feature-defaults',
            '--skip-install'
        ]);
        assert.equal(setup.status, 0, `${preset}: ${setup.stderr || setup.stdout}`);
        const record = JSON.parse(
            fs.readFileSync(
                path.join(project, 'client', 'aibit-integration', 'universal-booking', 'installation.json'),
                'utf8'
            )
        );
        assert.equal(record.preset, preset);
        const defaults = presetFeatureDefaults(
            loadModule(registry, 'universal-booking').manifest,
            preset
        );
        assert.equal(record.features['appointment-booking'], true);
        assert.equal(
            record.features['payment-integration'],
            Boolean(defaults['payment-integration'])
        );
        assert.equal(
            record.features['overnight-reservations'],
            Boolean(defaults['overnight-reservations'])
        );
        const config = JSON.parse(
            fs.readFileSync(
                path.join(project, 'client', 'booking.config.json'),
                'utf8'
            )
        );
        assert.equal(config.preset, preset);
        if (preset === 'custom' || preset === 'multi-domain') {
            assert.equal(config.terminology, null);
            assert.equal(config.bookingModels, null);
        } else {
            assert.ok(config.terminology);
            assert.ok(config.bookingModels);
        }
    }
});

test('Next.js client installation writes app routes', () => {
    const project = tempProject();
    createClient(project, { framework: 'nextjs', withBackend: true });
    const setup = runCli(project, [
        'setup',
        'universal-booking',
        '--apply',
        '--preset',
        'salon-spa',
        '--accept-feature-defaults',
        '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    const bookPage = path.join(project, 'client', 'src', 'app', 'book', 'page.jsx');
    assert.equal(fs.existsSync(bookPage), true);
    const pageSource = fs.readFileSync(bookPage, 'utf8');
    assert.equal(pageSource.includes('@/modules/universal-booking'), false);
    assert.match(pageSource, /from '\.\.\/\.\.\/modules\/universal-booking'/);
    assert.match(pageSource, /Suspense/);
});

test('feature disable preserves files for runtime-only features and records state', () => {
    const project = tempProject();
    createClient(project);
    const setup = runCli(project, [
        'setup',
        'universal-booking',
        '--apply',
        '--preset',
        'salon-spa',
        '--accept-feature-defaults',
        '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);

    const disable = runCli(project, [
        'feature',
        'disable',
        'universal-booking',
        'guest-booking',
        '--apply'
    ]);
    assert.equal(disable.status, 0, disable.stderr || disable.stdout);

    const listed = runCli(project, ['feature', 'list', 'universal-booking']);
    assert.equal(listed.status, 0, listed.stderr || listed.stdout);
    assert.match(listed.stdout, /guest-booking/);
});

test('physical exclusion candidates are independently owned', () => {
    const registry = loadRegistry(REGISTRY_DIR);
    const moduleData = loadModule(registry, 'universal-booking');
    const reduced = resolveFeatures(moduleData.manifest.features, {
        ...presetFeatureDefaults(moduleData.manifest, 'salon-spa'),
        'recurring-bookings': false,
        'group-bookings': false,
        'package-booking': false,
        'waiting-list': false,
        'payment-integration': false,
        'booking-reminders': false,
        'google-calendar': false,
        'staff-portal': false,
        'booking-admin': true,
        'booking-reports': false,
        'realtime-updates': false,
        'integration-events': false
    }).features;
    const selected = filterInventoryFiles(
        moduleData.inventory.files,
        moduleData.manifest,
        reduced,
        { moduleDirectory: moduleData.directory }
    ).map(file => file.path);
    assert.equal(selected.includes('backend/services/recurringService.js'), false);
    assert.equal(selected.includes('backend/index.js'), true);
    assert.equal(selected.includes('frontend/booking/index.js'), true);
    assert.equal(
        selected.includes('migrations/019_policy_fields_reviews_favorites_and_events.sql'),
        true
    );
    assert.equal(
        selected.includes('migrations/020_staff_eligibility_themes_presets_and_recipes.sql'),
        true
    );
    assert.equal(selected.includes('migrations/010_waiting_list.sql'), false);
});

test('SQL splitter keeps Universal Booking PREPARE batches executable', () => {
    const statements = splitSqlStatements(
        "SET @sql := 'SELECT 1';\nPREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;\n"
    );
    assert.deepEqual(statements, [
        "SET @sql := 'SELECT 1'",
        'PREPARE stmt FROM @sql',
        'EXECUTE stmt',
        'DEALLOCATE PREPARE stmt'
    ]);
});

test('universal-booking migrations ignore unrelated host users tables', async () => {
    const result = await inspectSchemaCompatibility({
        query: async () => {
            throw new Error('universal-booking must not inspect host users tables');
        },
        moduleName: 'universal-booking',
        tablePrefix: 'booking_'
    });
    assert.equal(result.compatible, true);
    assert.equal(result.schemaFamily, 'independent');
    const longPrefix = await inspectSchemaCompatibility({
        query: async () => {
            throw new Error('universal-booking must not inspect host users tables');
        },
        moduleName: 'universal-booking',
        tablePrefix: 'booking_prefix_123456789'
    });
    assert.equal(longPrefix.tablePrefix, 'booking_prefix_123456789');
});

test('enabling a physically excluded feature restores its migration', () => {
    const project = tempProject();
    createClient(project);
    const setup = runCli(project, [
        'setup',
        'universal-booking',
        '--apply',
        '--preset',
        'salon-spa',
        '--features',
        'waiting-list=false',
        '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    const migration = path.join(
        project,
        'client',
        'aibit-integration',
        'universal-booking',
        'migrations',
        '010_waiting_list.sql'
    );
    assert.equal(fs.existsSync(migration), false);

    const enable = runCli(project, [
        'feature',
        'enable',
        'universal-booking',
        'waiting-list',
        '--apply'
    ]);
    assert.equal(enable.status, 0, enable.stderr || enable.stdout);
    assert.equal(fs.existsSync(migration), true);
});

test('frontend-only install uses an external booking backend URL', () => {
    const project = tempProject();
    createClient(project, { framework: 'vite', withBackend: false });
    const setup = runCli(project, [
        'setup',
        'universal-booking',
        '--apply',
        '--preset',
        'salon-spa',
        '--accept-feature-defaults',
        '--backend-url',
        'http://127.0.0.1:4010/api/v1/booking',
        '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    assert.equal(
        fs.existsSync(path.join(project, 'client', 'src', 'modules', 'universal-booking', 'booking', 'index.js')),
        true
    );
    assert.equal(fs.existsSync(path.join(project, 'server')), false);
    const config = fs.readFileSync(
        path.join(project, 'client', 'booking.config.json'),
        'utf8'
    );
    assert.match(config, /4010/);
    const app = fs.readFileSync(
        path.join(project, 'client', 'src', 'UniversalBookingApp.jsx'),
        'utf8'
    );
    assert.match(app, /4010/);
    assert.equal(
        fs.existsSync(path.join(project, 'client', 'modules', 'universal-booking')),
        false
    );
});

test('update preserves preset selection and client booking config edits', () => {
    const project = tempProject();
    createClient(project);
    const setup = runCli(project, [
        'setup',
        'universal-booking',
        '--apply',
        '--preset',
        'hotel-accommodation',
        '--accept-feature-defaults',
        '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);
    const configFile = path.join(project, 'client', 'booking.config.json');
    fs.writeFileSync(
        configFile,
        JSON.stringify({ preset: 'hotel-accommodation', customized: true }, null, 2)
    );
    const update = runCli(project, [
        'update',
        'universal-booking',
        '--apply'
    ]);
    assert.equal(update.status, 0, update.stderr || update.stdout);
    const record = JSON.parse(
        fs.readFileSync(
            path.join(project, 'client', 'aibit-integration', 'universal-booking', 'installation.json'),
            'utf8'
        )
    );
    assert.equal(record.preset, 'hotel-accommodation');
    assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).customized, true);
});
