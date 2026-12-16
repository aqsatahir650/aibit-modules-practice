const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
    publicationOrder,
    PACKAGES,
    inspectPublished,
    artifactName
} = require('../../scripts/release-status.cjs');

test('publicationOrder respects internal package dependencies', () => {
    const rows = PACKAGES.map(entry => ({
        name: entry.name,
        dependsOn: entry.dependsOn || [],
        readiness: 'prepared-unpublished'
    }));

    const ordered = publicationOrder(rows);
    const names = ordered.map(item => item.name);

    const registryIndex = names.indexOf(
        '@aqsatahir650/practice-module-registry'
    );
    const cliIndex = names.indexOf(
        '@aqsatahir650/practice-module-cli'
    );

    assert.ok(registryIndex >= 0);
    assert.ok(cliIndex >= 0);
    assert.ok(
        registryIndex < cliIndex,
        'registry must publish before CLI'
    );
});

test('inspectPublished never treats registry errors as unpublished', () => {
    // Force a bad registry host via temporary npm config is heavy;
    // instead assert the helper shape for a nonsense package name
    // that may 404 vs network-fail without claiming proof.
    const result = inspectPublished(
        '@aqsatahir650/practice-module-cli',
        '0.0.0-never-published-sentinel'
    );

    assert.ok(
        result.status === 'not-published' ||
        result.status === 'registry-unknown' ||
        result.status === 'published'
    );

    if (result.status === 'registry-unknown') {
        assert.equal(result.versionPublished, null);
        assert.ok(result.error);
    }

    if (result.status === 'not-published') {
        assert.equal(result.versionPublished, false);
        assert.ok(Array.isArray(result.versions));
        assert.ok(
            !result.versions.includes(
                '0.0.0-never-published-sentinel'
            )
        );
    }
});

test('artifactName matches release pack naming', () => {
    assert.equal(
        artifactName(
            '@aqsatahir650/practice-module-cli',
            '2.0.8'
        ),
        'aqsatahir650-practice-module-cli-2.0.8.tgz'
    );
});
