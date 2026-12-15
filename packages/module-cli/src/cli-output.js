const path = require('node:path');

function supportsColor() {

    if (process.env.NO_COLOR) {
        return false;
    }

    if (process.env.FORCE_COLOR) {
        return true;
    }

    return Boolean(process.stdout.isTTY);
}

function labelBoolean(value, enabled = 'Enabled', disabled = 'Disabled') {
    return value ? enabled : disabled;
}

function printSection(title, lines = []) {

    console.log(`\n${title}`);

    for (const line of lines) {
        console.log(`  ${line}`);
    }
}

function printProjectDetected(project) {

    const frontendFramework =
        project.frontend?.framework ||
        project.config?.frontend?.framework ||
        'unknown';

    const backendFramework =
        project.backend?.framework ||
        project.config?.backend?.framework ||
        'unknown';

    printSection('Project detected', [
        `Frontend: ${frontendFramework}` +
            (
                project.frontendDir
                    ? ` (${path.basename(project.frontendDir)})`
                    : ''
            ),
        `Backend: ${backendFramework}` +
            (
                project.backendDir
                    ? ` (${path.basename(project.backendDir)})`
                    : ''
            )
    ]);
}

function printSelectedModules(modules = []) {

    const lines = modules.map(module => {

        const features = module.features
            ? Object.entries(module.features)
                .map(([id, enabled]) =>
                    `${id}: ${labelBoolean(enabled)}`
                )
                .join(', ')
            : 'defaults';

        return `${module.title || module.name} v${module.version} (${features})`;
    });

    printSection('Selected modules', lines);
}

function printFeatureSummary(features = {}) {

    const lines = Object.entries(features).map(
        ([id, enabled]) =>
            `${id}: ${labelBoolean(enabled)}`
    );

    if (!lines.length) {
        return;
    }

    printSection('Features', lines);
}

function printDependencyOverview({
    frontendCount = 0,
    backendCount = 0,
    reusedCount = 0,
    conflicts = []
} = {}) {

    printSection('Dependencies', [
        `Frontend: ${frontendCount} required`,
        `Backend: ${backendCount} required`,
        `Reused: ${reusedCount}`
    ]);

    if (conflicts.length) {
        printSection(
            'Compatibility',
            conflicts.map(item =>
                typeof item === 'string'
                    ? item
                    : item.summary || item.id
            )
        );
    }
}

function printEnvironmentOverview(environmentPlan) {

    if (!environmentPlan) {
        return;
    }

    const missing =
        environmentPlan.missingRequired?.length || 0;

    const secrets =
        environmentPlan.missingSecrets?.length || 0;

    const lines = [
        missing
            ? `Required values missing: ${missing}`
            : 'Required values: Complete',
        secrets
            ? `Session secrets: ${secrets} will be generated`
            : 'Session secrets: Present or not required'
    ];

    printSection('Environment', lines);
}

function printInstallationStatus(summaryRows = []) {

    printSection(
        'Installation status',
        summaryRows.map(row => {

            const parts = [
                row.module,
                `source=${row.source}`,
                `deps=${row.dependencies}`,
                `env=${row.environment}`,
                `integration=${row.integration}`,
                `migrations=${row.migrations}`
            ];

            return parts.join(' · ');
        })
    );
}

function printBanner(version) {
    console.log(`\nAiBit Module Manager v${version}`);
}

module.exports = {
    supportsColor,
    printBanner,
    printSection,
    printProjectDetected,
    printSelectedModules,
    printFeatureSummary,
    printDependencyOverview,
    printEnvironmentOverview,
    printInstallationStatus
};
