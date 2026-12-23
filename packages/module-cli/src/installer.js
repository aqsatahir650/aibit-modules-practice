const fs = require('node:fs');
const path = require('node:path');

const {
    execFileSync
} = require('node:child_process');

class NpmInstallError extends Error {

    constructor(message, details = {}) {

        super(message);
        this.name = 'NpmInstallError';
        this.code = details.code || 'NPM_INSTALL_FAILED';
        this.stdout = details.stdout || '';
        this.stderr = details.stderr || '';
        this.status = details.status ?? null;
        this.args = details.args || [];
        this.directory = details.directory || null;
    }
}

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

function resolveNpmInvocation(args) {

    const candidates = [
        process.env.npm_execpath,
        path.join(
            path.dirname(process.execPath),
            'node_modules',
            'npm',
            'bin',
            'npm-cli.js'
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
            'Run the installer through npx or npm exec.'
        );
    }

    return {
        command: 'npm',
        args
    };
}

function runNpmCaptured(
    directory,
    args,
    { stdio = 'pipe' } = {}
) {

    const invocation = resolveNpmInvocation(args);

    try {

        const stdout = execFileSync(
            invocation.command,
            invocation.args,
            {
                cwd: directory,
                encoding: 'utf8',
                stdio:
                    stdio === 'inherit'
                        ? 'inherit'
                        : ['ignore', 'pipe', 'pipe']
            }
        );

        return {
            ok: true,
            status: 0,
            stdout: stdout || '',
            stderr: '',
            error: null
        };

    } catch (error) {

        const stdout = error.stdout
            ? String(error.stdout)
            : '';
        const stderr = error.stderr
            ? String(error.stderr)
            : '';

        return {
            ok: false,
            status: error.status ?? 1,
            stdout,
            stderr,
            error
        };
    }
}

function runNpm(
    directory,
    args,
    { capture = false, silent = false } = {}
) {

    if (!capture && !silent) {

        const invocation = resolveNpmInvocation(args);

        try {

            execFileSync(
                invocation.command,
                invocation.args,
                {
                    cwd: directory,
                    stdio: 'inherit'
                }
            );

            return {
                ok: true,
                status: 0,
                stdout: '',
                stderr: ''
            };

        } catch (error) {

            const wrapped = new NpmInstallError(
                error.message || 'npm command failed',
                {
                    code: 'NPM_COMMAND_FAILED',
                    status: error.status,
                    args,
                    directory,
                    stdout: error.stdout
                        ? String(error.stdout)
                        : '',
                    stderr: error.stderr
                        ? String(error.stderr)
                        : ''
                }
            );

            throw wrapped;
        }
    }

    const result = runNpmCaptured(directory, args);

    if (!result.ok) {

        throw new NpmInstallError(
            result.stderr ||
            result.stdout ||
            'npm command failed',
            {
                code: /ERESOLVE/i.test(
                    `${result.stderr}\n${result.stdout}`
                )
                    ? 'ERESOLVE'
                    : 'NPM_COMMAND_FAILED',
                status: result.status,
                args,
                directory,
                stdout: result.stdout,
                stderr: result.stderr
            }
        );
    }

    return result;
}

function installPackages(
    directory,
    packageNames,
    {
        dryRun = false,
        capture = false,
        silent = false
    } = {}
) {

    validateProject(directory);

    if (packageNames.length === 0) {

        if (!silent) {
            console.log(
                `No package installation required in ${directory}`
            );
        }

        return {
            ok: true,
            skipped: true
        };
    }

    const args = [
        'install',
        '--save-exact',
        '--strict-peer-deps'
    ];

    if (dryRun) {

        args.push('--dry-run');
        args.push('--ignore-scripts');

        if (!silent) {
            console.log(
                `Checking dependency compatibility in ${directory}`
            );
        }

    } else if (!silent) {

        console.log(
            `Installing packages in ${directory}`
        );
    }

    args.push(...packageNames);

    if (!silent) {
        console.log(packageNames.join('\n'));
    }

    return runNpm(directory, args, {
        capture: capture || dryRun,
        silent
    });
}

function installPackage(directory, packageName) {

    return installPackages(
        directory,
        [packageName]
    );
}

module.exports = {

    NpmInstallError,

    validateProject,

    runNpm,

    runNpmCaptured,

    installPackage,

    installPackages
};
