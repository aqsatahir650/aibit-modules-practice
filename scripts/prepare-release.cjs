const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const RELEASES = path.join(ROOT, 'releases');

const PACKAGES = [
    'packages/core-node',
    'packages/core-react',
    'packages/module-registry',
    'packages/module-cli'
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

function main() {

    fs.mkdirSync(RELEASES, { recursive: true });

    run('npm', ['run', 'test:all']);
    run('npm', ['run', 'registry:validate']);
    run('npm', ['run', 'registry:build']);

    for (const relative of PACKAGES) {

        const directory = path.join(ROOT, relative);

        run(
            'npm',
            ['pack', '--pack-destination', RELEASES],
            directory
        );
    }

    console.log('\nRelease artifacts written to releases/');
    console.log(
        fs.readdirSync(RELEASES)
            .filter(name => name.endsWith('.tgz'))
            .join('\n')
    );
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
