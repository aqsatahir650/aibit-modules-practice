const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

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

    const sample = buffer.subarray(
        0,
        Math.min(buffer.length, 8000)
    );

    let suspicious = 0;

    for (const byte of sample) {
        if (byte < 7 || (byte > 13 && byte < 32)) {
            suspicious += 1;
        }
    }

    return suspicious / Math.max(sample.length, 1) > 0.1;
}

function splitLines(text) {
    return text.split('\n');
}

function mergeLines(baseLines, oursLines, theirsLines) {

    // Simple LCS-inspired three-way line merge.
    // Non-overlapping edits merge; overlapping edits conflict.

    const result = [];
    let i = 0;
    let j = 0;
    let k = 0;

    while (
        i < baseLines.length ||
        j < oursLines.length ||
        k < theirsLines.length
    ) {

        const base = baseLines[i];
        const ours = oursLines[j];
        const theirs = theirsLines[k];

        if (
            ours === base &&
            theirs === base
        ) {
            if (base !== undefined) {
                result.push(base);
            }
            i += 1;
            j += 1;
            k += 1;
            continue;
        }

        if (
            ours === theirs &&
            ours !== undefined
        ) {
            result.push(ours);
            if (base === ours) {
                i += 1;
            } else if (
                base !== undefined &&
                oursLines[j + 1] === base
            ) {
                // ours/theirs inserted before matching base
            } else if (base !== undefined) {
                i += 1;
            }
            j += 1;
            k += 1;
            continue;
        }

        if (
            ours === base &&
            theirs !== base
        ) {
            if (theirs !== undefined) {
                result.push(theirs);
                k += 1;
            }
            i += 1;
            j += 1;
            continue;
        }

        if (
            theirs === base &&
            ours !== base
        ) {
            if (ours !== undefined) {
                result.push(ours);
                j += 1;
            }
            i += 1;
            k += 1;
            continue;
        }

        // Lookahead for non-overlapping single-side inserts.
        if (
            base !== undefined &&
            ours !== base &&
            theirs === base &&
            oursLines.slice(j + 1).includes(base)
        ) {
            result.push(ours);
            j += 1;
            continue;
        }

        if (
            base !== undefined &&
            theirs !== base &&
            ours === base &&
            theirsLines.slice(k + 1).includes(base)
        ) {
            result.push(theirs);
            k += 1;
            continue;
        }

        return {
            ok: false,
            conflict: {
                base,
                ours,
                theirs,
                index: result.length
            }
        };
    }

    return {
        ok: true,
        lines: result
    };
}

function threeWayMergeText(baseText, oursText, theirsText) {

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

    const merged = mergeLines(
        splitLines(baseText),
        splitLines(oursText),
        splitLines(theirsText)
    );

    if (!merged.ok) {
        return {
            ok: false,
            conflict: merged.conflict
        };
    }

    return {
        ok: true,
        text: merged.lines.join('\n'),
        strategy: 'merged'
    };
}

function threeWayMergeFiles({
    baselineFile,
    currentFile,
    incomingFile
}) {

    const baseline = fs.readFileSync(baselineFile);
    const current = fs.existsSync(currentFile)
        ? fs.readFileSync(currentFile)
        : null;
    const incoming = fs.readFileSync(incomingFile);

    if (
        isProbablyBinary(baseline) ||
        (current && isProbablyBinary(current)) ||
        isProbablyBinary(incoming)
    ) {

        const baselineHash = hashBuffer(baseline);
        const currentHash = current
            ? hashBuffer(current)
            : null;
        const incomingHash = hashBuffer(incoming);

        if (
            currentHash === null ||
            currentHash === baselineHash
        ) {
            return {
                ok: true,
                buffer: incoming,
                strategy: 'binary-take-incoming'
            };
        }

        if (currentHash === incomingHash) {
            return {
                ok: true,
                buffer: current,
                strategy: 'binary-identical'
            };
        }

        if (incomingHash === baselineHash) {
            return {
                ok: true,
                buffer: current,
                strategy: 'binary-keep-current'
            };
        }

        return {
            ok: false,
            conflict: {
                type: 'binary',
                baselineFile,
                currentFile,
                incomingFile
            }
        };
    }

    const merged = threeWayMergeText(
        baseline.toString('utf8'),
        current
            ? current.toString('utf8')
            : baseline.toString('utf8'),
        incoming.toString('utf8')
    );

    if (!merged.ok) {
        return merged;
    }

    return {
        ok: true,
        buffer: Buffer.from(merged.text, 'utf8'),
        strategy: merged.strategy
    };
}

module.exports = {
    threeWayMergeText,
    threeWayMergeFiles,
    hashBuffer,
    isProbablyBinary
};
