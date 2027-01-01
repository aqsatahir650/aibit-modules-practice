#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SOURCE =
    'E:\\Documents\\aibit-universal-booking\\universal-booking';
const DESTINATION = path.join(ROOT, 'registry', 'universal-booking');

const APPLY = process.argv.includes('--apply');
const sourceArg = process.argv.find(arg => arg.startsWith('--source='));
const SOURCE = path.resolve(
    sourceArg ? sourceArg.slice('--source='.length) : DEFAULT_SOURCE
);

const SKIP_NAMES = new Set([
    'node_modules',
    '.git',
    'dist',
    '.npmrc',
    'package-lock.json'
]);

const PRODUCTION_OMIT = new Set([
    'client/src/modules/booking/fixtures/demoAuthFixture.js',
    'client/src/modules/booking/components/DemoRoleToolbar.jsx',
    'client/src/modules/booking/styles/demoRoleToolbar.module.css'
]);

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 4) + '\n');
}

function copyTree(source, destination, { omit = new Set(), relativeRoot = source } = {}) {
    fs.mkdirSync(destination, { recursive: true });
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
        if (SKIP_NAMES.has(entry.name) || entry.name.startsWith('.env')) {
            continue;
        }
        const from = path.join(source, entry.name);
        const relative = path.relative(relativeRoot, from).split(path.sep).join('/');
        if (omit.has(relative) || [...omit].some(item => relative.endsWith(item))) {
            continue;
        }
        const to = path.join(destination, entry.name);
        if (entry.isSymbolicLink()) {
            throw new Error(`Symbolic links are not allowed: ${from}`);
        }
        if (entry.isDirectory()) {
            copyTree(from, to, { omit, relativeRoot });
        } else if (entry.isFile()) {
            fs.copyFileSync(from, to);
        }
    }
}

function remapPath(original) {
    if (original.startsWith('server/src/modules/booking/')) {
        return `backend/${original.slice('server/src/modules/booking/'.length)}`;
    }
    if (original.startsWith('client/src/modules/booking/')) {
        return `frontend/booking/${original.slice('client/src/modules/booking/'.length)}`;
    }
    if (original.startsWith('client/src/modules/booking-admin/')) {
        return `frontend/booking-admin/${original.slice('client/src/modules/booking-admin/'.length)}`;
    }
    if (original.startsWith('client/src/modules/booking-staff/')) {
        return `frontend/booking-staff/${original.slice('client/src/modules/booking-staff/'.length)}`;
    }
    if (original.startsWith('scripts/')) {
        return `development/${original}`;
    }
    return original;
}

