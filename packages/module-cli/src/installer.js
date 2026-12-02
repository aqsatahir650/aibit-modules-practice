
const fs = require('node:fs');
const path = require('node:path');

const {
    execFileSync
} = require('node:child_process');

function validateProject(directory) {

    const packageFile = path.join(
        directory,
        'package.json'
    );

    if (!fs.existsSync(packageFile)) {

        throw new Error(
            `No package.json found in ${directory}`
        );

    }
}

function installPackage(directory, packageName) {

    validateProject(directory);

    console.log(
        `Installing ${packageName}...`
    );

    const options = {

        cwd: directory,
        stdio: 'inherit'

    };

    if (process.platform === 'win32') {

        const npmCli = process.env.npm_execpath;

        if (!npmCli || !fs.existsSync(npmCli)) {

            throw new Error(
                'Run the installer through npx or npm exec'
            );

        }

        execFileSync(

            process.execPath,

            [
                npmCli,
                'install',
                '--save-exact',
                packageName
            ],

            options

        );

    } else {

        execFileSync(

            'npm',

            [
                'install',
                '--save-exact',
                packageName
            ],

            options

        );

    }

}

module.exports = {

    validateProject,
    installPackage

};
