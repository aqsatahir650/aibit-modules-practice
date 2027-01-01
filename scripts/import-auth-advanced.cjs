#!/usr/bin/env node
/**
 * Imports the portable sources of the external `universal-auth` project into
 * registry/auth-advanced and (re)generates module.json, templates, and the
 * registry entries that reference it.
 *
 * Usage:
 *   node scripts/import-auth-advanced.cjs                 # dry-run (default)
 *   node scripts/import-auth-advanced.cjs --apply         # write changes
 *   node scripts/import-auth-advanced.cjs --source <dir>  # override source root
 *
 * The source root can also be set with AUTH_ADVANCED_SOURCE.
 *
 * LOCAL PATCHES WARNING (module version 1.1.1+):
 * registry/auth-advanced/backend is the source of truth and carries hand-applied
 * fixes that do NOT exist in the external universal-auth source, for example:
 *   - backend/utils/db.js (portable withTransaction/withConnection; the external
 *     source imports ../../../src/database/pool.js which does not exist when
 *     installed as modules/auth-advanced)
 *   - purpose-aware OTP gating in VerificationController + requireAnyFeature
 *   - GET /tenants/:tenantId/members (TenantRepository/Service/Controller/middleware)
 *   - corrected recovery-codes requiredRoutes.api in config/features.js
 * A blind `--apply` would overwrite or prune them, so `--apply` is refused unless
 * `--force` is also given. Review the dry-run diff first and re-apply the patches.
 *
 * module.json `integration.apiRoutes` is generated from features.js
 * requiredRoutes.api, with API_ROUTE_OVERRIDES below winning over the source, so a
 * re-import keeps the API route metadata fixes.
 *
 * Only portable sources are copied. Everything is copied byte-for-byte
 * (migrations keep their `{{PREFIX}}` tokens and exact checksums).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY_DIR = path.join(ROOT, 'registry');
const MODULE_NAME = 'auth-advanced';
const MODULE_VERSION = '1.1.1';

/**
 * API route metadata that is authoritative in this registry (matches the routes
 * actually mounted in backend/routes/customerRoutes.js). Wins over the source
 * features.js `requiredRoutes.api`.
 */
const API_ROUTE_OVERRIDES = {
    'recovery-codes': ['/mfa/recovery-codes/regenerate', '/mfa/challenge'],
    'email-otp': ['/otp/send', '/otp/verify', '/otp/resend'],
    'multi-tenancy': ['/tenants', '/tenants/:tenantId/switch', '/tenants/:tenantId/members']
};
const MODULE_TITLE = 'Advanced Authentication';
const MODULE_DIR = path.join(REGISTRY_DIR, MODULE_NAME);

const DEFAULT_SOURCE = 'E:\\Documents\\auth-module\\universal-auth';

/* ------------------------------------------------------------------ */
/* CLI                                                                 */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
    const options = {
        apply: false,
        source: process.env.AUTH_ADVANCED_SOURCE || DEFAULT_SOURCE
    };

    for (let index = 0; index < argv.length; index++) {
        const arg = argv[index];

        if (arg === '--apply') {
            options.apply = true;
        } else if (arg === '--dry-run') {
            options.apply = false;
        } else if (arg === '--force') {
            options.force = true;
        } else if (arg === '--source') {
            options.source = argv[++index];
        } else if (arg.startsWith('--source=')) {
            options.source = arg.slice('--source='.length);
        } else if (arg === '--help' || arg === '-h') {
            options.help = true;
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }

    if (!options.source) {
        throw new Error('--source requires a directory');
    }

    options.source = path.resolve(options.source);

    return options;
}

/* ------------------------------------------------------------------ */
/* File helpers                                                        */
/* ------------------------------------------------------------------ */

const EXCLUDED_DIRECTORIES = new Set([
    'node_modules',
    '.next',
    '.git',
    'dist',
    'build',
    'coverage',
    '.turbo',
    'uploads'
]);

const EXCLUDED_FILE_PATTERNS = [
    /^\.env(\..*)?$/i,
    /^\.npmrc$/i,
    /\.(db|sqlite|sqlite3)$/i,
    /\.(pem|key|crt|p12|pfx)$/i,
    /^credentials(\..*)?$/i,
    /\.log$/i,
    /^\.DS_Store$/i,
    /^package-lock\.json$/i,
    /^npm-debug\.log/i
];

function isExcludedFile(name) {
    return EXCLUDED_FILE_PATTERNS.some(pattern => pattern.test(name));
}

function toPosix(value) {
    return value.split(path.sep).join('/');
}

