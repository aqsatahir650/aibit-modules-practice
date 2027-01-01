const fs = require('node:fs');
const path = require('node:path');

const LOCAL_HOSTS = new Set([
    'localhost',
    '127.0.0.1',
    '0.0.0.0',
    '::1',
    '[::1]'
]);

const FRAMEWORK_DEFAULT_PORTS = {
    'vite-react': 5173,
    vite: 5173,
    'nextjs-app': 3000,
    'nextjs-pages': 3000,
    next: 3000
};

function readText(file) {
    try {
        return fs.readFileSync(file, 'utf8');
    } catch {
        return null;
    }
}

function readJson(file) {
    const text = readText(file);
    if (!text) {
        return null;
    }

    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function parseEnvContent(content) {
    const values = {};

    if (!content) {
        return values;
    }

    for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();

        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }

        const match = trimmed.match(
            /^(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/
        );

        if (!match) {
            continue;
        }

        let value = match[2].trim();

        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }

        values[match[1]] = value;
    }

    return values;
}

function normalizeOriginUrl(value) {
    if (!value || typeof value !== 'string') {
        return null;
    }

    const trimmed = value.trim();

    if (!trimmed || trimmed === '*') {
        return null;
    }

    try {
        const parsed = new URL(trimmed);

        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }

        // Drop path/query/hash — application origin is scheme+host+port.
        return parsed.origin;
    } catch {
        return null;
    }
}

function isLocalDevOrigin(url) {
    const origin = normalizeOriginUrl(url);

    if (!origin) {
        return false;
    }

    try {
        return LOCAL_HOSTS.has(new URL(origin).hostname);
    } catch {
        return false;
    }
}

function isWildcardOriginList(values) {
    return (values || []).some(
        value => String(value || '').trim() === '*'
    );
}

function splitOriginList(raw) {
    if (!raw || typeof raw !== 'string') {
        return [];
    }

    return raw
        .split(',')
        .map(part => part.trim())
        .filter(Boolean);
}

function uniqueOrigins(values) {
    const seen = new Set();
    const result = [];

    for (const value of values || []) {
        const origin = normalizeOriginUrl(value);

        if (!origin || seen.has(origin)) {
            continue;
        }

        seen.add(origin);
        result.push(origin);
    }

    return result;
}

function extractPortFromScripts(scripts = {}) {
    const ports = [];

    for (const value of Object.values(scripts)) {
        if (typeof value !== 'string') {
            continue;
        }

        const patterns = [
            /(?:^|[\s=])(?:--port|-p)\s+(\d{2,5})\b/i,
            /(?:^|[\s=])(?:--port|-p)=(\d{2,5})\b/i,
            /\bPORT\s*=\s*(\d{2,5})\b/,
            /\bport\s*=\s*(\d{2,5})\b/
        ];

        for (const pattern of patterns) {
            const match = value.match(pattern);

            if (match) {
                ports.push(Number(match[1]));
            }
        }
    }

    return ports;
}

