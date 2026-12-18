const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
    parseNpmConflict,
    classifyResolutionAction,
    createPlanId,
    formatResolutionSummary
} = require('../../packages/module-cli/src/dependency-conflict');

const {
    analyzeInstallFailure,
    applyPackageJsonChanges,
    backupManifests,
    restoreManifests,
    createResolutionPlan,
    installWithConflictResolution,
    clearMetadataCache,
    chooseCandidateVersion,
    detectPackageEnvironment
} = require('../../packages/module-cli/src/dependency-resolution');

const {
    mergePackageRequirements
} = require('../../packages/module-cli/src/multi-module-planner');

const {
    withRegistry
} = require('../../packages/module-cli/src/registry-provider');

const ROOT = path.resolve(__dirname, '..', '..');

const ESLINT_ERESOLVE = `
npm error code ERESOLVE
npm error ERESOLVE could not resolve
npm error
npm error While resolving: eslint-plugin-import@2.32.0
npm error Found: eslint@10.17.0
npm error node_modules/eslint
npm error   dev eslint@"10.17.0" from the root project
npm error   peer eslint@"^2 || ^3 || ^4 || ^5 || ^6 || ^7.2.0 || ^8 || ^9" from eslint-plugin-import@2.32.0
npm error
npm error Could not resolve dependency:
npm error peer eslint@"^2 || ^3 || ^4 || ^5 || ^6 || ^7.2.0 || ^8 || ^9" from eslint-plugin-import@2.32.0
npm error node_modules/eslint-plugin-import
npm error   eslint-plugin-import@"2.32.0" from the root project
npm error
npm error Conflicting peer dependency: eslint@9.39.5
npm error node_modules/eslint
npm error   peer eslint@"^2 || ^3 || ^4 || ^5 || ^6 || ^7.2.0 || ^8 || ^9" from eslint-plugin-import@2.32.0
npm error
npm error Fix the upstream dependency conflict, or retry
npm error this command with --force or --legacy-peer-deps
`;

function makeTempProject(packageJson) {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-deps-')
    );

    fs.writeFileSync(
        path.join(root, 'package.json'),
        JSON.stringify(packageJson, null, 2) + '\n'
    );

    return root;
}

test('parseNpmConflict extracts ESLint peer conflict details', () => {

    const conflict = parseNpmConflict(ESLINT_ERESOLVE);

    assert.equal(conflict.code, 'ERESOLVE');
    assert.equal(conflict.packageName, 'eslint');
    assert.equal(conflict.installedVersion, '10.17.0');
    assert.equal(conflict.candidateVersion, '9.39.5');
    assert.match(
        conflict.peerRange,
        /9/
    );
    assert.equal(
        conflict.requiredBy.name,
        'eslint-plugin-import'
    );
});

test('classifyResolutionAction requires approval for downgrades', () => {

    const result = classifyResolutionAction({
        name: 'eslint',
        currentVersion: '10.17.0',
        proposedVersion: '9.39.5',
        declaredRange: '10.17.0',
        dependencyType: 'devDependencies'
    });

    assert.equal(result.action, 'downgrade');
    assert.equal(result.change, 'major');
    assert.equal(result.needsApproval, true);
    assert.ok(result.approvalReasons.includes('downgrade'));
});

test('classifyResolutionAction allows adds and in-range reuse', () => {

    const add = classifyResolutionAction({
        name: 'axios',
        currentVersion: null,
        proposedVersion: '1.22.0',
        declaredRange: null,
        dependencyType: 'dependencies'
    });

    assert.equal(add.action, 'add');
    assert.equal(add.needsApproval, false);

    const reuse = classifyResolutionAction({
        name: 'axios',
        currentVersion: '1.22.0',
        proposedVersion: '1.22.0',
        declaredRange: '^1.22.0',
        dependencyType: 'dependencies'
    });

    assert.equal(reuse.action, 'reuse');
    assert.equal(reuse.needsApproval, false);
});

test('shared dependency deduplication intersects compatible ranges', () => {

    const first = mergePackageRequirements(
        {},
        { axios: '^1.20.0' }
    );

    assert.equal(first.ok, true);

    const second = mergePackageRequirements(
        first.merged,
        { axios: '^1.22.0' }
    );

    assert.equal(second.ok, true);
    assert.ok(
        second.merged.axios.includes('1.22.0') ||
        second.merged.axios === '^1.22.0'
    );
});

