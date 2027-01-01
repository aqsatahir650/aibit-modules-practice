#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const RELEASES = path.join(ROOT, 'releases');

const PACKAGES = [
    {
        directory: 'packages/core-node',
        name: '@aqsatahir650/practice-core-node'
    },
    {
        directory: 'packages/core-react',
        name: '@aqsatahir650/practice-core-react'
    },
    {
        directory: 'packages/module-registry',
        name: '@aqsatahir650/practice-module-registry'
    },
    {
        directory: 'packages/module-cli',
        name: '@aqsatahir650/practice-module-cli',
        dependsOn: [
            '@aqsatahir650/practice-module-registry'
        ]
    },
    {
        directory: 'packages/salon-web',
        name: '@aqsatahir650/practice-salon-web'
    },
    {
        directory: 'packages/salon-admin',
        name: '@aqsatahir650/practice-salon-admin'
    },
    {
        directory: 'packages/salon-server',
        name: '@aqsatahir650/practice-salon-server'
    }
];

const REGISTRY = 'https://npm.pkg.github.com';

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function resolveNpmInvocation(args) {

    const candidates = [
        process.env.npm_execpath,
        path.join(
            path.dirname(process.execPath),
            'node_modules/npm/bin/npm-cli.js'
        )
    ].filter(Boolean);

    const npmCli = candidates.find(file =>
        fs.existsSync(file) &&
        /npm-cli\.js$/i.test(file)
    );

    if (npmCli) {
        return {
            command: process.execPath,
            args: [npmCli, ...args]
        };
    }

    if (process.platform === 'win32') {
        throw new Error(
            'Run release:status through npm'
        );
    }

    return { command: 'npm', args };
}

function runNpm(args, cwd = ROOT) {

    const invocation = resolveNpmInvocation(args);

    try {
        const stdout = execFileSync(
            invocation.command,
            invocation.args,
            {
                cwd,
                encoding: 'utf8',
                stdio: ['ignore', 'pipe', 'pipe'],
                windowsHide: true
            }
        );

        return { ok: true, stdout: stdout || '' };
    } catch (error) {
        return {
            ok: false,
            stdout: error.stdout?.toString?.() || '',
            stderr: error.stderr?.toString?.() || '',
            error
        };
    }
}

function hashBuffer(buffer) {
    return crypto
        .createHash('sha256')
        .update(buffer)
        .digest('hex');
}

function listPublishableFiles(packageDir, filesField) {

    const roots = Array.isArray(filesField) && filesField.length
        ? filesField
        : ['.'];

    const collected = [];

    function walk(absolute, relative) {

        const stat = fs.lstatSync(absolute);

        if (stat.isSymbolicLink()) {
            return;
        }

        if (stat.isDirectory()) {

            if (
                relative.includes('node_modules') ||
                relative.includes('.git')
            ) {
                return;
            }

            for (const childName of fs.readdirSync(absolute)
                .sort((a, b) => a.localeCompare(b))
            ) {
                walk(
                    path.join(absolute, childName),
                    relative
                        ? `${relative}/${childName}`
                        : childName
                );
            }

            return;
        }

        if (!stat.isFile()) {
            return;
        }

        collected.push({
            path: relative.replace(/\\/g, '/'),
            sha256: hashBuffer(
                fs.readFileSync(absolute)
            )
        });
    }

    for (const root of roots) {

        const absolute = path.join(packageDir, root);

        if (!fs.existsSync(absolute)) {
            continue;
        }

        const stat = fs.lstatSync(absolute);

        if (stat.isFile()) {
            collected.push({
                path: root.replace(/\\/g, '/'),
                sha256: hashBuffer(
                    fs.readFileSync(absolute)
                )
            });
            continue;
        }

        walk(absolute, root === '.' ? '' : root);
    }

    // Always include package.json
    const pkgFile = path.join(packageDir, 'package.json');

    if (fs.existsSync(pkgFile) &&
        !collected.some(item => item.path === 'package.json')
    ) {
        collected.push({
            path: 'package.json',
            sha256: hashBuffer(fs.readFileSync(pkgFile))
        });
    }

    return collected.sort((a, b) =>
        a.path.localeCompare(b.path)
    );
}