function listFiles(directory, filter = () => true) {
    if (!fs.existsSync(directory)) {
        throw new Error(`Missing source directory: ${directory}`);
    }

    const results = [];

    function walk(current) {
        const entries = fs.readdirSync(current, { withFileTypes: true })
            .sort((a, b) => a.name.localeCompare(b.name));

        for (const entry of entries) {
            const full = path.join(current, entry.name);

            if (entry.isSymbolicLink()) {
                throw new Error(`Symbolic links are not allowed: ${full}`);
            }

            if (entry.isDirectory()) {
                if (EXCLUDED_DIRECTORIES.has(entry.name)) {
                    continue;
                }

                walk(full);
                continue;
            }

            if (!entry.isFile() || isExcludedFile(entry.name)) {
                continue;
            }

            const relative = toPosix(path.relative(directory, full));

            if (filter(relative)) {
                results.push(relative);
            }
        }
    }

    walk(directory);

    return results;
}

function sha256(buffer) {
    return crypto.createHash('sha256').update(buffer).digest('hex');
}

function readJsonFile(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

/* ------------------------------------------------------------------ */
/* Write plan                                                          */
/* ------------------------------------------------------------------ */

class WritePlan {
    constructor() {
        this.operations = [];
        this.managedDirectories = [];
    }

    /** Register a directory whose stale files are pruned on --apply. */
    manage(directory, expectedRelativePaths) {
        this.managedDirectories.push({
            directory,
            expected: new Set(expectedRelativePaths)
        });
    }

    copy(from, to, group) {
        const data = fs.readFileSync(from);
        this.write(to, data, group);
    }

    write(to, data, group) {
        const buffer = Buffer.isBuffer(data)
            ? data
            : Buffer.from(data, 'utf8');

        let status = 'create';

        if (fs.existsSync(to)) {
            status = fs.readFileSync(to).equals(buffer)
                ? 'unchanged'
                : 'update';
        }

        this.operations.push({ to, buffer, group, status });
    }

    stale() {
        const stale = [];

        for (const { directory, expected } of this.managedDirectories) {
            if (!fs.existsSync(directory)) {
                continue;
            }

            for (const relative of listFiles(directory)) {
                if (!expected.has(relative)) {
                    stale.push(path.join(directory, relative));
                }
            }
        }

        return stale;
    }

    summary() {
        const groups = {};

        for (const operation of this.operations) {
            const group = groups[operation.group] ||= {
                total: 0,
                create: 0,
                update: 0,
                unchanged: 0
            };

            group.total++;
            group[operation.status]++;
        }

        return groups;
    }

    apply() {
        for (const operation of this.operations) {
            if (operation.status === 'unchanged') {
                continue;
            }

            fs.mkdirSync(path.dirname(operation.to), { recursive: true });
            fs.writeFileSync(operation.to, operation.buffer);
        }

        for (const file of this.stale()) {
            fs.rmSync(file);
        }

        // Remove directories left empty by pruning.
        for (const { directory } of this.managedDirectories) {
            pruneEmptyDirectories(directory);
        }
    }
}

function pruneEmptyDirectories(directory) {
    if (!fs.existsSync(directory)) {
        return;
    }

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            pruneEmptyDirectories(path.join(directory, entry.name));
        }
    }

    if (
        directory !== MODULE_DIR &&
        fs.readdirSync(directory).length === 0
    ) {
        fs.rmdirSync(directory);
    }
}

/* ------------------------------------------------------------------ */
/* Feature manifest generation                                         */
/* ------------------------------------------------------------------ */

const CORE_SECRETS = new Set([
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'OTP_HMAC_SECRET',
    'ENCRYPTION_KEY'
]);

/**
 * Physical, safely excludable component files. Everything else
 * (Inputs.jsx, PasswordForms.jsx, MfaForms.jsx, VerificationForms.jsx,
 * hooks/index.js, backend services, ...) is shared and always installed.
 */
const FEATURE_FILES = {
    signup: [
        'frontend/components/forms/RegisterForm.jsx'
    ],
    'invitation-registration': [
        'frontend/components/forms/RegisterForm.jsx',
        'admin/components/invitations/AdminInvitationManagement.jsx'
    ],
    'google-login': [
        'frontend/components/social/SocialLoginButtons.jsx'
    ],
    'github-login': [
        'frontend/components/social/SocialLoginButtons.jsx'
    ],
    passkeys: [
        'frontend/components/passkeys/PasskeyManagement.jsx'
    ],
    'profile-management': [
        'frontend/components/account/ProfileForm.jsx'
    ],
    'session-management': [
        'frontend/components/account/SessionList.jsx'
    ],
    'change-email': [
        'frontend/components/account/AccountSettings.jsx'
    ],
    'account-deactivation': [
        'frontend/components/account/AccountSettings.jsx'
    ],
    'account-deletion': [
        'frontend/components/account/AccountSettings.jsx'
    ],
    'logout-all-devices': [
        'frontend/components/account/AccountSettings.jsx'
    ],
    'admin-user-management': [
        'admin/components/users/AdminUserManagement.jsx'
    ],
    'account-approval': [
        'admin/components/users/AdminUserManagement.jsx'
    ],
    'account-suspension': [
        'admin/components/users/AdminUserManagement.jsx'
    ],
    'role-management': [
        'admin/components/roles/AdminRoleManagement.jsx'
    ],
    'permission-management': [
        'admin/components/permissions/AdminPermissionManagement.jsx'
    ],
    'security-audit-logs': [
        'admin/components/audit/AdminAuditLogViewer.jsx'
    ],
    'admin-auth-settings': [
        'admin/components/settings/AdminAuthSettingsPanel.jsx'
    ]
};

