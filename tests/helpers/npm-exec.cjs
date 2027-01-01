const fs = require('node:fs');
const path = require('node:path');
const {
    execFileSync,
    spawnSync
} = require('node:child_process');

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

    return {
        command: process.platform === 'win32'
            ? 'npm.cmd'
            : 'npm',
        args
    };
}

function execNpmSync(args, options = {}) {

    const invocation = resolveNpmInvocation(args);

    return execFileSync(
        invocation.command,
        invocation.args,
        {
            encoding: 'utf8',
            ...options,
            shell: false
        }
    );
}

function spawnNpmSync(args, options = {}) {

    const invocation = resolveNpmInvocation(args);

    return spawnSync(
        invocation.command,
        invocation.args,
        {
            encoding: 'utf8',
            ...options,
            shell: false
        }
    );
}

function spawnNodeSync(script, args = [], options = {}) {

    return spawnSync(
        process.execPath,
        [script, ...args],
        {
            encoding: 'utf8',
            ...options,
            shell: false
        }
    );
}

module.exports = {
    resolveNpmInvocation,
    execNpmSync,
    spawnNpmSync,
    spawnNodeSync
};
