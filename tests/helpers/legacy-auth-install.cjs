const fs = require('node:fs');
const path = require('node:path');

function write(file, contents) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, contents);
}

/**
 * Plants a leftover Basic Authentication installation without
 * loading the discontinued `auth` module from the current registry.
 * Used to verify detection, conflict blocking, and recovery messages.
 */
function plantLegacyAuthInstallation(project) {

    const frontendDir =
        project.frontendDir ||
        project.frontend?.directory;
    const backendDir =
        project.backendDir ||
        project.backend?.directory;

    write(
        path.join(frontendDir, 'src', 'modules', 'auth', 'index.js'),
        "export function Login(){ return null; }\n" +
        "export function Register(){ return null; }\n"
    );

    write(
        path.join(backendDir, 'modules', 'auth', 'index.js'),
        'export async function mountAuthModule(){ return {}; }\n'
    );

    const record = {
        schemaVersion: 2,
        module: 'auth',
        version: '2.3.4',
        registryVersion: '2.2.8',
        features: {
            login: true,
            signup: true,
            'remember-me': false
        },
        backend: { distribution: 'source' },
        frontend: { distribution: 'source' }
    };

    write(
        path.join(
            frontendDir,
            'aibit-integration',
            'auth',
            'installation.json'
        ),
        JSON.stringify(record, null, 2)
    );

    return record;
}

module.exports = {
    plantLegacyAuthInstallation
};