function camelCase(id) {
    return id.replace(/-([a-z0-9])/g, (_, char) => char.toUpperCase());
}

function isSecretName(name) {
    return /(SECRET|KEY|PASSWORD|PASS|TOKEN)$/.test(name);
}

function resolveVersion(name, versionMaps) {
    for (const map of versionMaps) {
        if (map[name]) {
            return map[name];
        }
    }

    throw new Error(
        `No version range found for npm dependency "${name}" ` +
        'in the source server/client package.json files'
    );
}

function buildEnvironment(names) {
    const environment = {};

    for (const name of names) {
        const core = CORE_SECRETS.has(name);

        environment[name] = core
            ? {
                required: true,
                secret: true,
                generate: 'random-hex',
                bytes: 32
            }
            : {
                required: false,
                secret: isSecretName(name),
                generate: false
            };
    }

    return environment;
}

function buildFeatures(definitions, versions) {
    const features = {};
    const serverUnion = {};
    const clientUnion = {};
    const adminUnion = {};

    for (const definition of Object.values(definitions)) {
        const id = definition.id;
        const requiredDeps = definition.requiredNpmDependencies || {};
        const clientNames = requiredDeps.client || [];
        const serverNames = requiredDeps.server || [];

        const clientDeps = {};
        const serverDeps = {};

        for (const name of clientNames) {
            clientDeps[name] = resolveVersion(name, [versions.client]);
            clientUnion[name] = clientDeps[name];
        }

        for (const name of serverNames) {
            serverDeps[name] = resolveVersion(name, [versions.server]);
            serverUnion[name] = serverDeps[name];
        }

        const uiRoutes = definition.requiredRoutes?.ui || [];

        // Admin-only: every UI route lives under /admin.
        const adminOnly =
            uiRoutes.length > 0 &&
            uiRoutes.every(route => route.startsWith('/admin'));

        const files = FEATURE_FILES[id] || [];

        for (const file of files) {
            if (file.startsWith('admin/')) {
                for (const name of clientNames) {
                    adminUnion[name] = clientDeps[name];
                }
            }
        }

        const hasClient = clientNames.length > 0;
        const hasServer = serverNames.length > 0;

        const feature = {
            label: definition.name,
            description: definition.description,
            required: Boolean(definition.required),
            default: Boolean(definition.defaultEnabled),
            configurable: !definition.required
        };

        if (adminOnly) {
            feature.admin = true;
        }

        feature.dependencies = [...(definition.prerequisites || [])];
        feature.conflicts = [...(definition.incompatibleWith || [])];
        feature.files = files;
        feature.migrations = (definition.requiredMigrations || [])
            .map(file => `migrations/${file}`);

        if (hasClient) {
            feature.npmDependencies = clientDeps;
        } else if (hasServer) {
            feature.npmDependencies = serverDeps;
            feature.npmDependenciesTarget = 'backend';
        } else {
            feature.npmDependencies = {};
        }

        if (hasClient && hasServer) {
            feature.notes =
                'Server-side dependencies (' +
                Object.keys(serverDeps).join(', ') +
                ') are always installed through backend.dependencies.';
        }

        feature.environment = buildEnvironment(
            definition.requiredEnvVars || []
        );

        const apiRoutes = API_ROUTE_OVERRIDES[id] ||
            definition.requiredRoutes?.api ||
            [];

        feature.integration = {
            routes: [...uiRoutes],
            ...(apiRoutes.length ? { apiRoutes: [...apiRoutes] } : {}),
            configKey: camelCase(id),
            backendFeatureKey: id,
            exports: [...(definition.publicExports || [])]
        };

        features[id] = feature;
    }

    return { features, serverUnion, clientUnion, adminUnion };
}

