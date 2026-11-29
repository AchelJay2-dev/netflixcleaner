// Tests de normalisation et de rapprochement exact des titres.
const test = require('node:test');
const assert = require('node:assert');
const { normalizeTitle } = require('../../src/lib/normalize.js');
const { matchProposal } = require('../../src/lib/match.js');

test('normalizeTitle : apostrophes, espaces, guillemets, tirets', () => {
  assert.equal(normalizeTitle('  L’Aube  grise '), "l'aube grise");
  assert.equal(normalizeTitle('Gaspard Roc III'), 'gaspard roc iii');
  assert.equal(normalizeTitle('«Éclair» – Saison'), '"éclair" - saison'); // accents conservés
});

test('matchProposal : rapprochement exact', () => {
  assert.deepEqual(matchProposal('Gaspard Roc', ['Gaspard Roc III', 'Gaspard Roc']), { kind: 'unique', index: 1 });
  assert.deepEqual(matchProposal('Gaspard Roc', ['Gaspard Roc III']), { kind: 'none' });
  assert.deepEqual(matchProposal('Brumelune', ['Brumelune', 'BRUMELUNE']), { kind: 'ambiguous', count: 2 });
  assert.deepEqual(matchProposal('Brumelune', []), { kind: 'none' });
});
