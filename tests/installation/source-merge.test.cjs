const test = require('node:test');
const assert = require('node:assert/strict');

const {
    threeWayMergeText
} = require('../../packages/module-cli/src/source-merge');

test('keeps client-only changes', () => {

    const result = threeWayMergeText(
        'one\ntwo\nthree\n',
        'one\ntwo\nclient\nthree\n',
        'one\ntwo\nthree\n'
    );

    assert.equal(result.ok, true);
    assert.match(result.text, /client/);
});

test('applies upstream changes when client is unchanged', () => {

    const result = threeWayMergeText(
        'one\ntwo\nthree\n',
        'one\ntwo\nthree\n',
        'one\ntwo\nupstream\nthree\n'
    );

    assert.equal(result.ok, true);
    assert.match(result.text, /upstream/);
});

test('merges non-overlapping edits', () => {

    const result = threeWayMergeText(
        'one\ntwo\nthree\nfour\n',
        'one\nCLIENT\nthree\nfour\n',
        'one\ntwo\nthree\nUPSTREAM\n'
    );

    assert.equal(result.ok, true);
    assert.match(result.text, /CLIENT/);
    assert.match(result.text, /UPSTREAM/);
});

test('stops on overlapping conflicts', () => {

    const result = threeWayMergeText(
        'shared line\n',
        'client change\n',
        'upstream change\n'
    );

    assert.equal(result.ok, false);
    assert.ok(result.conflict);
});

test('does not conflict when both sides make identical edits', () => {

    const result = threeWayMergeText(
        'old\n',
        'same\n',
        'same\n'
    );

    assert.equal(result.ok, true);
    assert.equal(result.text, 'same\n');
});