function buildModuleManifest({ features, serverUnion, clientUnion, adminUnion }, versions) {
    // Frontend runtime imports that are not tied to a single feature.
    const frontendDependencies = {
        ...clientUnion
    };

    for (const name of ['react-hook-form', 'zod', '@hookform/resolvers', '@simplewebauthn/browser']) {
        frontendDependencies[name] = resolveVersion(name, [versions.client]);
    }

    const backendDependencies = {
        ...serverUnion,
        mysql2: resolveVersion('mysql2', [versions.server]),
        'cookie-parser': resolveVersion('cookie-parser', [versions.server])
    };

    const sorted = value => Object.fromEntries(
        Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    );

    const sharedMigrationFeatures = file => Object.entries(features)
        .filter(([, feature]) => feature.migrations.includes(`migrations/${file}`))
        .map(([id]) => id);

    return {
        schemaVersion: 1,
        name: MODULE_NAME,
        title: MODULE_TITLE,
        version: MODULE_VERSION,
        description:
            'Advanced multi-feature authentication: MFA, passkeys, OAuth, RBAC, ' +
            'multi-tenancy, audit logs, and an optional admin panel',
        distribution: 'hybrid',
        incompatibleModules: ['auth'],
        features,
        featureConstraints: {
            requireAnyOf: [
                ['email-login', 'username-login', 'phone-login']
            ]
        },
        environment: {
            backend: {
                JWT_ACCESS_SECRET: {
                    required: true,
                    secret: true,
                    generate: 'random-hex',
                    bytes: 32
                },
                JWT_REFRESH_SECRET: {
                    required: true,
                    secret: true,
                    generate: 'random-hex',
                    bytes: 32
                },
                OTP_HMAC_SECRET: {
                    required: true,
                    secret: true,
                    generate: 'random-hex',
                    bytes: 32
                },
                ENCRYPTION_KEY: {
                    required: true,
                    secret: true,
                    generate: 'random-hex',
                    bytes: 32
                },
                DB_HOST: {
                    required: true,
                    secret: false,
                    detect: ['DB_HOST', 'MYSQL_HOST']
                },
                DB_USER: {
                    required: true,
                    secret: false,
                    detect: ['DB_USER', 'MYSQL_USER']
                },
                DB_PASSWORD: {
                    required: true,
                    secret: true,
                    detect: ['DB_PASSWORD', 'MYSQL_PASSWORD'],
                    generate: false
                },
                DB_NAME: {
                    required: true,
                    secret: false,
                    detect: ['DB_NAME', 'MYSQL_DATABASE', 'MYSQL_DB']
                },
                APP_URL: {
                    required: false,
                    secret: false,
                    generate: false
                },
                GOOGLE_CLIENT_ID: {
                    required: false,
                    secret: false,
                    generate: false
                },
                GOOGLE_CLIENT_SECRET: {
                    required: false,
                    secret: true,
                    generate: false
                },
                GITHUB_CLIENT_ID: {
                    required: false,
                    secret: false,
                    generate: false
                },
                GITHUB_CLIENT_SECRET: {
                    required: false,
                    secret: true,
                    generate: false
                },
                SMTP_HOST: {
                    required: false,
                    secret: false,
                    generate: false
                },
                SMTP_PORT: {
                    required: false,
                    secret: false,
                    generate: false
                },
                SMTP_USER: {
                    required: false,
                    secret: false,
                    generate: false
                },
                SMTP_PASS: {
                    required: false,
                    secret: true,
                    generate: false
                },
                SMTP_FROM_ADDRESS: {
                    required: false,
                    secret: false,
                    generate: false
                }
            }
        },
        compatibility: {
            node: '^22.0.0 || ^24.0.0 || ^26.0.0',
            react: '^18.2.0 || ^19.0.0',
            reactDom: '^18.2.0 || ^19.0.0',
            express: '^4.0.0 || ^5.0.0',
            frameworks: ['nextjs'],
            languages: ['javascript', 'typescript'],
            databases: ['mysql']
        },
        backend: {
            distribution: 'source',
            source: 'backend',
            destination: `modules/${MODULE_NAME}`,
            type: 'module',
            dependencies: sorted(backendDependencies)
        },
        frontend: {
            distribution: 'source',
            source: 'frontend',
            destination: `src/modules/${MODULE_NAME}`,
            dependencies: sorted(frontendDependencies)
        },
        admin: {
            distribution: 'source',
            source: 'admin',
            destination: 'src/modules/auth-admin',
            optional: true,
            dependencies: sorted(adminUnion)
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
                envVar: 'AUTH_TABLE_PREFIX',
                default: 'auth_'
            }
        },
        migrationGroups: {
            'core-and-sessions': {
                description:
                    '001 and 002 are always installed: core users/profiles and sessions/tokens.',
                migrations: [
                    'migrations/001_core_auth.sql',
                    'migrations/002_sessions_and_tokens.sql'
                ],
                shared: false,
                features: ['login']
            },
            'mfa-and-passkeys': {
                description:
                    'Migration 005 is shared by two-factor-authentication, recovery-codes, ' +
                    'and passkeys. It is installed when ANY of them is enabled and creates ' +
                    'mfa_methods, recovery_codes, and passkey_credentials together.',
                migrations: ['migrations/005_mfa_and_passkeys.sql'],
                shared: true,
                features: sharedMigrationFeatures('005_mfa_and_passkeys.sql')
            },
            'invitations-consents-audit': {
                description:
                    'Migration 007 is shared by invitation-registration, terms/privacy/marketing ' +
                    'consent, and security-audit-logs. It is installed when ANY of them is ' +
                    'enabled and creates invitations, user_consents, and security_audit_logs together.',
                migrations: ['migrations/007_invitations_consents_audit.sql'],
                shared: true,
                features: sharedMigrationFeatures('007_invitations_consents_audit.sql')
            }
        },
        configuration: {
            file: 'frontend/config/authConfig.js'
        },
        integration: {
            templates: 'templates',
            adapters: ['nextjs-app', 'express-mysql']
        }
    };
}

