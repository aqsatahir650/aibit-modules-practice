const fs = require('node:fs');
const path = require('node:path');

const {
    listInstalledTrackingModules
} = require('./tracking-paths');

function syncProjectLock(project) {

    const frontendRoot = fs.realpathSync(
        project.frontendDir
    );

    const projectRoot = fs.realpathSync(
        project.root
    );

    const modules = {};

    const tracked = listInstalledTrackingModules({
        projectRoot,
        frontendDir: frontendRoot
    });

    for (const item of tracked) {

        if (item.ambiguous) {
            throw new Error(
                `Ambiguous tracking for module ${item.module}: ` +
                'both .aibit and aibit-integration records exist'
            );
        }

        const recordFile = path.join(
            item.directory,
            'installation.json'
        );

        const recordStat = fs.lstatSync(recordFile);

        if (
            !recordStat.isFile() ||
            recordStat.isSymbolicLink()
        ) {
            throw new Error(
                'Invalid installation record'
            );
        }

        const record = JSON.parse(
            fs.readFileSync(recordFile, 'utf8')
        );

        if (
            record.module !== item.module ||
            ![1, 2].includes(record.schemaVersion) ||
            !/^\d+\.\d+\.\d+$/.test(record.version)
        ) {
            throw new Error(
                `Invalid record: ${item.module}`
            );
        }

        modules[item.module] = {
            version: record.version,
            registryVersion: record.registryVersion,
            backend: record.backend,
            features: record.features || null,
            trackingLayout: item.layout,
            record: path.relative(
                projectRoot,
                recordFile
            ).split(path.sep).join('/')
        };
    }

    const lock = {

        schemaVersion: 1,

        modules
    };

    const destination = path.join(

        projectRoot,

        'aibit-lock.json'
    );

    const temporary = path.join(

        projectRoot,

        `.aibit-lock-${process.pid}.tmp`
    );

    try {

        fs.writeFileSync(

            temporary,

            JSON.stringify(lock, null, 2) + '\n',

            {
                encoding: 'utf8',
                flag: 'wx'
            }
        );

        fs.renameSync(
            temporary,
            destination
        );

    } finally {

        if (fs.existsSync(temporary)) {

            fs.rmSync(temporary);
        }
    }

    return lock;
}

module.exports = {
    syncProjectLock
};