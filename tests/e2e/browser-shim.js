// Faux browser.storage.local en mémoire pour les tests e2e, pré-rempli par window.__nbSeed.
// Chargé avant les scripts de contenu.
(() => {
  'use strict';
  const data = JSON.parse(JSON.stringify(window.__nbSeed || {}));
  const local = {
    async get(keys) {
      if (keys == null) return JSON.parse(JSON.stringify(data));
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out = {};
      for (const k of list) if (k in data) out[k] = JSON.parse(JSON.stringify(data[k]));
      return out;
    },
    async set(obj) {
      Object.assign(data, JSON.parse(JSON.stringify(obj)));
    },
  };
  globalThis.browser = { storage: { local } };
})();
