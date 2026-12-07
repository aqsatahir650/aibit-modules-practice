
const fs = require('node:fs');
const path = require('node:path');

const {
    execFileSync
} = require('node:child_process');

function validateProject(directory) {

    const packageFile = path.join(
        directory,
        'package.json'
    );

    if (!fs.existsSync(packageFile)) {

        throw new Error(
            `No package.json found in ${directory}`
        );
    }

    JSON.parse(
        fs.readFileSync(packageFile, 'utf8')
    );
}

function runNpm(directory, args) {

    const options = {
        cwd: directory,
        stdio: 'inherit'
    };

    if (process.platform === 'win32') {

        const npmCli = process.env.npm_execpath;

        if (!npmCli || !fs.existsSync(npmCli)) {

            throw new Error(
                'Run the installer through npx or npm exec.'
            );
        }

        execFileSync(
            process.execPath,
            [npmCli, ...args],
            options
        );

    } else {

        execFileSync(
            'npm',
            args,
            options
        );
    }
}

function installPackages(
    directory,
    packageNames,
    { dryRun = false } = {}
) {

    validateProject(directory);

    if (packageNames.length === 0) {

        console.log(
            `No package installation required in ${directory}`
        );

        return;
    }

    const args = [
        'install',
        '--save-exact',
        '--strict-peer-deps'
    ];

    if (dryRun) {

        args.push('--dry-run');
        args.push('--ignore-scripts');

        console.log(
            `Checking dependency compatibility in ${directory}`
        );

    } else {

        console.log(
            `Installing packages in ${directory}`
        );
    }

    args.push(...packageNames);

    console.log(packageNames.join('\n'));

    runNpm(directory, args);
}

function installPackage(directory, packageName) {

    return installPackages(
        directory,
        [packageName]
    );
}

module.exports = {

    validateProject,

    installPackage,

    installPackages
};
