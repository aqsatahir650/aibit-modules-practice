const fs = require('node:fs');
const path = require('node:path');

function readTextFile(file) {

    const stat = fs.lstatSync(file);

    if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`Unsafe file: ${file}`);
    }

    return fs.readFileSync(file, 'utf8');
}

function writeUpdatedFile(file, previous, next) {

    if (previous === next) {
        return false;
    }

    const directory = path.dirname(file);

    fs.mkdirSync(directory, { recursive: true });

    const backup = `${file}.aibit-backup`;

    if (
        fs.existsSync(file) &&
        !fs.existsSync(backup)
    ) {
        fs.copyFileSync(file, backup);
    }

    fs.writeFileSync(file, next, 'utf8');
    return true;
}

function extensionForLanguage(language) {
    return language === 'typescript' ? 'tsx' : 'jsx';
}

function findNextConfig(frontendDir) {

    const names = [
        'next.config.ts',
        'next.config.mjs',
        'next.config.js',
        'next.config.cjs'
    ];

    for (const name of names) {

        const file = path.join(frontendDir, name);

        if (!fs.existsSync(file)) {
            continue;
        }

        const stat = fs.lstatSync(file);

        if (stat.isSymbolicLink() || !stat.isFile()) {
            continue;
        }

        return file;
    }

    return null;
}

function resolveAuthImportFrom(fromFile, frontendDir) {

    const authIndex = path.join(
        frontendDir,
        'src',
        'modules',
        'auth'
    );

    let relative = path.relative(
        path.dirname(fromFile),
        authIndex
    ).split(path.sep).join('/');

    if (!relative.startsWith('.')) {
        relative = `./${relative}`;
    }

    return relative;
}

function resolveProviderImportFrom(fromFile, providerFile) {

    let relative = path.relative(
        path.dirname(fromFile),
        providerFile.replace(/\.(jsx|tsx|js|ts)$/, '')
    ).split(path.sep).join('/');

    if (!relative.startsWith('.')) {
        relative = `./${relative}`;
    }

    return relative;
}

function providerWrapperSource(language) {

    const header = language === 'typescript'
        ? "'use client';\n\n" +
          "import type { ReactNode } from 'react';\n" +
          "import { AiBitProvider } from '@aqsatahir650/practice-core-react';\n\n" +
          'export function AiBitClientProvider({\n' +
          '  children\n' +
          '}: {\n' +
          '  children: ReactNode;\n' +
          '}) {\n'
        : "'use client';\n\n" +
          "import { AiBitProvider } from '@aqsatahir650/practice-core-react';\n\n" +
          'export function AiBitClientProvider({ children }) {\n';

    return (
        header +
        '  return (\n' +
        '    <AiBitProvider authBaseUrl="/auth">\n' +
        '      {children}\n' +
        '    </AiBitProvider>\n' +
        '  );\n' +
        '}\n'
    );
}

function loginPageSource(importPath, language) {

    return (
        "'use client';\n\n" +
        `import { Login } from '${importPath}';\n\n` +
        (
            language === 'typescript'
                ? 'export default function LoginPage() {\n'
                : 'export default function LoginPage() {\n'
        ) +
        '  return <Login />;\n' +
        '}\n'
    );
}

function removeUnmodifiedRegisterPage(
    registerFile,
    desiredRegister,
    { apply, changedFiles, notes }
) {

    if (!registerFile || !fs.existsSync(registerFile)) {
        return;
    }

    const current = readTextFile(registerFile);

    if (current === desiredRegister) {
        changedFiles.push(registerFile);

        if (apply) {
            fs.unlinkSync(registerFile);

            const directory = path.dirname(registerFile);

            if (
                fs.existsSync(directory) &&
                fs.readdirSync(directory).length === 0
            ) {
                fs.rmdirSync(directory);
            }
        }

        notes.push('Removed unmodified generated /register page');
        return;
    }

    if (/modules\/auth/.test(current)) {
        notes.push(
            'Customized /register page retained after signup was disabled'
        );
    }
}

function registerPageSource(importPath, language) {

    return (
        "'use client';\n\n" +
        `import { Register } from '${importPath}';\n\n` +
        'export default function RegisterPage() {\n' +
        '  return <Register />;\n' +
        '}\n'
    );
}

