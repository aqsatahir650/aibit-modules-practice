const fs = require('node:fs');
const path = require('node:path');

function syncProjectLock(project) {

    const frontendRoot = fs.realpathSync(
        project.frontendDir
    );

    const projectRoot = fs.realpathSync(
        project.root
    );

    const integrationDir = path.join(

        frontendRoot,

        'aibit-integration'
    );

    const modules = {};

    if (fs.existsSync(integrationDir)) {

        const stat = fs.lstatSync(
            integrationDir
        );

        if (
            stat.isSymbolicLink() ||
            !stat.isDirectory()
        ) {

            throw new Error(
                'Invalid integration directory'
            );
        }

        const entries = fs.readdirSync(

            integrationDir,

            { withFileTypes: true }
        );

        for (const entry of entries) {

            if (

                !entry.isDirectory() ||

                entry.isSymbolicLink() ||

                !/^[a-z][a-z0-9-]*$/.test(
                    entry.name
                )

            ) {

                continue;
            }

            const recordFile = path.join(

                integrationDir,

                entry.name,

                'installation.json'
            );

            if (!fs.existsSync(recordFile)) {

                continue;
            }

            const recordStat =
                fs.lstatSync(recordFile);

            if (
                !recordStat.isFile() ||
                recordStat.isSymbolicLink()
            ) {

                throw new Error(
                    'Invalid installation record'
                );
            }

            const record = JSON.parse(

                fs.readFileSync(
                    recordFile,
                    'utf8'
                )
            );

            if (

                record.module !== entry.name ||

                ![1, 2].includes(
                    record.schemaVersion
                ) ||

                !/^\d+\.\d+\.\d+$/.test(
                    record.version
                )

            ) {

                throw new Error(
                    `Invalid record: ${entry.name}`
                );
            }

            modules[entry.name] = {

                version: record.version,

                registryVersion:
                    record.registryVersion,

                backend:
                    record.backend,

                features: record.features || null,

                record: path.relative(

                    projectRoot,

                    recordFile

                ).split(path.sep).join('/')
            };
        }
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