function extractViteServerConfig(source) {
    if (!source) {
        return {};
    }

    const portMatch = source.match(
        /server\s*:\s*\{[\s\S]*?\bport\s*:\s*(\d{2,5})\b/
    );
    const hostMatch = source.match(
        /server\s*:\s*\{[\s\S]*?\bhost\s*:\s*['"]([^'"]+)['"]/
    );
    const httpsMatch = source.match(
        /server\s*:\s*\{[\s\S]*?\bhttps\s*:\s*(true|\{)/
    );

    return {
        port: portMatch ? Number(portMatch[1]) : null,
        host: hostMatch ? hostMatch[1] : null,
        https: Boolean(httpsMatch)
    };
}

function resolvePublicHost(host) {
    if (!host || host === true || host === 'true') {
        return 'localhost';
    }

    const normalized = String(host).trim();

    if (
        !normalized ||
        normalized === '0.0.0.0' ||
        normalized === '::' ||
        normalized === '::1'
    ) {
        return 'localhost';
    }

    return normalized;
}

function buildOrigin({
    protocol = 'http',
    host = 'localhost',
    port
}) {
    const publicHost = resolvePublicHost(host);
    const portNumber = Number(port);

    if (
        !Number.isInteger(portNumber) ||
        portNumber < 1 ||
        portNumber > 65535
    ) {
        return null;
    }

    const defaultPort =
        protocol === 'https' ? 443 : 80;

    if (portNumber === defaultPort) {
        return `${protocol}://${publicHost}`;
    }

    return `${protocol}://${publicHost}:${portNumber}`;
}

function detectFrameworkHint(frontendDir, explicitFramework) {
    if (explicitFramework) {
        return explicitFramework;
    }

    const pkg = readJson(path.join(frontendDir, 'package.json'));

    if (!pkg) {
        return null;
    }

    const has = name =>
        Boolean(
            pkg.dependencies?.[name] ||
            pkg.devDependencies?.[name]
        );

    if (has('next')) {
        return 'next';
    }

    if (has('vite')) {
        return 'vite';
    }

    return null;
}

function collectFrontendUrlCandidates(frontendDir, options = {}) {
    const candidates = [];
    const framework = detectFrameworkHint(
        frontendDir,
        options.framework
    );

    const pushCandidate = (url, source, confidence = 'medium') => {
        const origin = normalizeOriginUrl(url);

        if (!origin) {
            return;
        }

        candidates.push({
            url: origin,
            source,
            confidence,
            framework
        });
    };

    if (options.explicitUrl) {
        pushCandidate(options.explicitUrl, 'explicit', 'high');
    }

    const configUrl =
        options.projectConfig?.frontend?.url ||
        options.projectConfig?.frontend?.appUrl ||
        options.projectConfig?.appUrl;

    if (configUrl) {
        pushCandidate(configUrl, 'aibit.json', 'high');
    }

    const configPort = options.projectConfig?.frontend?.port;

    if (
        Number.isInteger(configPort) &&
        configPort >= 1 &&
        configPort <= 65535
    ) {
        pushCandidate(
            buildOrigin({ port: configPort }),
            'aibit.json port',
            'high'
        );
    }

    const frontendEnv = parseEnvContent(
        readText(path.join(frontendDir, '.env')) ||
        readText(path.join(frontendDir, '.env.local'))
    );

    for (const key of [
        'APP_URL',
        'CLIENT_URL',
        'VITE_APP_URL',
        'NEXT_PUBLIC_APP_URL',
        'VITE_AUTH_APP_URL',
        'NEXT_PUBLIC_SITE_URL'
    ]) {
        if (frontendEnv[key]) {
            pushCandidate(
                frontendEnv[key],
                `frontend env ${key}`,
                'high'
            );
        }
    }

    const envPort = frontendEnv.PORT || frontendEnv.VITE_PORT;

    if (envPort && /^\d{2,5}$/.test(envPort)) {
        pushCandidate(
            buildOrigin({ port: Number(envPort) }),
            'frontend env PORT',
            'high'
        );
    }

    const pkg = readJson(path.join(frontendDir, 'package.json')) || {};
    const scriptPorts = extractPortFromScripts(pkg.scripts || {});

    for (const port of scriptPorts) {
        pushCandidate(
            buildOrigin({ port }),
            'package.json scripts',
            'medium'
        );
    }

    for (const name of [
        'vite.config.js',
        'vite.config.ts',
        'vite.config.mjs',
        'vite.config.cjs'
    ]) {
        const viteSource = readText(path.join(frontendDir, name));

        if (!viteSource) {
            continue;
        }

        const server = extractViteServerConfig(viteSource);
        const port = server.port || FRAMEWORK_DEFAULT_PORTS.vite;
        const protocol = server.https ? 'https' : 'http';

        pushCandidate(
            buildOrigin({
                protocol,
                host: server.host || 'localhost',
                port
            }),
            name,
            server.port ? 'high' : 'medium'
        );
    }

    if (framework === 'next' || framework === 'nextjs-app' || framework === 'nextjs-pages') {
        pushCandidate(
            buildOrigin({ port: FRAMEWORK_DEFAULT_PORTS.next }),
            'next default',
            scriptPorts.length || envPort ? 'low' : 'medium'
        );
    } else if (framework === 'vite' || framework === 'vite-react') {
        // Prefer vite.config-derived candidates; fall back to Vite default.
        if (!candidates.some(item => item.source.startsWith('vite.config'))) {
            pushCandidate(
                buildOrigin({ port: FRAMEWORK_DEFAULT_PORTS.vite }),
                'vite default',
                'medium'
            );
        }
    } else if (!candidates.length) {
        pushCandidate(
            buildOrigin({ port: 3000 }),
            'generic default',
            'low'
        );
    }

    // Deduplicate while preserving order (highest confidence preference later).
    const byUrl = new Map();

    for (const candidate of candidates) {
        const existing = byUrl.get(candidate.url);

        if (!existing) {
            byUrl.set(candidate.url, candidate);
            continue;
        }

        const rank = { high: 3, medium: 2, low: 1 };
        if ((rank[candidate.confidence] || 0) > (rank[existing.confidence] || 0)) {
            byUrl.set(candidate.url, candidate);
        }
    }

    return [...byUrl.values()];
}

function choosePreferredCandidate(candidates) {
    if (!candidates.length) {
        return null;
    }

    const rank = { high: 3, medium: 2, low: 1 };

    return [...candidates].sort((left, right) => {
        const confidenceDiff =
            (rank[right.confidence] || 0) -
            (rank[left.confidence] || 0);

        if (confidenceDiff !== 0) {
            return confidenceDiff;
        }

        return 0;
    })[0];
}

function readExistingOriginConfig(backendDir) {
    const envFile = path.join(backendDir, '.env');
    const values = parseEnvContent(readText(envFile));

    const appUrl =
        normalizeOriginUrl(values.APP_URL) ||
        normalizeOriginUrl(values.CLIENT_URL);

    const corsOrigins = uniqueOrigins([
        ...splitOriginList(values.CORS_ORIGINS),
        values.APP_URL,
        values.CLIENT_URL
    ]);

    return {
        envFile,
        values,
        appUrl,
        corsOrigins,
        hasWildcard: isWildcardOriginList(
            splitOriginList(values.CORS_ORIGINS)
        ),
        declaredAppUrl: Object.prototype.hasOwnProperty.call(
            values,
            'APP_URL'
        ),
        declaredCorsOrigins: Object.prototype.hasOwnProperty.call(
            values,
            'CORS_ORIGINS'
        ),
        declaredClientUrl: Object.prototype.hasOwnProperty.call(
            values,
            'CLIENT_URL'
        )
    };
}

/**
 * Resolve the public application origin used for CSRF, OAuth callbacks,
 * and related trusted-origin configuration.
 *
 * Generic helper — reusable by auth-advanced, booking, and future modules.
 */
function resolveApplicationOriginConfig(options = {}) {
    const frontendDir = options.frontendDir;
    const backendDir = options.backendDir;
    const explicitUrl = options.appUrl || options.frontendUrl || options.clientUrl;

    if (!frontendDir && !explicitUrl && !backendDir) {
        return {
            status: 'missing',
            appUrl: null,
            corsOrigins: [],
            action: 'none',
            reason: 'No frontend directory or explicit application URL provided.',
            candidates: []
        };
    }

    const existing = backendDir
        ? readExistingOriginConfig(backendDir)
        : {
            envFile: null,
            values: {},
            appUrl: null,
            corsOrigins: [],
            hasWildcard: false,
            declaredAppUrl: false,
            declaredCorsOrigins: false,
            declaredClientUrl: false
        };

    const candidates = frontendDir
        ? collectFrontendUrlCandidates(frontendDir, {
            framework: options.framework,
            explicitUrl,
            projectConfig: options.projectConfig
        })
        : explicitUrl
            ? [{
                url: normalizeOriginUrl(explicitUrl),
                source: 'explicit',
                confidence: 'high'
            }].filter(item => item.url)
            : [];

    const preferred = choosePreferredCandidate(candidates);
    const detectedUrl = preferred?.url || null;

    // Explicit always wins when valid.
    if (explicitUrl) {
        const normalized = normalizeOriginUrl(explicitUrl);

        if (!normalized) {
            return {
                status: 'invalid',
                appUrl: existing.appUrl,
                corsOrigins: existing.corsOrigins,
                action: 'none',
                reason: 'Explicit application URL is invalid or uses a wildcard.',
                candidates,
                existing
            };
        }

        const corsOrigins = uniqueOrigins([
            normalized,
            ...existing.corsOrigins.filter(origin => origin !== '*')
        ]);

        const needsWrite =
            existing.appUrl !== normalized ||
            existing.hasWildcard ||
            !existing.declaredAppUrl ||
            !existing.declaredCorsOrigins ||
            corsOrigins.join(',') !== existing.corsOrigins.join(',');

        return {
            status: 'resolved',
            appUrl: normalized,
            corsOrigins,
            action: needsWrite
                ? (existing.declaredAppUrl ? 'repair' : 'write')
                : 'preserve',
            reason: 'Using explicit application URL.',
            source: 'explicit',
            candidates,
            existing
        };
    }

    // Preserve production / explicitly configured non-local origins.
    if (
        existing.appUrl &&
        !isLocalDevOrigin(existing.appUrl)
    ) {
        const corsOrigins = uniqueOrigins([
            existing.appUrl,
            ...existing.corsOrigins.filter(origin => origin !== '*')
        ]);

        const needsCors =
            !existing.declaredCorsOrigins ||
            existing.hasWildcard;

        return {
            status: 'resolved',
            appUrl: existing.appUrl,
            corsOrigins,
            action: needsCors ? 'repair' : 'preserve',
            reason: 'Preserving existing non-local APP_URL / CLIENT_URL.',
            source: 'existing-env',
            candidates,
            existing
        };
    }

    if (!detectedUrl) {
        if (existing.appUrl && !existing.hasWildcard) {
            return {
                status: 'resolved',
                appUrl: existing.appUrl,
                corsOrigins: uniqueOrigins([
                    existing.appUrl,
                    ...existing.corsOrigins
                ]),
                action: existing.declaredCorsOrigins
                    ? 'preserve'
                    : 'repair',
                reason: 'Using existing application URL; frontend URL was not detected.',
                source: 'existing-env',
                candidates,
                existing
            };
        }

        return {
            status: 'missing',
            appUrl: null,
            corsOrigins: [],
            action: 'none',
            reason: 'Could not detect a frontend application URL.',
            candidates,
            existing
        };
    }

    const highConfidence = candidates.filter(
        item => item.confidence === 'high'
    );
    const distinctHigh = uniqueOrigins(
        highConfidence.map(item => item.url)
    );

    if (distinctHigh.length > 1 && !existing.appUrl) {
        return {
            status: 'ambiguous',
            appUrl: null,
            corsOrigins: [],
            action: 'none',
            reason:
                'Multiple high-confidence frontend URLs were detected. ' +
                'Pass an explicit application URL to continue.',
            candidates,
            existing
        };
    }

    const corsOrigins = uniqueOrigins([
        detectedUrl,
        ...(existing.corsOrigins || []).filter(origin => origin !== '*')
    ]);

    if (!existing.appUrl || existing.hasWildcard) {
        return {
            status: 'resolved',
            appUrl: detectedUrl,
            corsOrigins,
            action: 'write',
            reason: existing.hasWildcard
                ? 'Replacing invalid wildcard trusted origins with detected frontend URL.'
                : 'Writing detected frontend application URL.',
            source: preferred.source,
            candidates,
            existing
        };
    }

    // Existing local APP_URL that disagrees with detected frontend.
    if (
        isLocalDevOrigin(existing.appUrl) &&
        existing.appUrl !== detectedUrl &&
        (preferred.confidence === 'high' || preferred.confidence === 'medium')
    ) {
        return {
            status: 'resolved',
            appUrl: detectedUrl,
            corsOrigins,
            action: 'repair',
            reason:
                `Existing APP_URL (${existing.appUrl}) does not match ` +
                `detected frontend URL (${detectedUrl}).`,
            source: preferred.source,
            candidates,
            existing
        };
    }

    const needsCorsRepair =
        !existing.declaredCorsOrigins ||
        existing.hasWildcard ||
        !existing.corsOrigins.includes(existing.appUrl);

    return {
        status: 'resolved',
        appUrl: existing.appUrl,
        corsOrigins: uniqueOrigins([
            existing.appUrl,
            ...corsOrigins
        ]),
        action: needsCorsRepair ? 'repair' : 'preserve',
        reason: 'Existing application URL matches the detected frontend origin.',
        source: 'existing-env',
        candidates,
        existing
    };
}

function formatCorsOriginsEnv(origins) {
    return uniqueOrigins(origins).join(',');
}

function ensureApplicationOriginEnv(options = {}) {
    const resolved = resolveApplicationOriginConfig(options);
    const apply = options.apply !== false;

    if (
        resolved.status !== 'resolved' ||
        resolved.action === 'preserve' ||
        resolved.action === 'none'
    ) {
        return {
            ...resolved,
            changed: false,
            written: []
        };
    }

    if (!options.backendDir) {
        return {
            ...resolved,
            changed: false,
            written: [],
            reason: `${resolved.reason} (no backend directory to update)`
        };
    }

    const {
        replaceEnvValue,
        parseEnv
    } = require('./environment');

    const envFile = path.join(options.backendDir, '.env');
    const exampleFile = path.join(options.backendDir, '.env.example');
    const written = [];

    if (!apply) {
        return {
            ...resolved,
            changed: true,
            written: [],
            planned: ['APP_URL', 'CORS_ORIGINS']
        };
    }

    replaceEnvValue(envFile, 'APP_URL', resolved.appUrl);
    written.push('APP_URL');

    const corsValue = formatCorsOriginsEnv(resolved.corsOrigins);
    replaceEnvValue(envFile, 'CORS_ORIGINS', corsValue);
    written.push('CORS_ORIGINS');

    // Document keys in .env.example without overwriting operator notes.
    const example = readText(exampleFile) || '';
    const exampleLines = [];

    if (!/^[\t ]*(?:export\s+)?APP_URL\s*=/m.test(example)) {
        exampleLines.push('APP_URL=');
    }

    if (!/^[\t ]*(?:export\s+)?CORS_ORIGINS\s*=/m.test(example)) {
        exampleLines.push('CORS_ORIGINS=');
    }

    if (exampleLines.length) {
        const block =
            (example.endsWith('\n') || !example ? '' : '\n') +
            '\n# AiBit application origin\n' +
            exampleLines.join('\n') +
            '\n';

        if (!example) {
            fs.writeFileSync(exampleFile, block.trimStart(), 'utf8');
        } else {
            fs.appendFileSync(exampleFile, block, 'utf8');
        }
    }

    // Re-read to confirm.
    const nextValues = parseEnv(readText(envFile));

    return {
        ...resolved,
        changed: true,
        written,
        appUrl: normalizeOriginUrl(nextValues.APP_URL) || resolved.appUrl,
        corsOrigins: uniqueOrigins([
            ...splitOriginList(nextValues.CORS_ORIGINS),
            nextValues.APP_URL
        ])
    };
}

module.exports = {
    LOCAL_HOSTS,
    FRAMEWORK_DEFAULT_PORTS,
    normalizeOriginUrl,
    isLocalDevOrigin,
    uniqueOrigins,
    splitOriginList,
    collectFrontendUrlCandidates,
    resolveApplicationOriginConfig,
    ensureApplicationOriginEnv,
    formatCorsOriginsEnv,
    buildOrigin,
    detectFrameworkHint
};
