// Capture du pouce vers le bas : un clic sur un bouton de note met à jour la file, selon le bouton cliqué.
(() => {
  'use strict';

  const selectors = typeof require === 'function' ? require('../dom/selectors.js') : globalThis.NB.selectors;
  const queueLib = typeof require === 'function' ? require('../lib/queue.js') : globalThis.NB.queue;
  const storage = typeof require === 'function' ? require('../lib/storage.js') : globalThis.NB.storage;

  const warn = (err) => console.warn(`[NetflixCleaner] capture : ${err?.message ?? err}`);

  // Intention lue sur le bouton : seul le pouce baissé non posé ajoute ; toute autre note, ou retirer la note posée, retire.
  const addsEntry = (hit) => hit.kind === 'down' && !hit.rated;

  // Décision au moment du clic, conteneur encore dans le DOM. Toute erreur reste un avertissement.
  function onRatingClick(doc, loc, hit) {
    const profile = selectors.readActiveProfile(doc, loc);
    const title = selectors.readTitleInfo(hit.container);
    if (!profile || !title) {
      console.warn('[NetflixCleaner] capture : profil ou titre illisible, rien enregistré');
      return;
    }
    const item = { netflixId: title.netflixId, title: title.title, profileId: profile.id, profileName: profile.name };
    const update = addsEntry(hit)
      ? (q) => queueLib.addEntry(q, item, 'capture', new Date().toISOString()).queue
      : (q) => queueLib.removeEntry(q, item.profileId, item.netflixId).queue;
    storage.updateQueue(update).catch(warn);
  }

  // Une seule écoute par document, en phase de capture pour voir le clic avant la page.
  function initCapture(doc, loc) {
    doc.addEventListener(
      'click',
      (event) => {
        if (!event.isTrusted) return;
        try {
          const hit = selectors.findRatingButton(event.target);
          if (hit) onRatingClick(doc, loc, hit);
        } catch (err) {
          warn(err);
        }
      },
      true,
    );
  }

  const api = { initCapture };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).capture = api;
})();
