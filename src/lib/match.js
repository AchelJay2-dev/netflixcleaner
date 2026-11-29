// Rapprochement exact d'un titre avec les propositions affichées par Netflix.
// Aucun choix au hasard : plusieurs égalités donnent « ambiguous ».
(() => {
  'use strict';

  const normalizer = typeof require === 'function' ? require('./normalize.js') : globalThis.NB.normalize;

  function matchProposal(title, proposals) {
    const target = normalizer.normalizeTitle(title);
    const hits = [];
    proposals.forEach((proposal, index) => {
      if (normalizer.normalizeTitle(proposal) === target) hits.push(index);
    });
    if (hits.length === 0) return { kind: 'none' };
    if (hits.length === 1) return { kind: 'unique', index: hits[0] };
    return { kind: 'ambiguous', count: hits.length };
  }

  if (typeof module === 'object' && module.exports) module.exports = { matchProposal };
  else (globalThis.NB ??= {}).match = { matchProposal };
})();