function ensureProviderInLayout(source, providerImport) {

    if (
        /AiBitClientProvider/.test(source) &&
        /<AiBitClientProvider>/.test(source)
    ) {
        return {
            source,
            changed: false,
            complete: true
        };
    }

    let updated = source;

    if (!/AiBitClientProvider/.test(updated)) {

        const importLine =
            `import { AiBitClientProvider } from '${providerImport}';`;

        if (/^import\s/m.test(updated)) {

            const lines = updated.split(/\r?\n/);
            let lastImport = -1;

            for (let i = 0; i < lines.length; i++) {
                if (/^\s*import\s/.test(lines[i])) {
                    lastImport = i;
                }
            }

            lines.splice(lastImport + 1, 0, importLine);
            updated = lines.join('\n');
        } else {
            updated = `${importLine}\n${updated}`;
        }
    }

    if (/\{children\}/.test(updated)) {

        updated = updated.replace(
            /\{children\}/,
            '<AiBitClientProvider>{children}</AiBitClientProvider>'
        );

        return {
            source: updated,
            changed: updated !== source,
            complete: /AiBitClientProvider/.test(updated)
        };
    }

    return {
        source: updated,
        changed: updated !== source,
        complete: false,
        instructions: [
            'Wrap layout children with <AiBitClientProvider> manually.'
        ]
    };
}

