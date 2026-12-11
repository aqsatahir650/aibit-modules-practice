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
    installedFiles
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

        records.push({
            source: file.source,

            destination: path.relative(
                project.frontend.directory,
                file.destination
            ).split(path.sep).join('/'),

            baseline: `baseline/${file.source}`,

            originalHash: file.sha256
        });
    }

    const record = {
        schemaVersion: 1,

        module: manifest.name,

        version: manifest.version,

        registryVersion:
            moduleData.registryVersion,

        installedAt:
            new Date().toISOString(),

        distribution: 'hybrid',

        backend: {
            package: manifest.backend.package,
            version: manifest.backend.version
        },

        files: records
    };

    fs.writeFileSync(
        path.join(integrationDir, 'installation.json'),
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