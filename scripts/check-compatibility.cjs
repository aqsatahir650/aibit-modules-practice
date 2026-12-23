const path = require('node:path');

const {
    loadRegistry,
    loadModule
} = require(
    '../packages/module-cli/src/source-registry.js'
);

const {
    detectProject,
    checkModuleCompatibility
} = require(
    '../packages/module-cli/src/compatibility.js'
);

try {

    const [
        frontendDir,
        backendDir,
        moduleName = 'auth-advanced'
    ] = process.argv.slice(2);

    if (!frontendDir || !backendDir) {

        throw new Error(
            'Usage: node scripts/check-compatibility.cjs ' +
            '<frontendDir> <backendDir> <moduleName>'
        );
    }

    const registry = loadRegistry(
        path.resolve(
            __dirname,
            '../packages/module-registry/registry'
        )
    );

    const moduleData = loadModule(
        registry,
        moduleName,
        { allowPreview: true }
    );

    const project = detectProject({
        frontendDir,
        backendDir
    });

    const result = checkModuleCompatibility(
        moduleData.manifest,
        project
    );

    console.log('\nDetected project:');

    console.log(JSON.stringify(project, null, 2));

    console.log('\nTechnology compatibility:');

    console.table(result.checks);

    console.log('\nFrontend dependencies:');

    console.table(result.frontendDependencies);

    console.log('\nMissing dependencies:');

    console.table(result.missingDependencies);

    console.log('\nCompatibility blockers:');

    console.table(result.blockers);

    console.log(
        '\nOverall result:',
        result.compatible
            ? 'Compatible for installation planning'
            : 'Installation blocked'
    );

    if (!result.compatible) {
        process.exitCode = 1;
    }

} catch (error) {

    console.error(
        'Compatibility check failed:',
        error.message
    );

    process.exitCode = 1;
}