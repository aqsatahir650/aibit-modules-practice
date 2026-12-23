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

function secretLabelForModule(moduleName) {

    if (
        moduleName === 'auth-advanced' ||
        String(moduleName || '').includes('advanced')
    ) {
        return 'Security secrets';
    }

    return 'Session secrets';
}

function printEnvironmentOverview(
    environmentPlan,
    { moduleName = null } = {}
) {

    if (!environmentPlan) {
        return;
    }

    const missing =
        environmentPlan.missingRequired?.length || 0;

    const secrets =
        environmentPlan.missingSecrets?.length || 0;

    const invalid =
        environmentPlan.invalidSecrets?.length || 0;

    if (environmentPlan.emailSetup?.message) {
        console.log(`  Email: ${environmentPlan.emailSetup.message}`);
    }

    if (environmentPlan.captchaSetup?.message) {
        console.log(`  CAPTCHA: ${environmentPlan.captchaSetup.message}`);
    }

    const secretLabel = secretLabelForModule(moduleName);

    const lines = [
        missing
            ? `Required values missing: ${missing}`
            : 'Required values: Complete',
        secrets
            ? `${secretLabel}: ${secrets} will be generated`
            : (
                invalid
                    ? `${secretLabel}: ${invalid} invalid (approval required to replace)`
                    : `${secretLabel}: Present or not required`
            )
    ];

    printSection(
        moduleName ? `Environment (${moduleName})` : 'Environment',
        lines
    );
}

function summarizeFeatures(features = {}) {

    const enabled = Object.entries(features)
        .filter(([, on]) => on)
        .map(([id]) => id);

    const disabled = Object.entries(features)
        .filter(([, on]) => on === false)
        .map(([id]) => id);

    return {
        enabled,
        disabled,
        enabledCount: enabled.length,
        disabledCount: disabled.length,
        total: Object.keys(features).length
    };
}

function printCompactModulePlan(modules = [], { verbose = false } = {}) {

    printSection(
        'Selected modules',
        modules.map(module => {

            const summary = summarizeFeatures(
                module.features || {}
            );

            const featureText = module.alreadyInstalled
                ? 'already installed'
                : (
                    summary.total
                        ? `${summary.enabledCount} features enabled` +
                          (
                              summary.disabledCount
                                  ? `, ${summary.disabledCount} disabled`
                                  : ''
                          )
                        : 'defaults'
                );

            return `${module.name}@${module.version} · ${featureText}`;
        })
    );

    if (verbose) {
        console.table(
            modules.map(module => ({
                module: module.name,
                version: module.version,
                requested: module.requested,
                alreadyInstalled:
                    module.alreadyInstalled,
                features: Object.entries(
                    module.features || {}
                )
                    .filter(([, enabled]) => enabled)
                    .map(([id]) => id)
                    .join(', ')
            }))
        );
    }
}

function printCompactDependencyPlan(plan, { verbose = false } = {}) {

    printDependencyOverview({
        frontendCount: plan.frontendPackages?.length || 0,
        backendCount: plan.backendPackages?.length || 0,
        reusedCount: plan.reused?.length || 0
    });

    if (verbose) {
        console.log('\nDependency details:');
        console.log({
            frontend: plan.frontendPackages,
            backend: plan.backendPackages,
            reused: plan.reused
        });
    }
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

function formatNpxCommand(cliVersion, args = []) {

    const version =
        cliVersion ||
        require('../package.json').version;

    const tail = args.length
        ? ` ${args.join(' ')}`
        : '';

    return (
        `npx --yes --package=@aqsatahir650/practice-module-cli@${version} aibit${tail}`
    );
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
    printCompactModulePlan,
    printCompactDependencyPlan,
    printInstallationStatus,
    formatNpxCommand,
    summarizeFeatures,
    secretLabelForModule
};
