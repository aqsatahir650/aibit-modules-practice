const test = require('node:test');
const assert = require('node:assert/strict');

const {
    checkDependency
} = require(
    '../../packages/module-cli/src/compatibility.js'
);

const reactRange = '^18.2.0 || ^19.0.0';

test('accepts React 18', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '^18.2.0',
        installedVersion: '18.3.1'
    }, reactRange);

    assert.equal(result.status, 'compatible');
});

test('accepts React 19', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '^19.0.0',
        installedVersion: '19.3.1'
    }, reactRange);

    assert.equal(result.status, 'compatible');
});

test('rejects React 17', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '^17.0.0',
        installedVersion: '17.0.2'
    }, reactRange);

    assert.equal(result.status, 'incompatible');
});

test('rejects React 18 for React 19-only modules', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '^18.2.0',
        installedVersion: '18.3.1'
    }, '^19.0.1');

    assert.equal(result.status, 'incompatible');
});

test('accepts Express 4', () => {

    const result = checkDependency({
        name: 'express',
        declaredVersion: '^4.21.2',
        installedVersion: '4.21.2'
    }, '^4.0.0 || ^5.0.0');

    assert.equal(result.status, 'compatible');
});

test('accepts Express 5', () => {

    const result = checkDependency({
        name: 'express',
        declaredVersion: '^5.0.0',
        installedVersion: '5.1.0'
    }, '^4.0.0 || ^5.0.0');

    assert.equal(result.status, 'compatible');
});

test('rejects unsupported Express 5', () => {

    const result = checkDependency({
        name: 'express',
        declaredVersion: '^5.0.0',
        installedVersion: '5.1.0'
    }, '^4.21.2');

    assert.equal(result.status, 'incompatible');
});

test('detects missing dependencies', () => {

    const result = checkDependency({
        name: 'axios',
        declaredVersion: null,
        installedVersion: null
    }, '^1.0.0');

    assert.equal(result.status, 'missing');
});

test('detects declared but uninstalled dependencies', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '^19.0.0',
        installedVersion: null
    }, reactRange);

    assert.equal(result.status, 'not-installed');
});

test('rejects unsupported dependency specifications', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: 'file:../react',
        installedVersion: '19.0.0'
    }, reactRange);

    assert.equal(result.status, 'unknown');
});

test('accepts compatible installed versions with a broad range', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '>=18.0.0',
        installedVersion: '19.0.0'
    }, reactRange);

    assert.equal(
        result.status,
        'compatible-warning'
    );
});

test('reuses compatible transitive dependencies', () => {

    const result = checkDependency({
        name: 'axios',
        declaredVersion: null,
        installedVersion: '1.22.0'
    }, '^1.21.1');

    assert.equal(result.status, 'transitive');

    assert.equal(
        result.suggestedVersion,
        '1.22.0'
    );
});

test('proposes a compatible direct dependency when needed', () => {

    const result = checkDependency({
        name: 'axios',
        declaredVersion: null,
        installedVersion: '0.27.0'
    }, '^1.21.1');

    assert.equal(result.status, 'missing');

    assert.equal(
        result.suggestedVersion,
        '^1.21.1'
    );
});

test('accepts exact compatible versions', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '19.3.1',
        installedVersion: '19.3.1'
    }, reactRange);

    assert.equal(result.status, 'compatible');
});

test('rejects invalid module version ranges', () => {

    assert.throws(
        () => checkDependency({
            name: 'react',
            declaredVersion: '^19.0.0',
            installedVersion: '19.0.0'
        }, 'invalid-range'),
        /Invalid version range/
    );
});

test('rejects installed version outside declared range', () => {

    const result = checkDependency({
        name: 'react',
        declaredVersion: '^18.2.0',
        installedVersion: '19.0.0'
    }, reactRange);

    assert.equal(result.status, 'incompatible');
});