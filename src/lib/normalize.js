// Normalisation des titres : forme canonique pour comparer sans tenir compte
// des variantes typographiques (apostrophes, guillemets, tirets, blancs, casse).
// Les accents sont conservés.
(() => {
  'use strict';

  function normalizeTitle(raw) {
    return raw
      .normalize('NFKC')
      .replace(/[’‘ʼ`]/g, "'")
      .replace(/[“”«»]/g, '"')
      .replace(/[–—]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .toLocaleLowerCase('fr');
  }

  if (typeof module === 'object' && module.exports) module.exports = { normalizeTitle };
  else (globalThis.NB ??= {}).normalize = { normalizeTitle };
})();
