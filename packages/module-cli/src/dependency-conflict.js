const semver = require('semver');

const PROTECTED_PACKAGES = new Set([
    'react',
    'react-dom',
    'next',
    'express',
    'vue',
    'nuxt',
    'vite',
    '@angular/core',
    'svelte',
    'solid-js'
]);

const MAX_RESOLUTION_ATTEMPTS = 3;

function isProtectedPackage(name) {
    return PROTECTED_PACKAGES.has(name);
}

function normalizeOutput(value) {

    if (!value) {
        return '';
    }

    if (Buffer.isBuffer(value)) {
        return value.toString('utf8');
    }

    return String(value);
}

function parseNpmConflict(output) {

    const text = normalizeOutput(output);

    if (!/ERESOLVE|could not resolve|Conflicting peer dependency/i.test(text)) {
        return null;
    }

    const whileMatch = text.match(
        /While resolving:\s*([^\s@]+)@([^\s\r\n]+)/i
    );

    const foundMatch = text.match(
        /Found:\s*([^\s@]+)@([^\s\r\n]+)/i
    );

    const peerMatch = text.match(
        /peer\s+([^\s@]+)@"([^"]+)"\s+from\s+([^\s@]+)@([^\s\r\n]+)/i
    );

    const conflictingMatch = text.match(
        /Conflicting peer dependency:\s*([^\s@]+)@([^\s\r\n]+)/i
    );

    const rootMatch = text.match(
        /(?:dev\s+)?([^\s@]+)@"([^"]+)"\s+from the root project/i
    );

    const packageName =
        foundMatch?.[1] ||
        conflictingMatch?.[1] ||
        peerMatch?.[1] ||
        null;

    const installedVersion =
        foundMatch?.[2] || null;

    const peerRange =
        peerMatch?.[2] || null;

    // Prefer the peer "from" package. "While resolving" is often the
    // root project name during an install of unrelated packages.
    const requiredBy = peerMatch
        ? {
            name: peerMatch[3],
            version: peerMatch[4]
        }
        : whileMatch
            ? {
                name: whileMatch[1],
                version: whileMatch[2]
            }
            : null;

    const candidateVersion =
        conflictingMatch?.[2] || null;

    const rootRequirement = rootMatch
        ? {
            name: rootMatch[1],
            range: rootMatch[2]
        }
        : null;

    return {
        code: 'ERESOLVE',
        packageName,
        installedVersion,
        peerRange,
        requiredBy,
        candidateVersion,
        rootRequirement,
        raw: text
    };
}

function classifySemverChange(fromVersion, toVersion) {

    const from = semver.coerce(fromVersion);
    const to = semver.coerce(toVersion);

    if (!from || !to) {
        return 'unknown';
    }

    if (semver.major(to) !== semver.major(from)) {
        return 'major';
    }

    if (semver.minor(to) !== semver.minor(from)) {
        return 'minor';
    }

    if (semver.patch(to) !== semver.patch(from)) {
        return 'patch';
    }

    return 'none';
}

function classifyResolutionAction({
    name,
    currentVersion,
    proposedVersion,
    declaredRange,
    dependencyType
}) {

    const change = classifySemverChange(
        currentVersion,
        proposedVersion
    );

    const withinDeclared =
        declaredRange &&
        semver.validRange(declaredRange) &&
        semver.satisfies(
            proposedVersion,
            declaredRange,
            { includePrerelease: true }
        );

    const isDowngrade =
        currentVersion &&
        proposedVersion &&
        semver.valid(semver.coerce(currentVersion)) &&
        semver.valid(semver.coerce(proposedVersion)) &&
        semver.lt(
            semver.coerce(proposedVersion),
            semver.coerce(currentVersion)
        );

    const protectedPackage = isProtectedPackage(name);

    const reasons = [];

    if (isDowngrade) {
        reasons.push('downgrade');
    }

    if (declaredRange && !withinDeclared) {
        reasons.push('outside-declared-range');
    }

    if (change === 'major') {
        reasons.push('major-version-change');
    }

    if (protectedPackage && change === 'major') {
        reasons.push('protected-framework-major');
    }

    const needsApproval =
        Boolean(declaredRange) &&
        (
            isDowngrade ||
            !withinDeclared ||
            change === 'major' ||
            (protectedPackage && change !== 'none' && change !== 'patch')
        );

    let action = 'reuse';

    if (!currentVersion && proposedVersion) {
        action = 'add';
    } else if (isDowngrade) {
        action = 'downgrade';
    } else if (
        currentVersion &&
        proposedVersion &&
        semver.neq(
            semver.coerce(currentVersion),
            semver.coerce(proposedVersion)
        )
    ) {
        action = 'upgrade';
    }

    return {
        action,
        change,
        needsApproval,
        withinDeclared: Boolean(withinDeclared),
        isDowngrade: Boolean(isDowngrade),
        protectedPackage,
        dependencyType: dependencyType || 'unknown',
        approvalReasons: reasons
    };
}

