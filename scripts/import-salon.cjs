#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_ROOT = path.resolve(
    process.env.SALON_SOURCE || 'E:\\Documents\\glamappoint-latest'
);

const TARGETS = [
    {
        id: 'web',
        source: 'glamappoint.com',
        destination: path.join(ROOT, 'packages', 'salon-web'),
        packageName: '@aqsatahir650/practice-salon-web'
    },
    {
        id: 'admin',
        source: 'salonadmin.aibit.services',
        destination: path.join(ROOT, 'packages', 'salon-admin'),
        packageName: '@aqsatahir650/practice-salon-admin'
    },
    {
        id: 'server',
        source: 'timelessbackend.aibit.services',
        destination: path.join(ROOT, 'packages', 'salon-server'),
        packageName: '@aqsatahir650/practice-salon-server'
    }
];

const EXCLUDED_DIR_NAMES = new Set([
    'node_modules',
    '.git',
    '.next',
    'dist',
    'out',
    'coverage',
    '.turbo',
    '.cache'
]);

const EXCLUDED_FILE_NAMES = new Set([
    '.env',
    '.env.local',
    '.env.bak',
    'tsconfig.tsbuildinfo',
    'dump-app-env.json'
]);

const SERVER_EXCLUDED_PREFIXES = [
    'tests/',
    'database/seeds/'
];

const SERVER_ALLOWED_SCRIPTS = new Set([
    'scripts/bootstrap.ts'
]);

function isExcludedName(name) {
    if (EXCLUDED_DIR_NAMES.has(name) || EXCLUDED_FILE_NAMES.has(name)) {
        return true;
    }
    if (name.startsWith('.env') && name !== '.env.example') {
        return true;
    }
    if (/\.zip$/i.test(name) || /dump.*\.sql$/i.test(name) || /credentials.*\.json$/i.test(name)) {
        return true;
    }
    if (name === 'restore_hq_branch.sql') {
        return true;
    }
    return false;
}

function isServerExcluded(relativePath) {
    return SERVER_EXCLUDED_PREFIXES.some(prefix =>
        relativePath === prefix.replace(/\/$/, '') ||
        relativePath.startsWith(prefix)
    );
}

function shouldInclude(targetId, relativePath, entryName, isDirectory) {
    if (isExcludedName(entryName)) {
        return false;
    }

    if (targetId === 'server' && isServerExcluded(relativePath)) {
        return false;
    }

    if (
        targetId === 'server' &&
        relativePath.startsWith('scripts/') &&
        !isDirectory &&
        !SERVER_ALLOWED_SCRIPTS.has(relativePath)
    ) {
        return false;
    }

    if (targetId === 'server' && relativePath.startsWith('uploads/')) {
        return isDirectory || entryName === '.gitkeep';
    }

    return true;
}

function walk(sourceDir, targetId, relative = '') {
    const files = [];
    const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
        const nextRelative = relative ? `${relative}/${entry.name}` : entry.name;
        const fullPath = path.join(sourceDir, entry.name);

        if (entry.isSymbolicLink()) {
            throw new Error(`Symbolic links are not allowed: ${fullPath}`);
        }

        if (!shouldInclude(targetId, nextRelative, entry.name, entry.isDirectory())) {
            continue;
        }

        if (entry.isDirectory()) {
            files.push(...walk(fullPath, targetId, nextRelative));
            continue;
        }

        if (!entry.isFile()) {
            throw new Error(`Unsupported source entry: ${fullPath}`);
        }

        files.push(nextRelative);
    }

    return files;
}

function copyFile(source, destination) {
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
}

function writeJson(file, data) {
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function emptyDirectory(directory) {
    fs.rmSync(directory, { recursive: true, force: true });
    fs.mkdirSync(directory, { recursive: true });
}

function packageManifest(target, originalPackage) {
    const scripts = { ...(originalPackage.scripts || {}) };
    if (target.id === 'server') {
        delete scripts['db:seed'];
        delete scripts['db:reset'];
        delete scripts['db:demo:clean'];
        delete scripts['db:demo:seed'];
        delete scripts.test;
        delete scripts['test:watch'];
        delete scripts['test:outstanding-dues-reminder'];
    }

    return {
        name: target.packageName,
        version: '1.0.0',
        description: `GlamAppoint salon ${target.id} source distribution`,
        private: false,
        type: originalPackage.type,
        engines: originalPackage.engines,
        scripts,
        dependencies: originalPackage.dependencies || {},
        devDependencies: originalPackage.devDependencies || {},
        files: [
            'src',
            'app',
            'components',
            'hooks',
            'lib',
            'public',
            'database/migrations',
            'scripts',
            'uploads',
            'index.html',
            'vite.config.js',
            'next.config.js',
            'tsconfig.json',
            'knexfile.ts',
            'tailwind.config.js',
            'postcss.config.js',
            'components.json',
            '.env.example',
            '.gitignore',
            '.npmignore',
            'README.md',
            'LICENSE',
            'packaging-allowlist.json',
            'package-lock.json'
        ].filter(Boolean),
        publishConfig: {
            registry: 'https://npm.pkg.github.com'
        },
        license: 'MIT',
        repository: {
            type: 'git',
            url: 'git+https://github.com/aqsatahir650/aibit-modules-practice.git',
            directory: `packages/salon-${target.id}`
        }
    };
}

function main() {
    if (!fs.existsSync(SOURCE_ROOT)) {
        throw new Error(`Salon source is missing: ${SOURCE_ROOT}`);
    }

    const licenseSource = path.join(ROOT, 'packages', 'module-cli', 'LICENSE');

    for (const target of TARGETS) {
        const sourceDir = path.join(SOURCE_ROOT, target.source);
        if (!fs.existsSync(sourceDir)) {
            throw new Error(`Missing salon application: ${sourceDir}`);
        }

        emptyDirectory(target.destination);
        const allowlist = walk(sourceDir, target.id);
        for (const relative of allowlist) {
            copyFile(
                path.join(sourceDir, ...relative.split('/')),
                path.join(target.destination, ...relative.split('/'))
            );
        }

        const originalPackage = JSON.parse(
            fs.readFileSync(path.join(sourceDir, 'package.json'), 'utf8')
        );
        writeJson(
            path.join(target.destination, 'package.json'),
            packageManifest(target, originalPackage)
        );
        writeJson(
            path.join(target.destination, 'packaging-allowlist.json'),
            {
                solutionId: 'salon',
                target: target.id,
                source: target.source,
                files: allowlist.filter(file => file !== 'package.json')
            }
        );
        fs.writeFileSync(
            path.join(target.destination, 'README.md'),
            `# ${target.packageName}\n\n` +
            `Editable source distribution for the GlamAppoint salon ${target.id} application.\n\n` +
            'Install through the AiBit CLI solution workflow. Do not copy production environment files into this package.\n'
        );
        fs.copyFileSync(licenseSource, path.join(target.destination, 'LICENSE'));

        console.log(
            `Imported ${target.packageName}: ${allowlist.length} allowlisted files`
        );
    }
}

try {
    main();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
