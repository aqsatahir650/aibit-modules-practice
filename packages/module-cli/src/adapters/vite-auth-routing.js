const fs = require('node:fs');
const path = require('node:path');

function insertAfterLastImport(source, statement) {

    if (source.includes(statement.trim())) {
        return {
            source,
            changed: false
        };
    }

    const lines = source.split(/\r?\n/);
    let lastImport = -1;

    for (let i = 0; i < lines.length; i++) {

        if (/^\s*import\s/.test(lines[i])) {
            lastImport = i;
        }
    }

    if (lastImport === -1) {
        return {
            source: `${statement}\n${source}`,
            changed: true
        };
    }

    lines.splice(lastImport + 1, 0, statement);

    return {
        source: lines.join('\n'),
        changed: true
    };
}

function buildAuthPathRouterSource(signupEnabled) {

    const registerImport = signupEnabled
        ? "import { Login, Register, resolveAuthConfig } from '../modules/auth';\n"
        : "import { Login, resolveAuthConfig } from '../modules/auth';\n";

    const registerBranch = signupEnabled
        ? `  if (config.signupEnabled !== false && pathname === (config.signupPath || '/register')) {\n` +
          '    return <Register />;\n' +
          '  }\n\n'
        : '  // Registration route omitted (signup feature disabled)\n\n';

    return (
        "import { useEffect, useState } from 'react';\n" +
        registerImport +
        '\n' +
        'function readBrowserLocation() {\n' +
        "  if (typeof window === 'undefined') {\n" +
        "    return { pathname: '/', search: '', hash: '' };\n" +
        '  }\n' +
        '  return {\n' +
        '    pathname: window.location.pathname,\n' +
        '    search: window.location.search,\n' +
        '    hash: window.location.hash\n' +
        '  };\n' +
        '}\n\n' +
        'function useBrowserLocation() {\n' +
        '  const [location, setLocation] = useState(readBrowserLocation);\n\n' +
        '  useEffect(() => {\n' +
        '    const sync = () => setLocation(readBrowserLocation());\n' +
        "    window.addEventListener('popstate', sync);\n" +
        "    window.addEventListener('hashchange', sync);\n" +
        '    return () => {\n' +
        "      window.removeEventListener('popstate', sync);\n" +
        "      window.removeEventListener('hashchange', sync);\n" +
        '    };\n' +
        '  }, []);\n\n' +
        '  return location;\n' +
        '}\n\n' +
        'export function AiBitAuthPathRouter({ children }) {\n' +
        '  const { pathname } = useBrowserLocation();\n' +
        '  const config = resolveAuthConfig();\n\n' +
        "  if (pathname === (config.loginPath || '/login')) {\n" +
        '    return <Login />;\n' +
        '  }\n\n' +
        registerBranch +
        '  return children;\n' +
        '}\n\n' +
        'export default AiBitAuthPathRouter;\n'
    );
}

function removeUnusedAuthComponentImports(source) {

    const fromAuth =
        /import\s*\{([^}]*)\}\s*from\s*['"](\.\/|\.\.\/)?modules\/auth['"]\s*;?/;

    const match = source.match(fromAuth);

    if (!match) {
        return {
            source,
            changed: false
        };
    }

    const names = match[1]
        .split(',')
        .map(part => part.trim())
        .filter(Boolean)
        .map(part => {

            const [imported, alias] = part
                .split(/\s+as\s+/)
                .map(item => item.trim());

            return {
                imported,
                local: alias || imported,
                raw: part
            };
        });

    const kept = names.filter(item => {

        if (
            item.imported === 'Login' ||
            item.imported === 'Register'
        ) {

            const usage = new RegExp(
                `<${item.local}[\\s/>]|\\b${item.local}\\b`
            );

            const withoutImport = source.replace(
                match[0],
                ''
            );

            return usage.test(withoutImport);
        }

        const usage = new RegExp(`\\b${item.local}\\b`);
        const withoutImport = source.replace(match[0], '');
        return usage.test(withoutImport);
    });

    if (kept.length === names.length) {
        return {
            source,
            changed: false
        };
    }

    if (kept.length === 0) {

        return {
            source: source.replace(match[0], ''),
            changed: true
        };
    }

    const statement =
        `import { ${kept.map(item => item.raw).join(', ')} } from '${match[2] || './'}modules/auth';`;

    return {
        source: source.replace(match[0], statement),
        changed: true
    };
}

