const fs = require('node:fs');
const path = require('node:path');

const {
    hashFile,
    resolveSafePath
} = require('./source-registry');

function writeInstallationRecord(
    integrationDir,
    moduleData,
    project,
    installedFiles,
    { features = null } = {}
) {

    const manifest = moduleData.manifest;

    const baselineDir = path.join(
        integrationDir,
        'baseline'
    );

    fs.mkdirSync(baselineDir);

    const records = [];

    for (const file of installedFiles) {

        const original = resolveSafePath(
            moduleData.directory,
            file.source
        );

        const baseline = path.join(
            baselineDir,
            ...file.source.split('/')
        );

        fs.mkdirSync(path.dirname(baseline), {
            recursive: true
        });

        fs.copyFileSync(
            original,
            baseline,
            fs.constants.COPYFILE_EXCL
        );

        if (
            hashFile(baseline) !== file.sha256 ||
            hashFile(file.destination) !== file.sha256
        ) {

            throw new Error(
                `Integrity check failed: ${file.source}`
            );
        }

        const owner = file.owner || 'frontend';

        if (!['frontend', 'backend'].includes(owner)) {

            throw new Error(
                `Unknown file owner: ${owner}`
            );
        }

        const root = fs.realpathSync(
            project[owner].directory
        );

        const relative = path.relative(
            root,
            file.destination
        );

        if (
            !relative ||
            relative === '..' ||
            relative.startsWith(`..${path.sep}`) ||
            path.isAbsolute(relative)
        ) {

            throw new Error(
                `File is outside its project root: ${file.source}`
            );
        }

        records.push({

            source: file.source,

            owner,

            destination: relative
                .split(path.sep)
                .join('/'),

            baseline:
                `baseline/${file.source}`,

                originalHash: file.sha256,

                installedHash: file.sha256        
            });
    }

    const backend =
        manifest.backend.distribution === 'source'

            ? {
                distribution: 'source',
                destination:
                    manifest.backend.destination,
                dependencies:
                    manifest.backend.dependencies || {}
            }

            : {
                distribution: 'package',
                package: manifest.backend.package,
                version: manifest.backend.version
            };

    const frontendRoot = fs.realpathSync(
        project.frontend.directory
    );

    const backendRoot = fs.realpathSync(
        project.backend.directory
    );

    const record = {

        schemaVersion: 2,

        module: manifest.name,

        version: manifest.version,

        registryVersion:
            moduleData.registryVersion,

        installedAt:
            new Date().toISOString(),

        distribution: 'hybrid',

        projectRoots: {
            frontend: '.',

            backend: (
                path.relative(
                    frontendRoot,
                    backendRoot
                ) || '.'
            ).split(path.sep).join('/')
        },

        frontend: {
            distribution: 'source',
            destination:
                manifest.frontend.destination,
            dependencies:
                manifest.frontend.dependencies || {}
        },

        backend,

        features: features || null,

        files: records
    };

    fs.writeFileSync(
        path.join(
            integrationDir,
            'installation.json'
        ),

        JSON.stringify(record, null, 2) + '\n',

        {
            encoding: 'utf8',
            flag: 'wx'
        }
    );

    return record;
}

module.exports = {
    writeInstallationRecord
};