/* ------------------------------------------------------------------ */
/* Templates                                                           */
/* ------------------------------------------------------------------ */

const TEMPLATES = {
    'README.md': [
        '# Advanced Authentication (auth-advanced)',
        '',
        'Portable, configuration-driven authentication imported from `universal-auth` v1.1.0.',
        '',
        '- Backend: `modules/auth-advanced` (Express + MySQL, ESM)',
        '- Frontend: `src/modules/auth-advanced` (React / Next.js App Router)',
        '- Admin (optional): `src/modules/auth-admin`',
        '- Migrations: `migrations/*.sql` (use the `{{PREFIX}}` table prefix token)',
        '',
        '## Important',
        '',
        '- `auth-advanced` is incompatible with the simple `auth` module. Install only one of them.',
        '- Next.js is supported. Vite is not.',
        '- The full backend is always installed. Features are switched at runtime through',
        '  `createAuthModule({ config: { features } })`; only UI components that are',
        '  safely excludable are removed from the frontend/admin trees.',
        '- At least one of `email-login`, `username-login`, or `phone-login` must stay enabled.',
        '- Migrations are never applied automatically. Review and run them yourself,',
        '  replacing `{{PREFIX}}` with your table prefix (default `auth_`).',
        '',
        '## Required secrets',
        '',
        '`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `OTP_HMAC_SECRET`, and `ENCRYPTION_KEY`',
        '(64 hex characters) are generated for you. Google, GitHub, and SMTP credentials are',
        'optional; the related features stay enabled but degrade gracefully until configured.',
        '',
        '## Next steps',
        '',
        '1. `templates/backend-integration.txt`',
        '2. `templates/frontend-integration.txt`',
        '3. `templates/admin-integration.txt` (only when the admin panel is installed)',
        '',
        'Reference documentation lives in `docs/` (`FEATURE_INVENTORY.md`, `AIBIT_ADAPTATION.md`).',
        ''
    ].join('\n'),

    'backend-integration.txt': [
        '// Mount the advanced auth module in your Express server.',
        '// Required peer packages: express, cookie-parser (installed with the module).',
        '// Recommended: helmet, cors.',
        '',
        "import express from 'express';",
        "import cookieParser from 'cookie-parser';",
        "import mysql from 'mysql2/promise';",
        "import { createAuthModule } from './modules/auth-advanced/index.js';",
        '',
        'const pool = mysql.createPool({',
        '    host: process.env.DB_HOST,',
        '    port: Number(process.env.DB_PORT || 3306),',
        '    user: process.env.DB_USER,',
        "    password: process.env.DB_PASSWORD || '',",
        '    database: process.env.DB_NAME,',
        '    connectionLimit: 10',
        '});',
        '',
        'const auth = createAuthModule({',
        '    pool,',
        '    config: {',
        '        appUrl: process.env.APP_URL,',
        "        apiPrefix: '/api/v1/auth',",
        "        tablePrefix: process.env.AUTH_TABLE_PREFIX || 'auth_',",
        '        corsOrigins: [process.env.APP_URL].filter(Boolean),',
        '        // Toggle features at runtime (all 42 ids are listed in module.json):',
        '        // features: { signup: true, passkeys: false, captcha: false }',
        '    }',
        '});',
        '',
        'const app = express();',
        'app.set("trust proxy", auth.config.trustProxy);',
        "app.use(express.json({ limit: '1mb' }));",
        'app.use(cookieParser());',
        '',
        '// Unified router (customer + admin):',
        'app.use(auth.config.apiPrefix, auth.router);',
        '',
        '// Or mount separately:',
        '// app.use(auth.config.apiPrefix, auth.customerRouter);',
        '// app.use(auth.config.apiPrefix, auth.adminRouter);',
        '',
        '// Protect application routes:',
        '// app.get("/api/private", auth.middleware.authRequired, handler);',
        '// auth.middleware.requirePermission("users.read")',
        '',
        '// Required environment (see module.json):',
        '//   JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, OTP_HMAC_SECRET, ENCRYPTION_KEY',
        '//   DB_HOST, DB_USER, DB_PASSWORD, DB_NAME, APP_URL',
        '// Run migrations/*.sql manually, substituting {{PREFIX}} with your table prefix.',
        ''
    ].join('\n'),

    'frontend-integration.txt': [
        '// Wrap your Next.js App Router tree with AuthProvider.',
        '// src/app/providers.jsx',
        '',
        "'use client';",
        '',
        "import { useRouter } from 'next/navigation';",
        "import { AuthProvider, createNextNavigationAdapter } from '@/modules/auth-advanced';",
        '',
        'export function Providers({ children }) {',
        '    const router = useRouter();',
        '',
        '    return (',
        '        <AuthProvider',
        '            config={{',
        '                apiBaseUrl: process.env.NEXT_PUBLIC_AUTH_API_URL,',
        "                theme: { brandName: 'My App' }",
        '            }}',
        '            navigationAdapter={createNextNavigationAdapter(router)}',
        '        >',
        '            {children}',
        '        </AuthProvider>',
        '    );',
        '}',
        '',
        '// Pages (create only the routes for the features you enabled):',
        '//   /login            -> <LoginForm />',
        '//   /register         -> <RegisterForm />',
        '//   /forgot-password  -> <ForgotPasswordForm />',
        '//   /reset-password   -> <ResetPasswordForm />',
        '//   /verify-email     -> <EmailVerificationForm />',
        '//   /verify-otp       -> <OtpVerificationForm />',
        '//   /mfa              -> <MFAChallengeForm />',
        '//   /profile          -> <ProfileForm />',
        '//   /account/security -> <ChangePasswordForm /> <MFASetupForm /> <PasskeyManagement />',
        '//   /account/sessions -> <SessionList />',
        '//   /account/settings -> <AccountSettings />',
        '',
        '// Example: src/app/login/page.jsx',
        "// 'use client';",
        "// import { AuthLayout, LoginForm, SocialLoginButtons } from '@/modules/auth-advanced';",
        '// export default function LoginPage() {',
        '//     return (<AuthLayout><LoginForm /><SocialLoginButtons /></AuthLayout>);',
        '// }',
        '',
        '// Environment (public values only, never secrets):',
        '//   NEXT_PUBLIC_AUTH_API_URL=http://localhost:4000/api/v1/auth',
        ''
    ].join('\n'),

    'admin-integration.txt': [
        '// Optional admin panel (installed to src/modules/auth-admin).',
        '// Requires the admin features on the backend (admin-user-management, role-management, ...).',
        '// src/app/admin/layout.jsx',
        '',
        "'use client';",
        '',
        "import { AuthAdminProvider, AdminGuard } from '@/modules/auth-admin';",
        '',
        'export default function AdminLayout({ children }) {',
        '    return (',
        '        <AuthAdminProvider',
        '            config={{',
        '                adminApiBaseUrl: process.env.NEXT_PUBLIC_AUTH_ADMIN_API_URL ||',
        '                    process.env.NEXT_PUBLIC_AUTH_API_URL',
        '            }}',
        '        >',
        '            <AdminGuard>{children}</AdminGuard>',
        '        </AuthAdminProvider>',
        '    );',
        '}',
        '',
        '// Admin pages (only for the admin features you enabled):',
        '//   /admin/users        -> <AdminUserManagement />',
        '//   /admin/roles        -> <AdminRoleManagement />',
        '//   /admin/permissions  -> <AdminPermissionManagement />',
        '//   /admin/invitations  -> <AdminInvitationManagement />',
        '//   /admin/audit-logs   -> <AdminAuditLogViewer />',
        '//   /admin/settings     -> <AdminAuthSettingsPanel />',
        '',
        '// Backend: use auth.adminRouter (or the unified auth.router) and provision an',
        '// administrator account with the role/permissions defined by migration 006.',
        ''
    ].join('\n')
};