function ensurePathRouterInMain(
    source,
    {
        routerImportPath = './aibit/AiBitAuthPathRouter.jsx',
        signupEnabled = true
    } = {}
) {

    let updated = source;
    let changed = false;

    const importStatement =
        `import { AiBitAuthPathRouter } from '${routerImportPath}';`;

    if (!updated.includes('AiBitAuthPathRouter')) {

        const imported = insertAfterLastImport(
            updated,
            importStatement
        );

        updated = imported.source;
        changed = changed || imported.changed;
    }

    if (/<AiBitAuthPathRouter[\s>]/.test(updated)) {
        return {
            source: updated,
            changed,
            complete: true
        };
    }

    // Prefer wrapping the App element inside an existing provider tree.
    if (/<AiBitProvider([^>]*)>/.test(updated)) {

        const next = updated.replace(
            /<AiBitProvider([^>]*)>([\s\S]*?)<\/AiBitProvider>/,
            (full, attrs, inner) => {

                if (/AiBitAuthPathRouter/.test(inner)) {
                    return full;
                }

                const trimmed = inner.trim();

                return (
                    `<AiBitProvider${attrs}>\n` +
                    '        <AiBitAuthPathRouter>\n' +
                    `          ${trimmed}\n` +
                    '        </AiBitAuthPathRouter>\n' +
                    '      </AiBitProvider>'
                );
            }
        );

        if (next !== updated) {
            return {
                source: next,
                changed: true,
                complete: true
            };
        }
    }

    if (/<StrictMode>/.test(updated)) {

        const next = updated.replace(
            /<StrictMode>([\s\S]*?)<\/StrictMode>/,
            (full, inner) => {

                if (/AiBitAuthPathRouter/.test(inner)) {
                    return full;
                }

                const trimmed = inner.trim();

                return (
                    '<StrictMode>\n' +
                    '      <AiBitAuthPathRouter>\n' +
                    `        ${trimmed}\n` +
                    '      </AiBitAuthPathRouter>\n' +
                    '    </StrictMode>'
                );
            }
        );

        if (next !== updated) {
            return {
                source: next,
                changed: true,
                complete: true
            };
        }
    }

    // Fallback: wrap bare <App /> usage.
    if (/<App\s*\/>/.test(updated) &&
        !/<AiBitAuthPathRouter[\s>]/.test(updated)
    ) {

        updated = updated.replace(
            /<App\s*\/>/,
            '<AiBitAuthPathRouter>\n' +
            '        <App />\n' +
            '      </AiBitAuthPathRouter>'
        );

        return {
            source: updated,
            changed: true,
            complete: true
        };
    }

    return {
        source: updated,
        changed,
        complete: false,
        instructions: [
            'Wrap the application root with <AiBitAuthPathRouter> so /login and /register render authentication forms.'
        ]
    };
}

function planViteAuthPathRouting(
    frontendDir,
    {
        mainFile = null,
        appFile = null,
        signupEnabled = true,
        language = 'javascript'
    } = {}
) {

    const ext = language === 'typescript' ? 'tsx' : 'jsx';
    const routerRelative = `src/aibit/AiBitAuthPathRouter.${ext}`;
    const routerFile = path.join(
        frontendDir,
        ...routerRelative.split('/')
    );

    const importFromMain = mainFile
        ? `./${path.relative(
            path.dirname(mainFile),
            routerFile
        ).split(path.sep).join('/')}`
        : `./aibit/AiBitAuthPathRouter.${ext}`;

    return {
        routerFile,
        routerRelative,
        importFromMain,
        routerSource: buildAuthPathRouterSource(
            signupEnabled
        ),
        mainFile,
        appFile,
        signupEnabled
    };
}

