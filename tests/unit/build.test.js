// Liste blanche de l'archive .xpi : seuls manifest.json, src/, popup/ (et icons/ s'il existe) sont embarqués.
const test = require('node:test');
const assert = require('node:assert');
const { listEntries } = require('../../tools/build-xpi.js');

const files = listEntries();

test('build : manifest, src et popup embarqués', () => {
  assert.ok(files.includes('manifest.json'));
  assert.ok(files.includes('icons/icon.svg'));
  assert.ok(files.some((f) => f.startsWith('src/')));
  assert.ok(files.some((f) => f.startsWith('popup/')));
});

test('build : ni fixtures, ni tests, ni docs, ni dossiers cachés, ni _sauvegardes', () => {
  for (const f of files) {
    const segments = f.split('/');
    assert.ok(!['fixtures', 'tests', 'docs', 'tools', '_sauvegardes'].includes(segments[0]), f);
    assert.ok(segments.every((s) => !s.startsWith('.') && !s.startsWith('_sauvegardes')), f);
  }
});