function contentFingerprint(files) {
    return hashBuffer(
        Buffer.from(
            files.map(item =>
                `${item.path}:${item.sha256}`
            ).join('\n'),
            'utf8'
        )
    );
}

function artifactName(pkgName, version) {
    return `${pkgName.replace('@', '').replace('/', '-')}-${version}.tgz`;
}

function parseNpmJson(stdout) {
    try {
        return JSON.parse(stdout || 'null');
    } catch {
        return undefined;
    }
}

function inspectPublished(name, version) {

    const versionsResult = runNpm([
        'view',
        name,
        'versions',
        '--json',
        `--registry=${REGISTRY}`
    ]);

    let versions = [];

    if (versionsResult.ok) {
        const parsed = parseNpmJson(versionsResult.stdout);

        if (Array.isArray(parsed)) {
            versions = parsed;
        } else if (typeof parsed === 'string') {
            versions = [parsed];
        }
    }

    // GitHub Packages sometimes returns an empty versions list even when
    // a concrete version exists. Probe the exact version as a fallback so
    // we never recommend republishing an already-published artifact.
    let versionPublished = versions.includes(version);

    if (!versionPublished) {
        const probe = runNpm([
            'view',
            `${name}@${version}`,
            'version',
            '--json',
            `--registry=${REGISTRY}`
        ]);

        if (probe.ok) {
            const probed = parseNpmJson(probe.stdout);
            versionPublished =
                probed === version ||
                String(probe.stdout || '').trim().replace(/^"|"$/g, '') ===
                    version;

            if (versionPublished && !versions.includes(version)) {
                versions = [...versions, version];
            }
        } else if (!versionsResult.ok && versions.length === 0) {
            const lookupError = [
                versionsResult.stderr,
                probe.stderr,
                versionsResult.stdout
            ].filter(Boolean).join('\n');
            const missingPackage = /\bE404\b/.test(lookupError);

            if (!missingPackage) {
                return {
                    status: 'registry-unknown',
                    versions: [],
                    versionPublished: null,
                    error: lookupError || 'npm view failed'
                };
            }
        }
    }

    if (!versionPublished) {
        return {
            status: 'not-published',
            versions,
            versionPublished: false,
            error: null
        };
    }

    const distResult = runNpm([
        'view',
        `${name}@${version}`,
        'dist.shasum',
        '--json',
        `--registry=${REGISTRY}`
    ]);

    if (!distResult.ok) {
        return {
            status: 'registry-unknown',
            versions,
            versionPublished: true,
            error:
                distResult.stderr ||
                'Could not read published dist metadata'
        };
    }

    let shasum = parseNpmJson(distResult.stdout);

    if (typeof shasum !== 'string') {
        shasum = String(distResult.stdout || '').trim();
    }

    return {
        status: 'published',
        versions,
        versionPublished: true,
        shasum:
            typeof shasum === 'string' && shasum.length > 0
                ? shasum
                : null,
        error: null
    };
}