function applyViteAuthPathRouting(
    frontendDir,
    options = {},
    { apply = false } = {}
) {

    const plan = planViteAuthPathRouting(
        frontendDir,
        options
    );

    const changes = [];
    const notes = [];
    let incomplete = false;
    const instructions = [];

    let nextRouterSource = plan.routerSource;
    let routerChanged = true;

    if (fs.existsSync(plan.routerFile)) {

        const previous = fs.readFileSync(
            plan.routerFile,
            'utf8'
        );

        if (previous === nextRouterSource) {
            routerChanged = false;
        } else if (
            previous !== buildAuthPathRouterSource(true) &&
            previous !== buildAuthPathRouterSource(false)
        ) {
            routerChanged = false;
            notes.push(
                'Existing authentication path router retained'
            );
        }
    }

    if (routerChanged) {
        changes.push(plan.routerFile);

        if (apply) {

            fs.mkdirSync(
                path.dirname(plan.routerFile),
                { recursive: true }
            );

            fs.writeFileSync(
                plan.routerFile,
                nextRouterSource,
                'utf8'
            );
        }
    }

    let mainResult = {
        changed: false,
        complete: Boolean(plan.mainFile),
        source: null
    };

    if (plan.mainFile && fs.existsSync(plan.mainFile)) {

        const mainSource = fs.readFileSync(
            plan.mainFile,
            'utf8'
        );

        mainResult = ensurePathRouterInMain(
            mainSource,
            {
                routerImportPath: plan.importFromMain,
                signupEnabled: plan.signupEnabled
            }
        );

        if (mainResult.instructions) {
            instructions.push(
                ...mainResult.instructions
            );
        }

        if (!mainResult.complete) {
            incomplete = true;
        }

        if (mainResult.changed) {
            changes.push(plan.mainFile);

            if (apply) {
                fs.writeFileSync(
                    plan.mainFile,
                    mainResult.source,
                    'utf8'
                );
            }
        }

    } else {
        incomplete = true;
        instructions.push(
            'Could not detect main entry to wrap AiBitAuthPathRouter.'
        );
    }

    let appResult = {
        changed: false,
        source: null
    };

    if (plan.appFile && fs.existsSync(plan.appFile)) {

        const appSource = fs.readFileSync(
            plan.appFile,
            'utf8'
        );

        // Prefer not mutating complex App components. Only remove
        // unused CLI-generated Login/Register imports.
        appResult = removeUnusedAuthComponentImports(
            appSource
        );

        if (appResult.changed) {
            changes.push(plan.appFile);
            notes.push(
                'Removed unused authentication imports from App.'
            );

            if (apply) {
                fs.writeFileSync(
                    plan.appFile,
                    appResult.source,
                    'utf8'
                );
            }
        }
    }

    const routed =
        Boolean(plan.mainFile) &&
        mainResult.complete &&
        (
            /AiBitAuthPathRouter/.test(
                mainResult.source ||
                (
                    plan.mainFile &&
                    fs.existsSync(plan.mainFile)
                        ? fs.readFileSync(
                            plan.mainFile,
                            'utf8'
                        )
                        : ''
                )
            ) ||
            !apply && mainResult.complete
        );

    if (!routed) {
        incomplete = true;
    }

    return {
        complete: !incomplete,
        applied: apply && changes.length > 0,
        status: incomplete
            ? 'incomplete'
            : (
                changes.length
                    ? (apply ? 'integrated' : 'planned')
                    : 'already-integrated'
            ),
        changes,
        notes,
        instructions,
        routerFile: plan.routerFile,
        mainResult,
        appResult
    };
}

module.exports = {
    insertAfterLastImport,
    buildAuthPathRouterSource,
    ensurePathRouterInMain,
    removeUnusedAuthComponentImports,
    planViteAuthPathRouting,
    applyViteAuthPathRouting
};
