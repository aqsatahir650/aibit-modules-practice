
const fs = require('node:fs');
const path = require('node:path');

function generateIntegration(projectRoot, moduleId) {

    const templateDir = path.join(

        __dirname,
        '..',
        'templates',
        moduleId

    );

    const destination = path.join(

        projectRoot,
        'aibit-integration',
        moduleId

    );

    if (!fs.existsSync(templateDir)) {

        throw new Error(
            `No templates found for ${moduleId}`
        );

    }

    fs.mkdirSync(destination, {
        recursive: true
    });

    for (const file of fs.readdirSync(templateDir)) {

        const source = path.join(
            templateDir,
            file
        );

        const target = path.join(
            destination,
            file
        );

        if (!fs.statSync(source).isFile()) {
            continue;
        }

        if (fs.existsSync(target)) {

            console.log(
                `Skipped existing file: ${file}`
            );

            continue;
        }

        fs.copyFileSync(

            source,
            target,
            fs.constants.COPYFILE_EXCL

        );

        console.log(`Generated: ${file}`);

    }

    console.log(
        'Integration files saved in:',
        destination
    );

}

module.exports = {

    generateIntegration

};