function inspectPackage(entry) {

    const directory = path.join(ROOT, entry.directory);
    const pkg = readJson(
        path.join(directory, 'package.json')
    );

    const files = listPublishableFiles(
        directory,
        pkg.files
    );

    const fingerprint = contentFingerprint(files);
    const artifact = artifactName(
        pkg.name,
        pkg.version
    );
    const artifactPath = path.join(RELEASES, artifact);
    const artifactExists = fs.existsSync(artifactPath);
    const artifactSha = artifactExists
        ? hashBuffer(fs.readFileSync(artifactPath))
        : null;

    const published = inspectPublished(
        pkg.name,
        pkg.version
    );

    let artifactMatchesContents = null;

    if (artifactExists) {
        // Re-pack to a disposable directory and compare bytes.
        try {
            const tmp = fs.mkdtempSync(
                path.join(require('node:os').tmpdir(), 'aibit-rel-')
            );
            const packed = runNpm(
                ['pack', '--pack-destination', tmp],
                directory
            );
            const freshName = (packed.stdout || '')
                .trim()
                .split(/\r?\n/)
                .filter(Boolean)
                .pop();
            const freshPath = freshName
                ? path.join(tmp, path.basename(freshName))
                : null;

            if (freshPath && fs.existsSync(freshPath)) {
                artifactMatchesContents =
                    hashBuffer(fs.readFileSync(freshPath)) ===
                    artifactSha;
            }

            fs.rmSync(tmp, { recursive: true, force: true });
        } catch {
            artifactMatchesContents = null;
        }
    }

    const requiredInternal = (entry.dependsOn || []).map(
        depName => {
            const depEntry = PACKAGES.find(
                item => item.name === depName
            );
            if (!depEntry) {
                return {
                    name: depName,
                    available: false,
                    reason: 'unknown-workspace-package'
                };
            }
            const depPkg = readJson(
                path.join(
                    ROOT,
                    depEntry.directory,
                    'package.json'
                )
            );
            const depPublished = inspectPublished(
                depPkg.name,
                depPkg.version
            );
            const depArtifact = path.join(
                RELEASES,
                artifactName(depPkg.name, depPkg.version)
            );
            const readyLocally =
                fs.existsSync(depArtifact) ||
                depPublished.versionPublished === true;
            return {
                name: depName,
                version: depPkg.version,
                published: depPublished.versionPublished,
                registryStatus: depPublished.status,
                artifactExists: fs.existsSync(depArtifact),
                available:
                    readyLocally ||
                    depPublished.status === 'registry-unknown',
                reason:
                    readyLocally
                        ? null
                        : depPublished.status ===
                            'registry-unknown'
                            ? 'registry-unknown'
                            : 'unpublished-dependency'
            };
        }
    );

    let readiness = 'unknown';
    let bumpRequired = false;
    let blockers = [];

    if (published.status === 'registry-unknown') {
        readiness = 'registry-unknown';
        blockers.push(
            published.error ||
            'Registry authentication or connectivity failed'
        );
    } else if (published.versionPublished) {

        // Compare local artifact shasum to published when available.
        if (
            artifactExists &&
            published.shasum &&
            crypto
                .createHash('sha1')
                .update(fs.readFileSync(artifactPath))
                .digest('hex') !== published.shasum
        ) {
            readiness = 'published-but-local-differs';
            bumpRequired = true;
            blockers.push(
                'Published version exists with different artifact contents'
            );
        } else if (
            artifactExists &&
            artifactMatchesContents === false
        ) {
            readiness = 'published-but-locally-modified';
            bumpRequired = true;
            blockers.push(
                'Local package contents differ from prepared artifact'
            );
        } else if (!artifactExists) {
            readiness = 'unchanged-published';
        } else {
            readiness = 'unchanged-published';
        }
    } else if (
        artifactExists &&
        artifactMatchesContents === false
    ) {
        readiness = 'prepared-but-stale';
        blockers.push(
            'Prepared artifact does not match current package contents'
        );
    } else if (artifactExists) {
        readiness = 'prepared-unpublished';
    } else {
        readiness = 'versioned-unprepared';
    }

    for (const dep of requiredInternal) {
        if (
            dep.reason === 'unpublished-dependency' &&
            published.versionPublished !== true
        ) {
            blockers.push(
                `Blocked by unpublished dependency ${dep.name}@${dep.version}`
            );
            if (readiness === 'prepared-unpublished') {
                readiness = 'blocked-by-unpublished-deps';
            }
        }
    }

    return {
        name: pkg.name,
        directory: entry.directory,
        localVersion: pkg.version,
        publishedVersions: published.versions,
        versionPublished: published.versionPublished,
        registryStatus: published.status,
        fingerprint,
        contentsChanged:
            artifactExists
                ? artifactMatchesContents === false
                : null,
        artifact,
        artifactExists,
        artifactMatchesContents,
        artifactSha256: artifactSha,
        publishedShasum: published.shasum,
        bumpRequired,
        readiness,
        blockers,
        requiredInternal,
        unavailableInternal: requiredInternal.filter(
            item => item.reason === 'unpublished-dependency'
        ),
        dependsOn: entry.dependsOn || [],
        publishCommand:
            `npm publish ./releases/${artifact} --tag preview --registry=${REGISTRY}`
    };
}

