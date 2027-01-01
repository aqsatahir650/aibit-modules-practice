'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const DEVELOPMENT = path.join(__dirname, 'development');
const REGISTRY = path.join(ROOT, 'registry', 'universal-booking');

function copyTree(source, destination) {
    fs.mkdirSync(destination, { recursive: true });
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
        const from = path.join(source, entry.name);
        const to = path.join(destination, entry.name);
        if (entry.isDirectory()) {
            copyTree(from, to);
        } else if (entry.isFile()) {
            fs.copyFileSync(from, to);
        }
    }
}

function reconstruct() {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-ub-module-'));
    copyTree(DEVELOPMENT, workspace);
    copyTree(
        path.join(REGISTRY, 'backend'),
        path.join(workspace, 'server', 'src', 'modules', 'booking')
    );
    copyTree(
        path.join(REGISTRY, 'frontend', 'booking'),
        path.join(workspace, 'client', 'src', 'modules', 'booking')
    );
    copyTree(
        path.join(REGISTRY, 'frontend', 'booking-admin'),
        path.join(workspace, 'client', 'src', 'modules', 'booking-admin')
    );
    copyTree(
        path.join(REGISTRY, 'frontend', 'booking-staff'),
        path.join(workspace, 'client', 'src', 'modules', 'booking-staff')
    );
    copyTree(
        path.join(REGISTRY, 'migrations'),
        path.join(workspace, 'migrations')
    );
    fs.copyFileSync(
        path.join(REGISTRY, 'module.manifest.json'),
        path.join(workspace, 'module.manifest.json')
    );
    fs.copyFileSync(
        path.join(REGISTRY, 'feature-ownership.standalone.json'),
        path.join(workspace, 'feature-ownership.json')
    );
    return workspace;
}

const workspace = reconstruct();
const install = spawnSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    [
        'install',
        '--no-fund',
        '--no-audit',
        'express@4.21.2',
        'mysql2@3.14.0',
        'cors@2.8.5',
        'dotenv@17.2.3',
        'stripe@17.7.0',
        'nodemailer@6.10.0'
    ],
    {
        cwd: workspace,
        encoding: 'utf8',
        windowsHide: true,
        shell: process.platform === 'win32'
    }
);
if (install.status !== 0) {
    process.stderr.write(install.stderr || install.stdout || '');
    process.exit(install.status || 1);
}

const result = spawnSync(
    process.execPath,
    ['--test', './tests/*.test.js'],
    {
        cwd: workspace,
        encoding: 'utf8',
        windowsHide: true,
        stdio: 'inherit'
    }
);

if (result.status === 0) {
    console.log('Universal Booking module tests passed.');
}

process.exit(result.status == null ? 1 : result.status);