/* ------------------------------------------------------------------ */
/* Textual edits to existing registry files                            */
/* ------------------------------------------------------------------ */

function detectEol(text) {
    return text.includes('\r\n') ? '\r\n' : '\n';
}

function planRegistryJson(plan) {
    const file = path.join(REGISTRY_DIR, 'registry.json');
    const original = fs.readFileSync(file, 'utf8');
    const eol = detectEol(original);
    const registry = JSON.parse(original);

    const entry = {
        name: MODULE_NAME,
        title: MODULE_TITLE,
        manifest: `${MODULE_NAME}/module.json`,
        status: 'ready'
    };

    const existingIndex = registry.modules.findIndex(
        module => module.name === MODULE_NAME
    );

    if (existingIndex >= 0) {
        registry.modules[existingIndex] = entry;
    } else {
        const authIndex = registry.modules.findIndex(
            module => module.name === 'auth'
        );

        registry.modules.splice(
            authIndex >= 0 ? authIndex + 1 : registry.modules.length,
            0,
            entry
        );
    }

    const booking = registry.modules.find(module => module.name === 'booking');

    if (!booking || booking.status !== 'development') {
        throw new Error('booking must remain in development status');
    }

    const next =
        JSON.stringify(registry, null, 2).replace(/\n/g, eol) +
        (original.endsWith('\n') ? eol : '');

    plan.write(file, next, 'registry');
}