function publicationOrder(rows) {

    const byName = new Map(
        rows.map(row => [row.name, row])
    );

    const ordered = [];
    const visiting = new Set();
    const visited = new Set();

    function visit(name) {

        if (visited.has(name) || !byName.has(name)) {
            return;
        }

        if (visiting.has(name)) {
            throw new Error(
                `Circular package dependency: ${name}`
            );
        }

        visiting.add(name);

        for (const dep of byName.get(name).dependsOn) {
            visit(dep);
        }

        visiting.delete(name);
        visited.add(name);
        ordered.push(byName.get(name));
    }

    for (const row of rows) {
        visit(row.name);
    }

    return ordered;
}

function main() {

    const {
        validateCliRegistryPin
    } = require('./validate-cli-registry-pin.cjs');

    try {
        const pin = validateCliRegistryPin();
        console.log(
            `\nCLI registry pin ${pin.pin} matches registry ${pin.registryPackage}`
        );
    } catch (error) {
        console.error(`\n${error.message}`);
        process.exitCode = 1;
        return;
    }

    const rows = PACKAGES.map(inspectPackage);
    const ordered = publicationOrder(rows);

    console.log('\nAiBit release status\n');

    for (const row of ordered) {

        console.log(`${row.name}@${row.localVersion}`);
        console.log(`  readiness: ${row.readiness}`);
        console.log(
            `  published version present: ` +
            `${row.versionPublished === true
                ? 'yes'
                : row.versionPublished === false
                    ? 'no'
                    : 'unknown'}`
        );
        console.log(
            `  artifact: ${row.artifactExists ? row.artifact : '(none)'}`
        );
        if (row.artifactMatchesContents != null) {
            console.log(
                `  artifact matches contents: ` +
                `${row.artifactMatchesContents ? 'yes' : 'no'}`
            );
        }
        if (row.artifactSha256) {
            console.log(
                `  artifact sha256: ${row.artifactSha256}`
            );
        }
        if (row.bumpRequired) {
            console.log('  version bump required: yes');
        }
        if (row.requiredInternal?.length) {
            console.log(
                `  required internal deps: ` +
                row.requiredInternal
                    .map(item =>
                        `${item.name}@${item.version}` +
                        (item.reason ? ` (${item.reason})` : '')
                    )
                    .join(', ')
            );
        }
        for (const blocker of row.blockers) {
            console.log(`  blocker: ${blocker}`);
        }
        console.log('');
    }

    const pending = ordered.filter(row =>
        row.readiness === 'prepared-unpublished' ||
        row.readiness === 'versioned-unprepared' ||
        row.readiness === 'blocked-by-unpublished-deps'
    );

    if (pending.length) {
        console.log('Suggested publication order:\n');
        let index = 1;
        for (const row of pending) {
            console.log(`${index}. ${row.publishCommand}`);
            index += 1;
        }
        console.log('');
    } else {
        console.log(
            'No pending publications detected from local artifacts.\n'
        );
    }

    const blocked = ordered.filter(row =>
        row.blockers.length > 0
    );

    if (blocked.length) {
        process.exitCode = 1;
    }
}

module.exports = {
    PACKAGES,
    inspectPublished,
    inspectPackage,
    publicationOrder,
    contentFingerprint,
    listPublishableFiles,
    artifactName,
    main
};

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(
            'release:status failed:',
            error.message
        );
        process.exitCode = 1;
    }
}