function createPlanId(changes) {

    const payload = changes
        .map(item =>
            [
                item.name,
                item.fromVersion || '',
                item.toVersion || '',
                item.declaredRange || '',
                item.section || ''
            ].join('|')
        )
        .sort()
        .join(';');

    let hash = 0;

    for (let i = 0; i < payload.length; i++) {
        hash = ((hash << 5) - hash) + payload.charCodeAt(i);
        hash |= 0;
    }

    return `deps-${Math.abs(hash).toString(16)}`;
}

function formatResolutionSummary(plan) {

    const lines = [];

    lines.push('Dependency conflict detected:');
    lines.push('');

    if (plan.environment) {

        lines.push(
            `Affected project directory: ${plan.environment.directory}`
        );

        if (plan.environment.manifestFile) {
            lines.push(
                `Package manifest: ${plan.environment.manifestFile}`
            );
        }

        if (plan.environment.lockfile) {
            lines.push(
                `Lockfile: ${plan.environment.lockfile} ` +
                `(${plan.environment.lockfileOwner})`
            );
        }

        if (plan.target) {
            lines.push(
                `Install target: ${plan.target}`
            );
        }

        lines.push('');
    }

    for (const change of plan.changes || []) {

        lines.push(`Package: ${change.name}`);
        lines.push(
            `Installed: ${change.fromVersion || 'not installed'}`
        );
        lines.push(
            `Compatible candidate: ${change.toVersion}`
        );

        if (change.deprecated) {
            lines.push(
                `Deprecation: candidate is marked deprecated` +
                (
                    change.deprecationMessage
                        ? ` (${change.deprecationMessage})`
                        : ''
                )
            );
        }

        if (change.reason) {
            lines.push(`Reason: ${change.reason}`);
        }

        lines.push(
            `Dependency type: ${
                change.dependencyType === 'dependencies'
                    ? 'Runtime dependency'
                    : change.dependencyType === 'devDependencies'
                        ? 'Development dependency'
                        : change.dependencyType
            }.`
        );

        const displayName =
            change.name === 'eslint'
                ? 'ESLint'
                : change.name;

        lines.push(
            `Proposed change: ${
                change.action === 'downgrade'
                    ? `Downgrade ${displayName}`
                    : change.action === 'upgrade'
                        ? `Upgrade ${displayName}`
                        : change.action === 'add'
                            ? `Add ${displayName}`
                            : change.action
            }.`
        );

        lines.push(
            `Version impact: ${change.change || 'unknown'}`
        );

        if (change.affectedPackages?.length) {
            lines.push(
                `Affected packages: ${change.affectedPackages.join(', ')}`
            );
        }

        if (change.risks?.length) {
            lines.push(
                `Risks: ${change.risks.join('; ')}`
            );
        }

        lines.push('');
    }

    if (plan.needsApproval) {
        lines.push(
            'Approval required before applying these dependency changes.'
        );
        lines.push(`Resolution plan id: ${plan.id}`);
    }

    return lines.join('\n');
}

module.exports = {
    PROTECTED_PACKAGES,
    MAX_RESOLUTION_ATTEMPTS,
    isProtectedPackage,
    parseNpmConflict,
    classifySemverChange,
    classifyResolutionAction,
    createPlanId,
    formatResolutionSummary
};