test('multiple-module conflicting requirements are detected', () => {

    const result = mergePackageRequirements(
        { leftpad: '1.0.0' },
        { leftpad: '2.0.0' }
    );

    assert.equal(result.ok, false);
    assert.equal(result.conflict.name, 'leftpad');
});

test('createResolutionPlan builds ESLint approval plan', () => {

    const root = makeTempProject({
        name: 'eslint-fixture',
        private: true,
        devDependencies: {
            eslint: '10.17.0',
            'eslint-plugin-import': '2.32.0'
        }
    });

    try {

        const conflict = parseNpmConflict(ESLINT_ERESOLVE);
        const plan = createResolutionPlan(root, conflict, {
            packages: ['ms@2.1.3'],
            target: 'frontend'
        });

        assert.equal(plan.resolvable, true);
        assert.equal(plan.needsApproval, true);
        assert.equal(plan.changes[0].name, 'eslint');
        assert.equal(plan.changes[0].fromVersion, '10.17.0');
        assert.equal(plan.changes[0].toVersion, '9.39.5');
        assert.equal(
            plan.changes[0].dependencyType,
            'devDependencies'
        );
        assert.match(
            formatResolutionSummary(plan),
            /Downgrade ESLint|Downgrade eslint/i
        );
        assert.ok(plan.id.startsWith('deps-'));
        assert.equal(
            createPlanId(plan.changes),
            plan.id
        );

    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('rejected resolution preserves client package files', async () => {

    const root = makeTempProject({
        name: 'preserve-fixture',
        private: true,
        devDependencies: {
            eslint: '10.17.0',
            'eslint-plugin-import': '2.32.0'
        }
    });

    const before = fs.readFileSync(
        path.join(root, 'package.json'),
        'utf8'
    );

    clearMetadataCache();

    try {

        await assert.rejects(
            () => installWithConflictResolution(
                root,
                ['ms@2.1.3'],
                {
                    dryRun: false,
                    approveDeps: false,
                    interactiveApprover: async () => false
                }
            ),
            error =>
                error.code === 'DEPENDENCY_APPROVAL_REQUIRED' ||
                error.code === 'DEPENDENCY_UNRESOLVABLE' ||
                error.code === 'ERESOLVE' ||
                /ERESOLVE|approval|resolve/i.test(error.message)
        );

        const after = fs.readFileSync(
            path.join(root, 'package.json'),
            'utf8'
        );

        assert.equal(after, before);

    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('dry-run dependency analysis does not modify manifests', async () => {

    const root = makeTempProject({
        name: 'dry-run-fixture',
        private: true,
        dependencies: {
            ms: '2.1.3'
        }
    });

    const packageFile = path.join(root, 'package.json');
    const before = fs.readFileSync(packageFile, 'utf8');

    clearMetadataCache();

    const result = await installWithConflictResolution(
        root,
        [],
        { dryRun: true }
    );

    assert.equal(result.installed, false);
    assert.equal(
        fs.readFileSync(packageFile, 'utf8'),
        before
    );

    fs.rmSync(root, { recursive: true, force: true });
});

test('backup and restore recovers package.json after failed mutation', () => {

    const root = makeTempProject({
        name: 'backup-fixture',
        private: true,
        dependencies: {
            ms: '2.1.3'
        }
    });

    const packageFile = path.join(root, 'package.json');
    const before = fs.readFileSync(packageFile, 'utf8');
    const backups = backupManifests(root);

    applyPackageJsonChanges(root, [{
        name: 'ms',
        proposedRange: '2.0.0',
        section: 'dependencies'
    }]);

    assert.notEqual(
        fs.readFileSync(packageFile, 'utf8'),
        before
    );

    const recovery = restoreManifests(backups);

    assert.equal(recovery.incomplete.length, 0);
    assert.equal(
        fs.readFileSync(packageFile, 'utf8'),
        before
    );

    fs.rmSync(root, { recursive: true, force: true });
});

test('analyzeInstallFailure surfaces machine-readable plan', () => {

    const root = makeTempProject({
        name: 'analyze-fixture',
        private: true,
        devDependencies: {
            eslint: '10.17.0',
            'eslint-plugin-import': '2.32.0'
        }
    });

    const analysis = analyzeInstallFailure(
        root,
        {
            message: 'npm error',
            stderr: ESLINT_ERESOLVE
        },
        {
            packages: ['axios@1.22.0'],
            target: 'frontend'
        }
    );

    assert.ok(analysis.plan);
    assert.equal(analysis.plan.needsApproval, true);
    assert.equal(analysis.plan.changes[0].action, 'downgrade');

    fs.rmSync(root, { recursive: true, force: true });
});

test('compatible upgrade candidate prefers peer-satisfying version', () => {

    const versions = [
        '8.57.0',
        '9.39.5',
        '10.17.0'
    ];

    const chosen = require('semver').maxSatisfying(
        versions,
        '^2 || ^3 || ^4 || ^5 || ^6 || ^7.2.0 || ^8 || ^9'
    );

    assert.equal(chosen, '9.39.5');

    const root = makeTempProject({
        name: 'candidate-fixture',
        private: true
    });

    clearMetadataCache();

    const result = chooseCandidateVersion({
        directory: root,
        packageName: 'eslint',
        peerRange: '9.39.5',
        preferredVersion: '9.39.5',
        currentVersion: '10.17.0'
    });

    assert.equal(result.version, '9.39.5');

    fs.rmSync(root, { recursive: true, force: true });
});

test('chooseCandidateVersion ignores prereleases for stable ranges', () => {

    const root = makeTempProject({
        name: 'prerelease-fixture',
        private: true
    });

    clearMetadataCache();

    const semver = require('semver');

    assert.equal(
        semver.satisfies(
            '3.26.0-canary.20250708T225111',
            '^3.24.2',
            { includePrerelease: true }
        ),
        true
    );

    const result = chooseCandidateVersion({
        directory: root,
        packageName: 'zod',
        peerRange: '^3.24.2',
        preferredVersion: '3.26.0-canary.20250708T225111',
        currentVersion: '3.24.2'
    });

    assert.ok(result.version);
    assert.equal(semver.prerelease(result.version), null);
    assert.ok(semver.satisfies(result.version, '^3.24.2'));

    fs.rmSync(root, { recursive: true, force: true });
});

test('separate root/frontend/backend manifests target the correct package environment', () => {

    const root = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-multi-manifest-')
    );

    const frontend = path.join(root, 'client');
    const backend = path.join(root, 'server');

    fs.mkdirSync(frontend, { recursive: true });
    fs.mkdirSync(backend, { recursive: true });

    fs.writeFileSync(
        path.join(root, 'package.json'),
        JSON.stringify({
            name: 'stack-root',
            private: true,
            devDependencies: {
                concurrently: '9.2.1'
            }
        }, null, 2) + '\n'
    );

    fs.writeFileSync(
        path.join(root, 'package-lock.json'),
        JSON.stringify({ lockfileVersion: 3, packages: {} }, null, 2) + '\n'
    );

    fs.writeFileSync(
        path.join(frontend, 'package.json'),
        JSON.stringify({
            name: 'client',
            private: true,
            devDependencies: {
                eslint: '10.17.0',
                'eslint-plugin-import': '2.32.0'
            }
        }, null, 2) + '\n'
    );

    fs.writeFileSync(
        path.join(frontend, 'package-lock.json'),
        JSON.stringify({ lockfileVersion: 3, packages: {} }, null, 2) + '\n'
    );

    fs.writeFileSync(
        path.join(backend, 'package.json'),
        JSON.stringify({
            name: 'server',
            private: true,
            dependencies: {
                express: '5.1.0'
            }
        }, null, 2) + '\n'
    );

    fs.writeFileSync(
        path.join(backend, 'package-lock.json'),
        JSON.stringify({ lockfileVersion: 3, packages: {} }, null, 2) + '\n'
    );

    try {

        const frontendEnv = detectPackageEnvironment(frontend);
        const backendEnv = detectPackageEnvironment(backend);
        const rootEnv = detectPackageEnvironment(root);

        assert.equal(frontendEnv.directory, frontend);
        assert.equal(
            frontendEnv.manifestFile,
            path.join(frontend, 'package.json')
        );
        assert.equal(
            frontendEnv.lockfile,
            path.join(frontend, 'package-lock.json')
        );
        assert.equal(frontendEnv.lockfileOwner, 'local');

        assert.equal(backendEnv.directory, backend);
        assert.notEqual(
            backendEnv.manifestFile,
            frontendEnv.manifestFile
        );
        assert.notEqual(
            rootEnv.manifestFile,
            frontendEnv.manifestFile
        );

        const conflict = parseNpmConflict(ESLINT_ERESOLVE);
        const plan = createResolutionPlan(
            frontend,
            conflict,
            {
                packages: ['ms@2.1.3'],
                target: 'frontend'
            }
        );

        assert.match(
            plan.summary,
            /Affected project directory:/
        );
        assert.match(
            plan.summary,
            /client|frontend/i
        );
        assert.equal(
            plan.environment.directory,
            frontend
        );
        assert.equal(plan.target, 'frontend');
        assert.equal(plan.changes[0].name, 'eslint');

        const beforeRoot = fs.readFileSync(
            path.join(root, 'package.json'),
            'utf8'
        );
        const beforeBackend = fs.readFileSync(
            path.join(backend, 'package.json'),
            'utf8'
        );

        applyPackageJsonChanges(frontend, plan.changes);

        assert.equal(
            fs.readFileSync(
                path.join(root, 'package.json'),
                'utf8'
            ),
            beforeRoot
        );
        assert.equal(
            fs.readFileSync(
                path.join(backend, 'package.json'),
                'utf8'
            ),
            beforeBackend
        );

        const frontendPkg = JSON.parse(
            fs.readFileSync(
                path.join(frontend, 'package.json'),
                'utf8'
            )
        );

        assert.match(
            String(frontendPkg.devDependencies.eslint),
            /^9\./
        );

    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test(
    'ESLint 10 versus eslint-plugin-import peer conflict reproduces with npm',
    { timeout: 180000 },
    async () => {

        const root = makeTempProject({
            name: 'eslint-peer-fixture',
            private: true,
            devDependencies: {
                eslint: '10.17.0',
                'eslint-plugin-import': '2.32.0'
            }
        });

        clearMetadataCache();

        try {

            const packageBefore = fs.readFileSync(
                path.join(root, 'package.json'),
                'utf8'
            );

            const probe = await installWithConflictResolution(
                root,
                ['ms@2.1.3'],
                { dryRun: true }
            );

            assert.equal(probe.dryRun, true);
            assert.ok(probe.plan);
            assert.equal(probe.plan.changes[0].name, 'eslint');
            assert.equal(
                probe.plan.changes[0].toVersion,
                '9.39.5'
            );
            assert.equal(probe.needsApproval, true);

            assert.equal(
                fs.readFileSync(
                    path.join(root, 'package.json'),
                    'utf8'
                ),
                packageBefore
            );

            const approved = await installWithConflictResolution(
                root,
                ['ms@2.1.3'],
                {
                    dryRun: false,
                    approveDeps: true
                }
            );

            assert.equal(approved.installed, true);
            assert.ok(approved.resolved);

            const pkg = JSON.parse(
                fs.readFileSync(
                    path.join(root, 'package.json'),
                    'utf8'
                )
            );

            assert.match(
                String(pkg.devDependencies.eslint),
                /^9\./
            );

            assert.ok(
                fs.existsSync(
                    path.join(root, 'node_modules', 'ms')
                )
            );

        } finally {
            fs.rmSync(root, {
                recursive: true,
                force: true
            });
        }
    }
);

test(
    'non-interactive execution without approval stops safely',
    { timeout: 120000 },
    async () => {

    const root = makeTempProject({
        name: 'noninteractive-fixture',
        private: true,
        devDependencies: {
            eslint: '10.17.0',
            'eslint-plugin-import': '2.32.0'
        }
    });

    const before = fs.readFileSync(
        path.join(root, 'package.json'),
        'utf8'
    );

    clearMetadataCache();

    await assert.rejects(
        () => installWithConflictResolution(
            root,
            ['ms@2.1.3'],
            {
                dryRun: false,
                approveDeps: false
            }
        ),
        error =>
            error.code === 'DEPENDENCY_APPROVAL_REQUIRED'
    );

    assert.equal(
        fs.readFileSync(
            path.join(root, 'package.json'),
            'utf8'
        ),
        before
    );

    fs.rmSync(root, { recursive: true, force: true });
});

test('existing registry asynchronous cleanup behavior still works', async () => {

    const registryDir = path.join(
        ROOT,
        'packages',
        'module-registry',
        'registry'
    );

    if (!fs.existsSync(path.join(registryDir, 'registry.json'))) {
        return;
    }

    let seenDuringHandler = false;

    await withRegistry(
        { localDirectory: registryDir },
        async (registry, provider) => {

            assert.ok(registry);
            assert.ok(provider.directory);

            seenDuringHandler = fs.existsSync(
                path.join(
                    provider.directory,
                    'registry.json'
                )
            );

            await new Promise(resolve =>
                setTimeout(resolve, 25)
            );

            assert.equal(
                fs.existsSync(
                    path.join(
                        provider.directory,
                        'registry.json'
                    )
                ),
                true
            );
        }
    );

    assert.equal(seenDuringHandler, true);
});
