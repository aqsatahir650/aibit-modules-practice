const fs = require('node:fs');
const path = require('node:path');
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
        name: '@aqsatahir650/practice-module-cli'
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

function run(command, args, cwd = ROOT) {

    console.log(`\n> ${command} ${args.join(' ')}`);

    const options = {
        cwd,
        stdio: 'inherit',
        windowsHide: true
    };

    if (command === 'npm') {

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

            return execFileSync(
                process.execPath,
                [npmCli, ...args],
                options
            );
        }

        if (process.platform === 'win32') {

            throw new Error(
                'Run release preparation through npm'
            );
        }
    }

    return execFileSync(command, args, options);
}

function artifactName(pkgName, version) {
    return `${pkgName.replace('@', '').replace('/', '-')}-${version}.tgz`;
}

function packagesNeedingArtifacts(fullRebuild) {

    if (fullRebuild) {
        return PACKAGES;
    }

    const needed = [];

    for (const entry of PACKAGES) {

        const pkg = JSON.parse(
            fs.readFileSync(
                path.join(
                    ROOT,
                    entry.directory,
                    'package.json'
                ),
                'utf8'
            )
        );

        const artifact = path.join(
            RELEASES,
            artifactName(pkg.name, pkg.version)
        );

        if (!fs.existsSync(artifact)) {
            needed.push(entry);
            continue;
        }

        // Always refresh CLI and registry when preparing a release
        // train that includes unpublished CLI work.
        if (
            entry.name.includes('module-cli') ||
            entry.name.includes('module-registry')
        ) {
            needed.push(entry);
        }
    }

    return needed;
}

function main() {

    const fullRebuild =
        process.argv.includes('--full');

    fs.mkdirSync(RELEASES, { recursive: true });

    console.log('\n> npm run release:validate-pin');
    run('npm', ['run', 'release:validate-pin']);

    console.log('\n> npm run release:status');
    try {
        run('npm', ['run', 'release:status']);
    } catch (error) {
        console.warn(
            '\nrelease:status reported blockers; ' +
            'continuing preparation only for a valid ordered plan.'
        );
        console.warn(error.message);
    }

    run('npm', ['run', 'test:all']);
    run('npm', ['run', 'registry:validate']);
    run('npm', ['run', 'registry:build']);

    const toPack = packagesNeedingArtifacts(fullRebuild);

    console.log(
        `\nPreparing artifacts for ${toPack.length} package(s)` +
        (fullRebuild ? ' (full rebuild)' : '')
    );

    for (const entry of toPack) {

        const directory = path.join(
            ROOT,
            entry.directory
        );

        run(
            'npm',
            ['pack', '--pack-destination', RELEASES],
            directory
        );
    }

    console.log('\nRelease artifacts written to releases/');
    console.log(
        'Publish only pending packages in dependency order.'
    );
    console.log(
        'Historical tarballs in releases/ are not pending publications.'
    );
    console.log(
        fs.readdirSync(RELEASES)
            .filter(name => name.endsWith('.tgz'))
            .join('\n')
    );

    console.log('\n> npm run release:status');
    run('npm', ['run', 'release:status']);
}

try {
    main();
} catch (error) {
    console.error(
        '\nRelease preparation failed:',
        error.message
    );
    process.exitCode = 1;
}