function planAuthIncompatibility(plan) {
    const file = path.join(REGISTRY_DIR, 'auth', 'module.json');

    if (!fs.existsSync(file)) {
        return;
    }

    const original = fs.readFileSync(file, 'utf8');
    const manifest = JSON.parse(original);

    const existing = manifest.incompatibleModules;

    if (Array.isArray(existing) && existing.includes(MODULE_NAME)) {
        return;
    }

    if (existing !== undefined) {
        throw new Error(
            'registry/auth/module.json already defines incompatibleModules ' +
            `without ${MODULE_NAME}; update it manually`
        );
    }

    const eol = detectEol(original);
    const pattern = /^(\s*)"distribution":\s*"hybrid",\r?\n/m;
    const match = pattern.exec(original);

    if (!match) {
        throw new Error(
            'Unable to locate "distribution" in registry/auth/module.json'
        );
    }

    const insertion =
        `${match[1]}"incompatibleModules": ["${MODULE_NAME}"],${eol}`;

    const next =
        original.slice(0, match.index + match[0].length) +
        insertion +
        original.slice(match.index + match[0].length);

    JSON.parse(next);

    plan.write(file, next, 'registry');
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function assert(condition, message) {
    if (!condition) {
        throw new Error(message);
    }
}

function validatePlan(manifest, plan, definitionsCount) {
    const featureIds = Object.keys(manifest.features);

    assert(
        featureIds.length === 42 && definitionsCount === 42,
        `Expected 42 features, found ${featureIds.length}`
    );

    const planned = new Set(
        plan.operations.map(operation =>
            toPosix(path.relative(MODULE_DIR, operation.to))
        )
    );

    for (const [id, feature] of Object.entries(manifest.features)) {
        for (const dependency of feature.dependencies) {
            assert(
                manifest.features[dependency],
                `${id}: unknown dependency "${dependency}"`
            );
        }

        for (const conflict of feature.conflicts) {
            assert(
                manifest.features[conflict],
                `${id}: unknown conflict "${conflict}"`
            );
        }

        for (const file of feature.files) {
            assert(
                planned.has(file),
                `${id}: feature file does not exist in the import: ${file}`
            );
        }

        for (const migration of feature.migrations) {
            assert(
                planned.has(migration),
                `${id}: migration does not exist in the import: ${migration}`
            );
        }
    }

    for (const id of Object.keys(FEATURE_FILES)) {
        assert(manifest.features[id], `FEATURE_FILES references unknown feature ${id}`);
    }

    for (const relative of [
        'backend/index.js',
        'backend/package.json',
        'frontend/index.js',
        'admin/index.js',
        'module.json',
        'templates/README.md'
    ]) {
        assert(planned.has(relative), `Missing required output: ${relative}`);
    }

    for (const relative of planned) {
        assert(
            !relative.split('/').some(
                part => EXCLUDED_DIRECTORIES.has(part) || isExcludedFile(part)
            ),
            `Excluded path would be written: ${relative}`
        );
    }
}

function verifyMigrationBytes(sourceDir, destinationDir) {
    for (const file of listFiles(sourceDir, name => name.endsWith('.sql'))) {
        const source = fs.readFileSync(path.join(sourceDir, file));
        const target = fs.readFileSync(path.join(destinationDir, file));

        assert(
            sha256(source) === sha256(target),
            `Migration checksum mismatch: ${file}`
        );
    }
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

async function main() {
    const options = parseArgs(process.argv.slice(2));

    if (options.help) {
        console.log(
            'Usage: node scripts/import-auth-advanced.cjs [--apply --force] [--source <dir>]'
        );
        return;
    }

    if (options.apply && !options.force) {
        throw new Error(
            'Refusing --apply: registry/auth-advanced/backend carries local patches ' +
            '(utils/db.js, OTP purpose gating, tenant members route, ...) that a re-import ' +
            'would overwrite or prune. Review the dry-run, then re-run with --apply --force ' +
            'and re-apply the patches (see the header of this script).'
        );
    }

    const source = options.source;

    const sourcePaths = {
        backend: path.join(source, 'server', 'modules', 'auth'),
        frontend: path.join(source, 'client', 'src', 'modules', 'auth'),
        admin: path.join(source, 'client', 'src', 'modules', 'auth-admin'),
        migrations: path.join(source, 'migrations'),
        docs: path.join(source, 'docs'),
        serverPackage: path.join(source, 'server', 'package.json'),
        clientPackage: path.join(source, 'client', 'package.json'),
        features: path.join(
            source, 'server', 'modules', 'auth', 'config', 'features.js'
        )
    };

    for (const [name, target] of Object.entries(sourcePaths)) {
        assert(fs.existsSync(target), `Missing source ${name}: ${target}`);
    }

    console.log(
        `${options.apply ? 'APPLY' : 'DRY RUN'}: ${source} -> ${MODULE_DIR}`
    );

    // Features are generated from the ESM registry of the source project.
    const featuresModule = await import(
        pathToFileURL(sourcePaths.features).href
    );
    const definitions = featuresModule.FEATURE_DEFINITIONS;

    assert(
        definitions && typeof definitions === 'object',
        'features.js does not export FEATURE_DEFINITIONS'
    );

    const versions = {
        server: readJsonFile(sourcePaths.serverPackage).dependencies || {},
        client: readJsonFile(sourcePaths.clientPackage).dependencies || {}
    };

    const generated = buildFeatures(definitions, versions);
    const manifest = buildModuleManifest(generated, versions);

    const plan = new WritePlan();

    // Source trees.
    const groups = [
        { name: 'backend', from: sourcePaths.backend, filter: file => file.endsWith('.js') },
        { name: 'frontend', from: sourcePaths.frontend, filter: () => true },
        { name: 'admin', from: sourcePaths.admin, filter: () => true },
        { name: 'migrations', from: sourcePaths.migrations, filter: file => file.endsWith('.sql') }
    ];

    for (const group of groups) {
        const files = listFiles(group.from, group.filter);

        assert(files.length > 0, `No files found for ${group.name}`);

        const expected = [...files];

        for (const file of files) {
            plan.copy(
                path.join(group.from, file),
                path.join(MODULE_DIR, group.name, file),
                group.name
            );
        }

        if (group.name === 'backend') {
            expected.push('package.json');
        }

        plan.manage(path.join(MODULE_DIR, group.name), expected);
    }

    // Reference docs.
    const docFiles = ['FEATURE_INVENTORY.md', 'AIBIT_ADAPTATION.md'];

    for (const file of docFiles) {
        plan.copy(
            path.join(sourcePaths.docs, file),
            path.join(MODULE_DIR, 'docs', file),
            'docs'
        );
    }

    plan.manage(path.join(MODULE_DIR, 'docs'), docFiles);

    // Backend package.json.
    plan.write(
        path.join(MODULE_DIR, 'backend', 'package.json'),
        JSON.stringify(
            {
                name: 'auth-advanced-backend-source',
                description:
                    'Source module copied into host projects (modules/auth-advanced). ' +
                    'Not published as an npm package.',
                private: true,
                type: 'module'
            },
            null,
            4
        ) + '\n',
        'backend'
    );

    // Templates.
    for (const [name, content] of Object.entries(TEMPLATES)) {
        plan.write(
            path.join(MODULE_DIR, 'templates', name),
            content,
            'templates'
        );
    }

    plan.manage(
        path.join(MODULE_DIR, 'templates'),
        Object.keys(TEMPLATES)
    );

    // module.json.
    plan.write(
        path.join(MODULE_DIR, 'module.json'),
        JSON.stringify(manifest, null, 2) + '\n',
        'manifest'
    );

    // Registry edits.
    planRegistryJson(plan);
    planAuthIncompatibility(plan);

    validatePlan(manifest, plan, Object.keys(definitions).length);

    // Report.
    const summary = plan.summary();
    const stale = plan.stale();

    console.log('\nPlanned operations:');

    for (const [group, counts] of Object.entries(summary)) {
        console.log(
            `  ${group.padEnd(11)} total=${counts.total} ` +
            `create=${counts.create} update=${counts.update} ` +
            `unchanged=${counts.unchanged}`
        );
    }

    console.log(`  stale files to remove: ${stale.length}`);

    for (const file of stale) {
        console.log(`    - ${path.relative(ROOT, file)}`);
    }

    console.log(`\nFeatures (${Object.keys(manifest.features).length}):`);
    console.log(`  ${Object.keys(manifest.features).join(', ')}`);

    if (!options.apply) {
        console.log('\nDry run only. Re-run with --apply to write changes.');
        return;
    }

    plan.apply();

    verifyMigrationBytes(
        sourcePaths.migrations,
        path.join(MODULE_DIR, 'migrations')
    );

    console.log('\nApplied. Migration checksums verified.');
}

main().catch(error => {
    console.error(`\nImport failed: ${error.message}`);
    process.exitCode = 1;
});