function ensureProviderInApp(source, providerImport) {

    if (/<AiBitClientProvider>|<AiBitProvider[\s>]/.test(source)) {
        return {
            source,
            changed: false,
            complete: true
        };
    }

    let updated = source;

    if (!/AiBitClientProvider/.test(updated)) {

        const importLine =
            `import { AiBitClientProvider } from '${providerImport}';`;

        if (/^import\s/m.test(updated)) {

            const lines = updated.split(/\r?\n/);
            let lastImport = -1;

            for (let i = 0; i < lines.length; i++) {
                if (/^\s*import\s/.test(lines[i])) {
                    lastImport = i;
                }
            }

            lines.splice(lastImport + 1, 0, importLine);
            updated = lines.join('\n');
        } else {
            updated = `${importLine}\n${updated}`;
        }
    }

    if (
        /return\s*\(\s*<Component[\s/>]/.test(updated)
    ) {

        updated = updated.replace(
            /return\s*\(\s*<Component/,
            'return (\n    <AiBitClientProvider>\n      <Component'
        );

        updated = updated.replace(
            /(<Component[\s\S]*?\/>)\s*\n(\s*)\)/,
            '$1\n$2    </AiBitClientProvider>\n$2)'
        );

        if (/<AiBitClientProvider>/.test(updated)) {
            return {
                source: updated,
                changed: true,
                complete: true
            };
        }
    }

    if (/return\s*<Component[\s/>]/.test(updated)) {

        updated = updated.replace(
            /return\s*<Component([\s\S]*?)\/>\s*;/,
            'return (\n    <AiBitClientProvider>\n      <Component$1/>\n    </AiBitClientProvider>\n  );'
        );

        if (/<AiBitClientProvider>/.test(updated)) {
            return {
                source: updated,
                changed: true,
                complete: true
            };
        }
    }

    return {
        source: updated,
        changed: updated !== source,
        complete: false,
        instructions: [
            'Wrap the Pages Router Component tree with <AiBitClientProvider> in _app.'
        ]
    };
}

function ensureNextAuthRewrite(
    source,
    routePrefix,
    { backendPort = null } = {}
) {

    if (!backendPort) {
        return {
            source,
            changed: false,
            blockers: [
                'Backend port could not be determined for the Next.js rewrite. ' +
                'Set backend.port in aibit.json or PORT in the backend .env.'
            ]
        };
    }

    const destination =
        `http://localhost:${backendPort}${routePrefix}/:path*`;

    if (source.includes(`${routePrefix}/:path*`)) {

        if (source.includes(destination)) {
            return {
                source,
                changed: false,
                note: `Existing ${routePrefix} rewrite retained`
            };
        }

        return {
            source,
            changed: false,
            conflicts: [
                `Existing ${routePrefix} rewrite conflicts with detected backend port ${backendPort}.`
            ]
        };
    }

    const rewriteObject =
        `{\n` +
        `        source: '${routePrefix}/:path*',\n` +
        `        destination: '${destination}'\n` +
        '      }';

    if (/rewrites\s*\(\s*\)\s*\{/.test(source)) {

        if (/return\s*\[/.test(source)) {

            const updated = source.replace(
                /return\s*\[/,
                `return [\n      ${rewriteObject},`
            );

            return {
                source: updated,
                changed: updated !== source,
                note: updated !== source
                    ? `Added ${routePrefix} rewrite targeting port ${backendPort}`
                    : undefined,
                instructions: updated === source
                    ? [
                        `Add a Next.js rewrite for ${routePrefix} manually.`
                    ]
                    : undefined
            };
        }
    }

    if (/rewrites\s*:\s*async\s*\(\)\s*=>\s*\[/.test(source)) {

        const updated = source.replace(
            /rewrites\s*:\s*async\s*\(\)\s*=>\s*\[/,
            `rewrites: async () => [\n      ${rewriteObject},`
        );

        return {
            source: updated,
            changed: updated !== source,
            note: updated !== source
                ? `Added ${routePrefix} rewrite targeting port ${backendPort}`
                : undefined
        };
    }

    // Inject into exported config object.
    if (/module\.exports\s*=/.test(source) ||
        /export\s+default/.test(source)) {

        const injection =
            `\n  async rewrites() {\n` +
            `    return [\n` +
            `      ${rewriteObject}\n` +
            '    ];\n' +
            '  },';

        if (/=\s*\{/.test(source)) {

            const updated = source.replace(
                /=\s*\{/,
                `= {${injection}`
            );

            if (updated !== source) {
                return {
                    source: updated,
                    changed: true,
                    note:
                        `Added ${routePrefix} rewrite targeting port ${backendPort}`
                };
            }
        }
    }

    return {
        source,
        changed: false,
        instructions: [
            `Add a Next.js rewrite from ${routePrefix}/:path* to ${destination}.`
        ]
    };
}

function createDefaultNextConfig(backendPort, routePrefix) {

    return (
        '/** @type {import(\'next\').NextConfig} */\n' +
        'const nextConfig = {\n' +
        '  async rewrites() {\n' +
        '    return [\n' +
        '      {\n' +
        `        source: '${routePrefix}/:path*',\n` +
        `        destination: 'http://localhost:${backendPort}${routePrefix}/:path*'\n` +
        '      }\n' +
        '    ];\n' +
        '  }\n' +
        '};\n\n' +
        'export default nextConfig;\n'
    );
}

function createDefaultApp(language) {

    if (language === 'typescript') {
        return (
            "import type { AppProps } from 'next/app';\n\n" +
            'export default function App({ Component, pageProps }: AppProps) {\n' +
            '  return <Component {...pageProps} />;\n' +
            '}\n'
        );
    }

    return (
        'export default function App({ Component, pageProps }) {\n' +
        '  return <Component {...pageProps} />;\n' +
        '}\n'
    );
}

function planNextAuthIntegration(
    frontendDir,
    {
        language = 'javascript',
        router = 'app',
        signupEnabled = true,
        backendPort = null,
        routePrefix = '/auth'
    } = {}
) {

    const ext = extensionForLanguage(language);
    const changes = [];
    const instructions = [];
    const blockers = [];
    const notes = [];

    const providerRelative =
        `src/components/AiBitClientProvider.${ext}`;

    const providerFile = path.join(
        frontendDir,
        ...providerRelative.split('/')
    );

    if (router === 'app') {

        const appRoots = ['src/app', 'app']
            .map(relative => path.join(frontendDir, relative))
            .filter(absolute =>
                fs.existsSync(absolute) &&
                fs.lstatSync(absolute).isDirectory()
            );

        if (!appRoots.length) {
            blockers.push(
                'Next.js App Router directory was not found.'
            );

            return {
                framework: 'nextjs',
                router,
                blockers,
                instructions,
                notes,
                plannedFiles: [],
                complete: false
            };
        }

        const appRoot = appRoots[0];
        const layoutCandidates = [
            path.join(appRoot, `layout.${ext}`),
            path.join(appRoot, 'layout.tsx'),
            path.join(appRoot, 'layout.jsx'),
            path.join(appRoot, 'layout.js'),
            path.join(appRoot, 'layout.ts')
        ];

        const layoutFile = layoutCandidates.find(
            file => fs.existsSync(file)
        );

        if (!layoutFile) {
            blockers.push(
                'Next.js root layout was not found.'
            );
        }

        const loginFile = path.join(
            appRoot,
            'login',
            `page.${ext}`
        );

        const registerFile = path.join(
            appRoot,
            'register',
            `page.${ext}`
        );

        if (
            fs.existsSync(loginFile) &&
            !/from ['"].*modules\/auth/.test(
                readTextFile(loginFile)
            ) &&
            !/AiBit|Login/.test(readTextFile(loginFile))
        ) {
            blockers.push(
                'Existing /login page conflicts with authentication integration.'
            );
        }

        if (
            signupEnabled &&
            fs.existsSync(registerFile) &&
            !/from ['"].*modules\/auth/.test(
                readTextFile(registerFile)
            ) &&
            !/AiBit|Register/.test(
                readTextFile(registerFile)
            )
        ) {
            blockers.push(
                'Existing /register page conflicts with authentication integration.'
            );
        }

        changes.push(
            {
                kind: 'provider',
                file: providerFile
            },
            {
                kind: 'layout',
                file: layoutFile
            },
            {
                kind: 'login',
                file: loginFile
            }
        );

        if (signupEnabled) {
            changes.push({
                kind: 'register',
                file: registerFile
            });
        }

    } else if (router === 'pages') {

        const pagesRoots = ['src/pages', 'pages']
            .map(relative => path.join(frontendDir, relative))
            .filter(absolute =>
                fs.existsSync(absolute) &&
                fs.lstatSync(absolute).isDirectory()
            );

        if (!pagesRoots.length) {
            blockers.push(
                'Next.js Pages Router directory was not found.'
            );

            return {
                framework: 'nextjs',
                router,
                blockers,
                instructions,
                notes,
                plannedFiles: [],
                complete: false
            };
        }

        const pagesRoot = pagesRoots[0];

        const appCandidates = [
            path.join(pagesRoot, `_app.${ext}`),
            path.join(pagesRoot, '_app.tsx'),
            path.join(pagesRoot, '_app.jsx'),
            path.join(pagesRoot, '_app.js')
        ];

        const appFile = appCandidates.find(
            file => fs.existsSync(file)
        ) || path.join(pagesRoot, `_app.${ext}`);

        const loginFile = path.join(
            pagesRoot,
            `login.${ext}`
        );

        const registerFile = path.join(
            pagesRoot,
            `register.${ext}`
        );

        if (
            fs.existsSync(loginFile) &&
            !/modules\/auth/.test(readTextFile(loginFile))
        ) {
            blockers.push(
                'Existing pages/login conflicts with authentication integration.'
            );
        }

        if (
            signupEnabled &&
            fs.existsSync(registerFile) &&
            !/modules\/auth/.test(
                readTextFile(registerFile)
            )
        ) {
            blockers.push(
                'Existing pages/register conflicts with authentication integration.'
            );
        }

        changes.push(
            {
                kind: 'provider',
                file: providerFile
            },
            {
                kind: 'app',
                file: appFile
            },
            {
                kind: 'login',
                file: loginFile
            }
        );

        if (signupEnabled) {
            changes.push({
                kind: 'register',
                file: registerFile
            });
        }
    } else {
        blockers.push(
            `Unsupported Next.js router: ${router}`
        );
    }

    const configFile = findNextConfig(frontendDir);

    changes.push({
        kind: 'next-config',
        file: configFile || path.join(
            frontendDir,
            'next.config.mjs'
        ),
        create: !configFile
    });

    if (!backendPort) {
        blockers.push(
            'Backend port could not be determined for Next.js rewrites.'
        );
    }

    return {
        framework: 'nextjs',
        router,
        language,
        signupEnabled,
        backendPort,
        routePrefix,
        blockers,
        instructions,
        notes,
        plannedFiles: changes,
        complete: blockers.length === 0
    };
}

function applyNextAuthIntegration(
    frontendDir,
    options = {},
    { apply = false } = {}
) {

    const plan = planNextAuthIntegration(
        frontendDir,
        options
    );

    if (!plan.complete) {
        return {
            ...plan,
            applied: false,
            changes: [],
            status: 'blocked'
        };
    }

    const language = plan.language;
    const ext = extensionForLanguage(language);
    const changedFiles = [];
    const instructions = [...plan.instructions];
    const notes = [...plan.notes];
    let incomplete = false;

    const providerFile = path.join(
        frontendDir,
        'src',
        'components',
        `AiBitClientProvider.${ext}`
    );

    const providerSource = providerWrapperSource(
        language
    );

    if (apply) {

        const previous = fs.existsSync(providerFile)
            ? readTextFile(providerFile)
            : null;

        if (previous !== providerSource) {

            if (
                previous !== null &&
                /AiBitClientProvider/.test(previous)
            ) {
                // Keep existing compatible provider.
            } else {
                writeUpdatedFile(
                    providerFile,
                    previous || '',
                    providerSource
                );
                changedFiles.push(providerFile);
            }
        }
    } else if (
        !fs.existsSync(providerFile) ||
        readTextFile(providerFile) !== providerSource
    ) {
        changedFiles.push(providerFile);
    }

    if (plan.router === 'app') {

        const appRoot = ['src/app', 'app']
            .map(relative => path.join(frontendDir, relative))
            .find(absolute =>
                fs.existsSync(absolute)
            );

        const layoutFile = plan.plannedFiles.find(
            item => item.kind === 'layout'
        )?.file;

        const loginFile = plan.plannedFiles.find(
            item => item.kind === 'login'
        )?.file;

        const registerFile = plan.plannedFiles.find(
            item => item.kind === 'register'
        )?.file || (
            appRoot
                ? path.join(appRoot, 'register', `page.${extensionForLanguage(plan.language)}`)
                : null
        );

        if (layoutFile) {

            const providerImport =
                resolveProviderImportFrom(
                    layoutFile,
                    providerFile
                );

            const layoutSource = readTextFile(
                layoutFile
            );

            const layoutResult = ensureProviderInLayout(
                layoutSource,
                providerImport
            );

            if (layoutResult.instructions) {
                instructions.push(
                    ...layoutResult.instructions
                );
                incomplete = true;
            }

            if (!layoutResult.complete) {
                incomplete = true;
            }

            if (layoutResult.changed) {
                changedFiles.push(layoutFile);

                if (apply) {
                    writeUpdatedFile(
                        layoutFile,
                        layoutSource,
                        layoutResult.source
                    );
                }
            }
        }

        const loginImport = resolveAuthImportFrom(
            loginFile,
            frontendDir
        );

        const desiredLogin = loginPageSource(
            loginImport,
            language
        );

        if (
            !fs.existsSync(loginFile) ||
            readTextFile(loginFile) !== desiredLogin
        ) {

            if (
                fs.existsSync(loginFile) &&
                /modules\/auth/.test(
                    readTextFile(loginFile)
                )
            ) {
                notes.push(
                    'Existing login page retained'
                );
            } else {
                changedFiles.push(loginFile);

                if (apply) {
                    writeUpdatedFile(
                        loginFile,
                        fs.existsSync(loginFile)
                            ? readTextFile(loginFile)
                            : '',
                        desiredLogin
                    );
                }
            }
        }

        if (registerFile) {

            const registerImport =
                resolveAuthImportFrom(
                    registerFile,
                    frontendDir
                );

            const desiredRegister = registerPageSource(
                registerImport,
                language
            );

            if (!plan.signupEnabled) {
                removeUnmodifiedRegisterPage(
                    registerFile,
                    desiredRegister,
                    { apply, changedFiles, notes }
                );
            } else if (
                !fs.existsSync(registerFile) ||
                readTextFile(registerFile) !==
                    desiredRegister
            ) {

                if (
                    fs.existsSync(registerFile) &&
                    /modules\/auth/.test(
                        readTextFile(registerFile)
                    )
                ) {
                    notes.push(
                        'Existing register page retained'
                    );
                } else {
                    changedFiles.push(registerFile);

                    if (apply) {
                        writeUpdatedFile(
                            registerFile,
                            fs.existsSync(registerFile)
                                ? readTextFile(
                                    registerFile
                                )
                                : '',
                            desiredRegister
                        );
                    }
                }
            }
        }

        void appRoot;

    } else if (plan.router === 'pages') {

        const appFile = plan.plannedFiles.find(
            item => item.kind === 'app'
        )?.file;

        const loginFile = plan.plannedFiles.find(
            item => item.kind === 'login'
        )?.file;

        const registerFile = plan.plannedFiles.find(
            item => item.kind === 'register'
        )?.file || (
            appFile
                ? path.join(
                    path.dirname(appFile),
                    `register.${extensionForLanguage(plan.language)}`
                )
                : null
        );

        let appSource;

        if (fs.existsSync(appFile)) {
            appSource = readTextFile(appFile);
        } else {
            appSource = createDefaultApp(language);
            changedFiles.push(appFile);

            if (apply) {
                writeUpdatedFile(
                    appFile,
                    '',
                    appSource
                );
                appSource = createDefaultApp(language);
            }
        }

        const providerImport =
            resolveProviderImportFrom(
                appFile,
                providerFile
            );

        const currentApp = fs.existsSync(appFile)
            ? readTextFile(appFile)
            : appSource;

        const appResult = ensureProviderInApp(
            currentApp,
            providerImport
        );

        if (appResult.instructions) {
            instructions.push(
                ...appResult.instructions
            );
            incomplete = true;
        }

        if (!appResult.complete) {
            incomplete = true;
        }

        if (appResult.changed) {
            changedFiles.push(appFile);

            if (apply) {
                writeUpdatedFile(
                    appFile,
                    currentApp,
                    appResult.source
                );
            }
        }

        const loginImport = resolveAuthImportFrom(
            loginFile,
            frontendDir
        );

        const desiredLogin = loginPageSource(
            loginImport,
            language
        );

        if (
            !fs.existsSync(loginFile) ||
            (
                !/modules\/auth/.test(
                    readTextFile(loginFile)
                )
            )
        ) {
            changedFiles.push(loginFile);

            if (apply) {
                writeUpdatedFile(
                    loginFile,
                    fs.existsSync(loginFile)
                        ? readTextFile(loginFile)
                        : '',
                    desiredLogin
                );
            }
        }

        if (registerFile) {

            const registerImport =
                resolveAuthImportFrom(
                    registerFile,
                    frontendDir
                );

            const desiredRegister = registerPageSource(
                registerImport,
                language
            );

            if (!plan.signupEnabled) {
                removeUnmodifiedRegisterPage(
                    registerFile,
                    desiredRegister,
                    { apply, changedFiles, notes }
                );
            } else if (
                !fs.existsSync(registerFile) ||
                !/modules\/auth/.test(
                    readTextFile(registerFile)
                )
            ) {
                changedFiles.push(registerFile);

                if (apply) {
                    writeUpdatedFile(
                        registerFile,
                        fs.existsSync(registerFile)
                            ? readTextFile(registerFile)
                            : '',
                        desiredRegister
                    );
                }
            }
        }
    }

    const configEntry = plan.plannedFiles.find(
        item => item.kind === 'next-config'
    );

    if (configEntry?.file) {

        if (configEntry.create && !fs.existsSync(
            configEntry.file
        )) {

            const created = createDefaultNextConfig(
                plan.backendPort,
                plan.routePrefix
            );

            changedFiles.push(configEntry.file);

            if (apply) {
                writeUpdatedFile(
                    configEntry.file,
                    '',
                    created
                );
            }

            notes.push(
                `Created next.config with ${plan.routePrefix} rewrite`
            );
        } else {

            const configSource = readTextFile(
                configEntry.file
            );

            const rewriteResult = ensureNextAuthRewrite(
                configSource,
                plan.routePrefix,
                { backendPort: plan.backendPort }
            );

            if (rewriteResult.blockers?.length) {
                return {
                    ...plan,
                    applied: false,
                    complete: false,
                    status: 'blocked',
                    blockers: rewriteResult.blockers,
                    changes: changedFiles,
                    instructions,
                    notes
                };
            }

            if (rewriteResult.conflicts?.length) {
                return {
                    ...plan,
                    applied: false,
                    complete: false,
                    status: 'blocked',
                    blockers: rewriteResult.conflicts,
                    changes: changedFiles,
                    instructions,
                    notes
                };
            }

            if (rewriteResult.instructions) {
                instructions.push(
                    ...rewriteResult.instructions
                );
                incomplete = true;
            }

            if (rewriteResult.note) {
                notes.push(rewriteResult.note);
            }

            if (rewriteResult.changed) {
                changedFiles.push(configEntry.file);

                if (apply) {
                    writeUpdatedFile(
                        configEntry.file,
                        configSource,
                        rewriteResult.source
                    );
                }
            }
        }
    }

    const complete = !incomplete;

    return {
        ...plan,
        applied: apply,
        complete,
        status: complete
            ? (
                changedFiles.length
                    ? (apply ? 'integrated' : 'planned')
                    : 'already-integrated'
            )
            : 'incomplete',
        changes: [...new Set(changedFiles)],
        instructions,
        notes,
        blockers: []
    };
}

module.exports = {
    planNextAuthIntegration,
    applyNextAuthIntegration,
    findNextConfig,
    ensureNextAuthRewrite,
    createDefaultNextConfig,
    writeUpdatedFile,
    readTextFile,
    resolveProviderImportFrom,
    providerWrapperSource,
    loginPageSource,
    registerPageSource
};