function remapList(list) {
    return (list || []).map(remapPath).filter(item => {
        if (PRODUCTION_OMIT.has(item.replace(/^frontend\/booking\//, 'client/src/modules/booking/'))) {
            return false;
        }
        return ![
            'frontend/booking/fixtures/demoAuthFixture.js',
            'frontend/booking/components/DemoRoleToolbar.jsx',
            'frontend/booking/styles/demoRoleToolbar.module.css'
        ].includes(item);
    });
}

function remapProductionList(list) {
    return remapList(list)
        .map(item =>
            item === 'development/scripts/seedPresetCatalog.js'
                ? 'backend/seedPresetCatalog.js'
                : item
        )
        .filter(item => !String(item).startsWith('development/'));
}

function collectOwnedFiles(feature) {
    return [
        ...(feature.backendFiles || []),
        ...(feature.customerFrontendFiles || []),
        ...(feature.adminFrontendFiles || []),
        ...(feature.staffPortalFiles || []),
        ...(feature.frontendFiles || [])
    ];
}

function exclusivePhysicalFiles(ownership) {
    const shared = new Set([
        ...(ownership.sharedCore?.backendFiles || []),
        ...(ownership.sharedCore?.frontendFiles || []),
        ...(ownership.sharedCore?.scripts || []),
        ...(ownership.sharedCore?.migrations || [])
    ]);
    const counts = new Map();
    for (const feature of ownership.features) {
        for (const file of collectOwnedFiles(feature)) {
            counts.set(file, (counts.get(file) || 0) + 1);
        }
    }
    const exclusive = {};
    for (const feature of ownership.features) {
        if (feature.installationMode !== 'physical-exclusion') {
            exclusive[feature.id] = [];
            continue;
        }
        exclusive[feature.id] = remapProductionList(
            collectOwnedFiles(feature).filter(file =>
                !shared.has(file) && counts.get(file) === 1
            )
        );
    }
    return exclusive;
}

function embedProductionPresetCatalogSeeder(destination) {
    const sourceFile = path.join(SOURCE, 'scripts', 'seedPresetCatalog.js');
    const original = fs.readFileSync(sourceFile, 'utf8');
    const start = original.indexOf('export async function seedPresetCatalog');
    const end = original.indexOf('if (isExecutedAsMain(import.meta.url))');
    assert(start >= 0 && end > start, 'seedPresetCatalog export was not found');
    const body = original.slice(start, end).trimEnd() + '\n';
    const production = [
        "import { getIndustryCatalog } from './config/industryCatalogs.js';",
        "import { addDaysToDateStr, localDateTimeToUtc } from './utils/timezone.js';",
        '',
        '/**',
        ' * Production copy of the standalone preset catalog seeder.',
        ' * Host installs keep this inside the booking backend so admin preset',
        ' * application does not depend on the original project scripts directory.',
        ' */',
        body
    ].join('\n');
    fs.writeFileSync(
        path.join(destination, 'backend', 'seedPresetCatalog.js'),
        production
    );

    const adminController = path.join(
        destination,
        'backend',
        'controllers',
        'adminController.js'
    );
    const adminSource = fs.readFileSync(adminController, 'utf8');
    const rewritten = adminSource.replace(
        "from '../../../../../scripts/seedPresetCatalog.js'",
        "from '../seedPresetCatalog.js'"
    );
    assert(
        rewritten !== adminSource,
        'adminController seedPresetCatalog import was not rewritten'
    );
    fs.writeFileSync(adminController, rewritten);
}

function remapOwnership(ownership) {
    const remapFeature = feature => {
        const next = { ...feature };
        for (const key of [
            'backendFiles',
            'customerFrontendFiles',
            'adminFrontendFiles',
            'staffPortalFiles',
            'frontendFiles'
        ]) {
            if (Array.isArray(feature[key])) {
                next[key] = remapProductionList(feature[key]);
            }
        }
        if (feature.sharedDependencies) {
            next.sharedDependencies = {
                backendFiles: remapProductionList(feature.sharedDependencies.backendFiles),
                frontendFiles: remapProductionList(feature.sharedDependencies.frontendFiles)
            };
        }
        return next;
    };

    return {
        ...ownership,
        sharedCore: {
            ...ownership.sharedCore,
            backendFiles: [
                ...remapProductionList(ownership.sharedCore.backendFiles),
                'backend/seedPresetCatalog.js'
            ],
            frontendFiles: remapProductionList(ownership.sharedCore.frontendFiles),
            scripts: ownership.sharedCore.scripts || [],
            migrations: ownership.sharedCore.migrations || []
        },
        features: ownership.features.map(remapFeature)
    };
}

function environmentFromNames(names, { required = false, secret = false } = {}) {
    const result = {};
    for (const name of names || []) {
        result[name] = {
            required,
            secret: secret || /SECRET|PASSWORD|PASS|KEY/.test(name),
            generate: name === 'BOOKING_GUEST_TOKEN_SECRET' ? 'random-hex' : false,
            bytes: name === 'BOOKING_GUEST_TOKEN_SECRET' ? 32 : undefined
        };
        if (!result[name].bytes) {
            delete result[name].bytes;
        }
    }
    return result;
}

function productionDefaults(preset, presetKey) {
    const models = preset?.bookingModels || {};
    const enabled = {
        'appointment-booking': true,
        'service-management': true,
        'guest-booking': models.guestBooking !== false,
        'customer-booking-history': true,
        'booking-rescheduling': true,
        'booking-cancellation': true,
        'booking-admin': true,
        'industry-presets': true,
        'calendar-export': true,
        'in-app-notifications': true,
        'multi-branch': presetKey !== 'custom',
        'staff-scheduling': Boolean(models.staffBased),
        'staff-portal': Boolean(models.staffBased),
        'resource-management': Boolean(models.resourceBased || models.overnight),
        'multi-service-booking': Boolean(models.multiService),
        'recurring-bookings': Boolean(models.recurring),
        'package-booking': Boolean(models.packageCredits),
        'group-bookings': Boolean(models.groupCapacity),
        'overnight-reservations': Boolean(models.overnight),
        'event-ticketing': Boolean(models.eventTicketing),
        'on-demand-booking': Boolean(models.onDemand),
        'approval-bookings': Boolean(models.approvalRequired),
        'walk-in-booking': Boolean(models.walkIn),
        'online-consultations': Boolean(models.onlineConsultation),
        'waiting-list': false,
        'booking-discounts': false,
        'payment-integration': false,
        'booking-reminders': false,
        'google-calendar': false,
        'booking-reports': true,
        'customer-favorites': false,
        'booking-reviews': false,
        'realtime-updates': false,
        'integration-events': false,
        'inventory-integration': false
    };

    if (presetKey === 'custom' || presetKey === 'multi-domain') {
        enabled['multi-branch'] = true;
        enabled['staff-scheduling'] = true;
        enabled['staff-portal'] = true;
        enabled['resource-management'] = true;
        enabled['multi-service-booking'] = true;
        enabled['guest-booking'] = true;
    }

    return enabled;
}

async function loadPresets() {
    const presetsUrl = pathToFileURL(
        path.join(SOURCE, 'server/src/modules/booking/config/presets.js')
    ).href;
    const featuresUrl = pathToFileURL(
        path.join(SOURCE, 'server/src/modules/booking/config/features.js')
    ).href;
    const presets = await import(presetsUrl);
    const features = await import(featuresUrl);
    return {
        builtin: presets.BUILTIN_PRESETS,
        standaloneDefaults: features.PRESET_DEFAULT_FEATURES
    };
}

function buildModuleManifest({
    standalone,
    ownership,
    exclusive,
    presets
}) {
    const features = {};
    for (const feature of standalone.features) {
        const files = exclusive[feature.id] || [];
        const optionalNpm = feature.npmDependencies?.optional || [];
        features[feature.id] = {
            label: feature.name,
            description: feature.name,
            required: Boolean(feature.required),
            default: false,
            defaultEnabled: false,
            configurable: !feature.required,
            dependencies: feature.prerequisites || [],
            conflicts: feature.conflicts || [],
            files,
            migrations: feature.installationMode === 'physical-exclusion'
                ? (feature.migrations || []).filter(migration =>
                    !(ownership.sharedCore?.migrations || []).includes(migration)
                )
                : [],
            npmDependencies: Object.fromEntries(
                optionalNpm.map(name => [name, standalone.dependencies.optionalIntegrations?.[name] || '*'])
            ),
            npmDependenciesTarget: 'backend',
            installationMode: feature.installationMode,
            admin: feature.id === 'booking-admin',
            staff: feature.id === 'staff-portal',
            environment: {
                ...environmentFromNames(feature.environmentVariables?.optional || [])
            },
            integration: {
                routes: feature.routes || [],
                permissions: feature.permissions || []
            }
        };
    }

    features['appointment-booking'].default = true;
    features['appointment-booking'].defaultEnabled = true;
    features['service-management'].default = true;
    features['service-management'].defaultEnabled = true;

    const presetCatalog = {};
    for (const preset of presets.builtin) {
        presetCatalog[preset.presetKey] = {
            name: preset.name,
            description: preset.description,
            terminology: preset.terminology,
            bookingModels: preset.bookingModels,
            bookingSteps: preset.bookingSteps,
            reservationUnit: preset.reservationUnit,
            theme: preset.theme,
            defaultFeatures: productionDefaults(preset, preset.presetKey)
        };
    }
    for (const key of ['custom', 'multi-domain']) {
        presetCatalog[key] = {
            name: key === 'custom' ? 'Custom' : 'Multi-domain',
            description: key === 'custom'
                ? 'Host-defined booking configuration.'
                : 'Shared booking models across multiple industries.',
            terminology: null,
            bookingModels: null,
            defaultFeatures: productionDefaults(null, key)
        };
    }

    return {
        schemaVersion: 1,
        name: 'universal-booking',
        title: 'Universal Booking',
        version: standalone.version || '1.0.0',
        description: standalone.description,
        distribution: 'hybrid',
        kind: 'reusable-module',
        features,
        presets: {
            required: true,
            default: null,
            configurations: ['custom', 'multi-domain'],
            catalog: presetCatalog
        },
        applicationTargets: [
            {
                id: 'customer',
                name: 'Customer booking frontend',
                required: false,
                default: true
            },
            {
                id: 'admin',
                name: 'Admin console',
                feature: 'booking-admin',
                required: false,
                default: true
            },
            {
                id: 'staff',
                name: 'Staff portal',
                feature: 'staff-portal',
                required: false,
                default: false
            },
            {
                id: 'server',
                name: 'Express backend',
                required: false,
                default: true
            }
        ],
        compatibility: {
            node: '^22.0.0 || ^24.0.0 || ^26.0.0',
            react: '^19.0.1',
            reactDom: '^19.0.1',
            express: '^4.21.2',
            frameworks: ['vite', 'nextjs'],
            languages: ['javascript'],
            databases: ['mysql']
        },
        backend: {
            distribution: 'source',
            source: 'backend',
            destination: 'modules/universal-booking',
            type: 'module',
            dependencies: {
                cors: '^2.8.5',
                dotenv: '^17.2.3',
                express: '^4.21.2',
                mysql2: '^3.14.0'
            },
            optionalDependencies: {
                nodemailer: '^6.10.0',
                stripe: '^17.7.0'
            }
        },
        frontend: {
            distribution: 'source',
            source: 'frontend',
            destination: 'src/modules/universal-booking',
            dependencies: {
                'lucide-react': '^0.546.0'
            }
        },
        styling: {
            strategy: 'css-modules',
            defaultMode: 'original',
            supportedModes: ['original', 'client-theme', 'custom'],
            globalStyles: false
        },
        migrations: {
            source: 'migrations',
            automatic: false,
            tablePrefix: {
                placeholder: '{{PREFIX}}',
                envVar: 'BOOKING_TABLE_PREFIX',
                default: 'booking_',
                pattern: '^[A-Za-z][A-Za-z0-9_]{0,24}$'
            }
        },
        environment: {
            backend: {
                MYSQL_HOST: { required: true, secret: false, generate: false, detect: ['MYSQL_HOST', 'DB_HOST'] },
                MYSQL_PORT: { required: false, secret: false, generate: false, default: '3306', detect: ['MYSQL_PORT', 'DB_PORT'] },
                MYSQL_USER: { required: true, secret: false, generate: false, detect: ['MYSQL_USER', 'DB_USER'] },
                MYSQL_PASSWORD: { required: false, secret: true, generate: false, detect: ['MYSQL_PASSWORD', 'DB_PASSWORD'] },
                MYSQL_DATABASE: { required: true, secret: false, generate: false, detect: ['MYSQL_DATABASE', 'DB_NAME'] },
                BOOKING_TABLE_PREFIX: { required: false, secret: false, generate: false, default: 'booking_' },
                BOOKING_DEFAULT_TIMEZONE: { required: false, secret: false, generate: false, default: 'UTC' },
                BOOKING_DEFAULT_CURRENCY: { required: false, secret: false, generate: false, default: 'USD' },
                BOOKING_GUEST_TOKEN_SECRET: { required: true, secret: true, generate: 'random-hex', bytes: 32 },
                BOOKING_API_PREFIX: { required: false, secret: false, generate: false, default: '/api/v1/booking' },
                BOOKING_ALLOWED_ORIGINS: { required: false, secret: false, generate: false },
                NEXT_PUBLIC_BOOKING_API_URL: { required: false, secret: false, generate: false },
                VITE_BOOKING_API_URL: { required: false, secret: false, generate: false }
            }
        },
        assets: {
            source: 'assets/booking',
            destination: 'public/assets/booking'
        },
        configuration: {
            file: 'booking.config.json'
        },
        integration: {
            templates: 'templates',
            adapters: ['vite-react', 'nextjs-app', 'express-mysql']
        },
        hybridInstallation: standalone.hybridInstallation,
        sourceManifest: 'module.manifest.json',
        featureOwnership: 'feature-ownership.json'
    };
}

function patchProductionBarrel(file) {
    const source = fs.readFileSync(file, 'utf8');
    const next = source
        .replace(/export \{\r?\n  DEMO_USERS,[\s\S]*?\} from '\.\/fixtures\/demoAuthFixture\.js';\r?\n/, '')
        .replace(/export \{ DemoRoleToolbar \} from '\.\/components\/DemoRoleToolbar\.jsx';\r?\n/, '');
    fs.writeFileSync(file, next);
}

function writeTemplates(directory) {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(
        path.join(directory, 'README.md'),
        `# Universal Booking integration

Universal Booking is a reusable hybrid module. It is not a complete business solution.

## Destinations

- Customer, admin and staff UI: \`src/modules/universal-booking/\`
- Express backend: \`modules/universal-booking/\`
- Tracking, migrations and templates: \`aibit-integration/universal-booking/\`

Admin components import customer modules through relative \`../../booking/\` paths, so the three UI surfaces stay nested together.

## Host authentication

The backend expects a host authentication adapter. Advanced Auth is optional.
Without Advanced Auth, populate \`req.user\` or pass \`authAdapter\` to \`createBookingModule\`.

## Frontend-only installations

Customer, admin or staff UI can be installed against a compatible Universal Booking API.
Set \`VITE_BOOKING_API_URL\` or \`NEXT_PUBLIC_BOOKING_API_URL\` to the external backend.

## Presets

Pass \`--preset <key>\` during setup. The selected preset is stored in the installation record and reused by update and repair.

Production installations do not include the standalone demo role toolbar or demo identities.
`
    );
    fs.writeFileSync(
        path.join(directory, 'backend-integration.txt'),
        `import { createBookingModule } from './modules/universal-booking/index.js';

const booking = createBookingModule({
  pool,
  tablePrefix: process.env.BOOKING_TABLE_PREFIX || 'booking_',
  presetKey: process.env.BOOKING_PRESET_KEY,
  features: resolvedFeatureFlags,
  authAdapter: hostAuthAdapter
});

app.use('/api/v1/booking', booking.router);
`
    );
    fs.writeFileSync(
        path.join(directory, 'frontend-integration.txt'),
        `import {
  BookingProvider,
  BookingWizard,
  CustomerBookingsPortal,
  createViteRouterAdapter,
  createNextRouterAdapter,
  createBookingAuthAdapter
} from './modules/universal-booking';
`
    );
}

async function main() {
    assert(fs.existsSync(SOURCE), `Standalone source not found: ${SOURCE}`);
    assert(
        fs.existsSync(path.join(SOURCE, 'module.manifest.json')),
        'Standalone module.manifest.json is missing'
    );

    const standalone = readJson(path.join(SOURCE, 'module.manifest.json'));
    const ownership = readJson(path.join(SOURCE, 'feature-ownership.json'));
    const presets = await loadPresets();
    const exclusive = exclusivePhysicalFiles(ownership);
    const remappedOwnership = remapOwnership(ownership);
    const moduleManifest = buildModuleManifest({
        standalone,
        ownership,
        exclusive,
        presets
    });

    const plan = {
        source: SOURCE,
        destination: DESTINATION,
        features: standalone.features.length,
        physicalExclusion: Object.values(exclusive).filter(list => list.length).length,
        presets: Object.keys(moduleManifest.presets.catalog)
    };

    console.log(JSON.stringify(plan, null, 2));

    if (!APPLY) {
        console.log('\nDry run completed. Re-run with --apply to import.');
        return;
    }

    if (fs.existsSync(DESTINATION)) {
        fs.rmSync(DESTINATION, { recursive: true, force: true });
    }
    fs.mkdirSync(DESTINATION, { recursive: true });

    copyTree(
        path.join(SOURCE, 'server/src/modules/booking'),
        path.join(DESTINATION, 'backend')
    );
    embedProductionPresetCatalogSeeder(DESTINATION);
    copyTree(
        path.join(SOURCE, 'client/src/modules/booking'),
        path.join(DESTINATION, 'frontend/booking'),
        {
            omit: PRODUCTION_OMIT,
            relativeRoot: SOURCE
        }
    );
    copyTree(
        path.join(SOURCE, 'client/src/modules/booking-admin'),
        path.join(DESTINATION, 'frontend/booking-admin')
    );
    copyTree(
        path.join(SOURCE, 'client/src/modules/booking-staff'),
        path.join(DESTINATION, 'frontend/booking-staff')
    );
    copyTree(
        path.join(SOURCE, 'migrations'),
        path.join(DESTINATION, 'migrations')
    );
    copyTree(
        path.join(SOURCE, 'client/public/assets/booking'),
        path.join(DESTINATION, 'assets/booking')
    );
    copyTree(
        path.join(SOURCE, 'docs'),
        path.join(DESTINATION, 'docs')
    );

    const development = path.join(
        ROOT,
        'tests',
        'universal-booking-module',
        'development'
    );
    if (fs.existsSync(development)) {
        fs.rmSync(development, { recursive: true, force: true });
    }
    copyTree(path.join(SOURCE, 'tests'), path.join(development, 'tests'));
    copyTree(path.join(SOURCE, 'scripts'), path.join(development, 'scripts'));
    copyTree(path.join(SOURCE, 'server/src/fixtures'), path.join(development, 'server/src/fixtures'));
    fs.mkdirSync(path.join(development, 'server/src'), { recursive: true });
    fs.copyFileSync(
        path.join(SOURCE, 'server/src/app.js'),
        path.join(development, 'server/src/app.js')
    );
    copyTree(
        path.join(SOURCE, 'client/src/modules/booking'),
        path.join(development, 'client/src/modules/booking')
    );
    copyTree(
        path.join(SOURCE, 'client/src/components'),
        path.join(development, 'client/src/components')
    );

    fs.copyFileSync(
        path.join(SOURCE, 'module.manifest.json'),
        path.join(DESTINATION, 'module.manifest.json')
    );
    writeJson(path.join(DESTINATION, 'feature-ownership.json'), remappedOwnership);
    writeJson(
        path.join(DESTINATION, 'feature-ownership.standalone.json'),
        ownership
    );
    writeJson(path.join(DESTINATION, 'module.json'), moduleManifest);
    writeJson(path.join(DESTINATION, 'presets.json'), moduleManifest.presets);

    writeJson(path.join(DESTINATION, 'backend/package.json'), {
        name: 'universal-booking-backend-source',
        description: 'Source module copied into host projects (modules/universal-booking). Not published as an npm package.',
        private: true,
        type: 'module'
    });

    fs.writeFileSync(
        path.join(DESTINATION, 'frontend/index.js'),
        `export * from './booking/index.js';\nexport { AdminPanel, AdminCalendar, AdminBookings, createAdminApiClient } from './booking-admin/index.js';\nexport { StaffPortal, createStaffApiClient } from './booking-staff/index.js';\n`
    );
    patchProductionBarrel(path.join(DESTINATION, 'frontend/booking/index.js'));
    writeTemplates(path.join(DESTINATION, 'templates'));

    fs.writeFileSync(
        path.join(DESTINATION, 'docs/AIBIT_CENTRAL_ADAPTATION.md'),
        `# Central AiBit adaptation

The canonical distribution source is \`registry/universal-booking/\`.

The original standalone project remains unchanged.

Imported production source omits development demo fixtures, the demo role toolbar, environment files, and credentials.

Admin and staff UIs remain nested under \`src/modules/universal-booking/\` so relative imports to \`../../booking/\` continue to resolve.

Frontend-only installations require \`--backend-url\` pointing at a compatible Universal Booking API. The host must still provide authentication through the booking auth adapter.

Shared-core migrations \`019\` and \`020\` stay installed even when payment or package features are disabled, because core booking repositories depend on those columns and tables.
`
    );

    console.log('\nUniversal Booking imported into registry/universal-booking.');
}

main().catch(error => {
    console.error('\nUniversal Booking import failed:', error.message);
    process.exitCode = 1;
});
