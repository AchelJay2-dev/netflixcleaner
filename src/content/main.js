// Point d'entrée des scripts de contenu : réévalue la route à chaque changement de chemin (SPA).
(() => {
  'use strict';

  const selectors = typeof require === 'function' ? require('../dom/selectors.js') : globalThis.NB.selectors;

  const POLL_MS = 500;
  const PROFILE_REQUEST = 'netflixcleaner:get-active-profile';

  // Répond au popup seulement : émetteur = cette extension, type connu. Id absent si la source n'est pas crédible.
  function installProfileResponder(doc, loc) {
    if (typeof browser === 'undefined' || !browser.runtime?.onMessage) return;
    browser.runtime.onMessage.addListener((message, sender) => {
      if (sender?.id !== browser.runtime.id || message?.type !== PROFILE_REQUEST) return undefined;
      // Firefox n'accepte qu'une Promise en réponse d'un écouteur asynchrone.
      return Promise.resolve({ id: selectors.readCredibleProfileId(doc, loc) });
    });
  }

  // Erreur ou rejet d'une initialisation : avertissement, jamais d'exception non gérée.
  function runInit(name, init, doc, loc) {
    const warn = (err) => console.warn(`[NetflixCleaner] ${name} : ${err?.message ?? err}`);
    try {
      Promise.resolve(init(doc, loc)).catch(warn);
    } catch (err) {
      warn(err);
    }
  }

  // inits : { capture, importPage?, restrictionsPage? }. Les initialisations optionnelles sont sautées si absentes.
  // captured : initCapture une seule fois par document.
  // Initialisations de page : une seule en cours à la fois ; résolue true, elle n'est plus relancée
  // avant un changement de chemin ; résolue false ou rejetée, elle est relancée au tick suivant.
  function createRouter(doc, loc, inits) {
    let captured = false;
    let lastPath = null;
    const pageState = {};
    function ensurePage(name, init) {
      if (!init || pageState[name]) return;
      pageState[name] = 'running';
      const startPath = loc.pathname;
      let outcome;
      try {
        outcome = Promise.resolve(init(doc, loc));
      } catch (err) {
        outcome = Promise.reject(err);
      }
      outcome.then(
        (mounted) => {
          // Chemin changé pendant la résolution : l'init visait l'ancienne page, elle est relancée.
          if (mounted && loc.pathname === startPath) pageState[name] = 'done';
          else delete pageState[name];
        },
        (err) => {
          delete pageState[name];
          console.warn(`[NetflixCleaner] ${name} : ${err?.message ?? err}`);
        },
      );
    }
    return function route() {
      if (!captured) {
        captured = true;
        runInit('capture', inits.capture, doc, loc);
      }
      if (loc.pathname !== lastPath) {
        lastPath = loc.pathname;
        for (const name of ['import', 'restrictions']) if (pageState[name] === 'done') delete pageState[name];
      }
      if (selectors.isRatingsPage(loc)) ensurePage('import', inits.importPage);
      if (selectors.isRestrictionsPage(loc)) ensurePage('restrictions', inits.restrictionsPage);
    };
  }

  const api = { createRouter, installProfileResponder, POLL_MS };

  // Démarrage uniquement dans une page : sous Node (tests), document est absent et rien ne démarre.
  if (typeof document !== 'undefined' && typeof location !== 'undefined') {
    installProfileResponder(document, location);
    const route = createRouter(document, location, {
      capture: globalThis.NB.capture.initCapture,
      importPage: globalThis.NB.import?.initImport,
      restrictionsPage: globalThis.NB.restrictions?.initRestrictions,
    });
    route();
    setInterval(route, POLL_MS);
  }

  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).main = api;
})();
