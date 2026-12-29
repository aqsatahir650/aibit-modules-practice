'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const CLI = path.join(ROOT, 'packages', 'module-cli', 'bin', 'manage.js');
const REGISTRY_DIR = path.join(ROOT, 'packages', 'module-registry', 'registry');

function tempProject() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'aibit-feature-list-'));
}

function runCli(cwd, args) {
    return spawnSync(
        process.execPath,
        [CLI, ...args, '--registry-dir', REGISTRY_DIR],
        { cwd, encoding: 'utf8', windowsHide: true }
    );
}

test('feature list salon reads registry metadata and recorded selections', () => {
    const project = tempProject();
    const setup = runCli(project, [
        'setup', 'salon', '--apply', '--accept-feature-defaults', '--skip-install'
    ]);
    assert.equal(setup.status, 0, setup.stderr || setup.stdout);

    const listed = runCli(project, ['feature', 'list', 'salon']);
    assert.equal(listed.status, 0, listed.stderr || listed.stdout);
    assert.match(listed.stdout, /salon\.reviews/);
    assert.match(listed.stdout, /salon\.multibranch/);
    assert.match(listed.stdout, /Enabled\/disabled is the recorded installation selection/);
    assert.match(listed.stdout, /Runtime availability is shown only when runtime state can be verified/);
    assert.match(listed.stdout, /unverified/);

    const disable = runCli(project, [
        'feature', 'disable', 'salon', 'reviews', '--apply'
    ]);
    assert.equal(disable.status, 0, disable.stderr || disable.stdout);

    const after = runCli(project, ['feature', 'list', 'salon']);
    assert.equal(after.status, 0, after.stderr || after.stdout);
    const reviewsLine = after.stdout
        .split(/\r?\n/)
        .find(line => line.includes('salon.reviews'));
    assert.ok(reviewsLine, after.stdout);
    assert.match(reviewsLine, /disabled/);

    const record = JSON.parse(
        fs.readFileSync(path.join(project, '.aibit', 'solutions', 'salon.json'), 'utf8')
    );
    assert.equal(record.features['salon.reviews'], false);
});

test('feature list auth-advanced supports reusable modules', () => {
    const project = tempProject();
    const listed = runCli(project, ['feature', 'list', 'auth-advanced']);
    assert.equal(listed.status, 0, listed.stderr || listed.stdout);
    assert.match(listed.stdout, /captcha/);
    assert.match(listed.stdout, /login/);
    assert.match(listed.stdout, /not installed/);
    assert.match(listed.stdout, /unverified/);

    const integrationDir = path.join(
        project,
        'aibit-integration',
        'auth-advanced'
    );
    fs.mkdirSync(integrationDir, { recursive: true });
    fs.writeFileSync(
        path.join(integrationDir, 'installation.json'),
        `${JSON.stringify({
            schemaVersion: 2,
            module: 'auth-advanced',
            features: {
                login: true,
                captcha: false
            }
        }, null, 2)}\n`
    );

    const installed = runCli(project, ['feature', 'list', 'auth-advanced']);
    assert.equal(installed.status, 0, installed.stderr || installed.stdout);
    const captchaLine = installed.stdout
        .split(/\r?\n/)
        .find(line => /\bcaptcha\b/.test(line));
    assert.ok(captchaLine, installed.stdout);
    assert.match(captchaLine, /disabled/);
    assert.match(installed.stdout, /unverified/);
});

test('feature list rejects unknown products and keeps enable/disable usage', () => {
    const project = tempProject();
    const unknown = runCli(project, ['feature', 'list', 'missing-product']);
    assert.notEqual(unknown.status, 0);
    assert.match(unknown.stderr || unknown.stdout, /Unknown product|not available|Module not available/);

    const usage = runCli(project, ['feature']);
    assert.notEqual(usage.status, 0);
    assert.match(
        usage.stderr || usage.stdout,
        /feature list <product-id>/
    );
});
