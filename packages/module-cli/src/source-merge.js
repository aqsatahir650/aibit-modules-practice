const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const {
    spawnSync
} = require('node:child_process');

function hashBuffer(buffer) {

    return crypto
        .createHash('sha256')
        .update(buffer)
        .digest('hex');
}

function isProbablyBinary(buffer) {

    if (buffer.includes(0)) {
        return true;
    }

    try {

        new TextDecoder('utf-8', {
            fatal: true
        }).decode(buffer);

        return false;

    } catch {

        return true;
    }
}

function threeWayMergeText(
    baseText,
    oursText,
    theirsText
) {

    if (oursText === theirsText) {

        return {
            ok: true,
            text: oursText,
            strategy: 'identical'
        };
    }

    if (oursText === baseText) {

        return {
            ok: true,
            text: theirsText,
            strategy: 'take-theirs'
        };
    }

    if (theirsText === baseText) {

        return {
            ok: true,
            text: oursText,
            strategy: 'keep-ours'
        };
    }

    const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'aibit-merge-')
    );

    try {

        const base = path.join(directory, 'base.txt');
        const ours = path.join(directory, 'ours.txt');
        const theirs = path.join(directory, 'theirs.txt');

        fs.writeFileSync(base, baseText);
        fs.writeFileSync(ours, oursText);
        fs.writeFileSync(theirs, theirsText);

        const result = spawnSync(

            'git',

            [
                'merge-file',
                '-p',
                '--',
                ours,
                base,
                theirs
            ],

            {
                encoding: 'utf8',
                windowsHide: true,
                shell: false,
                maxBuffer: 32 * 1024 * 1024
            }
        );

        if (result.error) {
            throw result.error;
        }

        if (result.status === 0) {

            return {
                ok: true,
                text: result.stdout,
                strategy: 'merged'
            };
        }

        return {
            ok: false,
            conflictText: result.stdout || '',
            conflict: {
                type: 'merge-conflict',
                message:
                    'Automatic merge could not be completed safely.'
            }
        };

    } finally {

        fs.rmSync(directory, {
            recursive: true,
            force: true
        });
    }
}

function threeWayMergeFiles({

    baselineFile,

    currentFile,

    incomingFile

}) {

    const baseline = fs.readFileSync(
        baselineFile
    );

    const incoming = fs.readFileSync(
        incomingFile
    );

    if (!fs.existsSync(currentFile)) {

        return {
            ok: false,
            conflict: {
                type: 'client-deleted-file'
            }
        };
    }

    const current = fs.readFileSync(
        currentFile
    );

    if (current.equals(incoming)) {

        return {
            ok: true,
            buffer: current,
            strategy: 'identical'
        };
    }

    if (current.equals(baseline)) {

        return {
            ok: true,
            buffer: incoming,
            strategy: 'take-theirs'
        };
    }

    if (incoming.equals(baseline)) {

        return {
            ok: true,
            buffer: current,
            strategy: 'keep-ours'
        };
    }

    if (
        isProbablyBinary(baseline) ||
        isProbablyBinary(current) ||
        isProbablyBinary(incoming)
    ) {

        return {
            ok: false,
            conflict: {
                type: 'binary-conflict'
            }
        };
    }

    const merged = threeWayMergeText(

        baseline.toString('utf8'),

        current.toString('utf8'),

        incoming.toString('utf8')
    );

    if (!merged.ok) {
        return {
            ok: false,
            conflict: merged.conflict,
            conflictText: merged.conflictText || '',
            conflictBuffer: Buffer.from(
                merged.conflictText || '',
                'utf8'
            )
        };
    }

    return {
        ok: true,
        buffer: Buffer.from(
            merged.text,
            'utf8'
        ),
        strategy: merged.strategy
    };
}

module.exports = {

    threeWayMergeText,

    threeWayMergeFiles,

    hashBuffer,

    isProbablyBinary
};