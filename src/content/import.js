// Import de l'historique d'évaluations : charge toutes les lignes, puis ajoute à la file les titres notés d'un pouce vers le bas.
(() => {
  'use strict';

  const selectors = typeof require === 'function' ? require('../dom/selectors.js') : globalThis.NB.selectors;
  const queueLib = typeof require === 'function' ? require('../lib/queue.js') : globalThis.NB.queue;
  const storage = typeof require === 'function' ? require('../lib/storage.js') : globalThis.NB.storage;

  // Garde-fous : au plus 200 clics sur « Afficher plus », et attente bornée de l'ancrage dans la page.
  const MAX_LOAD_MORE_CLICKS = 200;
  const ANCHOR_TIMEOUT_MS = 10000;
  // Marque du bouton de l'extension : sert à ne l'insérer qu'une fois.
  const MOUNT_ATTR = 'data-nb-import';
  // Marque de la zone de choix de profil, affichée seulement si l'identité est inconnue.
  const CHOICE_ATTR = 'data-nb-import-choice';
  // Délai entre deux clics sur « Afficher plus » ; modifiable pour accélérer les tests.
  const settings = { loadMoreDelayMs: 1000 };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Accord simple : « 1 titre ajouté », « 6 titres ajoutés », « 0 ignoré ».
  const compte = (n, singulier, pluriel) => `${n} ${n > 1 ? pluriel : singulier}`;

  // Clique « Afficher plus » tant qu'il ajoute des lignes. Renvoie true si le bouton a disparu.
  // shouldStop (mode court) : arrêt volontaire avant un clic ; renvoie alors true et marque stopInfo.stopped.
  async function loadAllRows(doc, shouldStop = null, stopInfo = {}) {
    for (let i = 0; i < MAX_LOAD_MORE_CLICKS; i += 1) {
      const button = selectors.findLoadMoreButton(doc);
      if (!button) break;
      if (shouldStop?.(selectors.readRatings(doc))) {
        stopInfo.stopped = true;
        return true;
      }
      const before = selectors.readRatings(doc).length;
      button.click();
      await sleep(settings.loadMoreDelayMs);
      if (selectors.readRatings(doc).length <= before) break;
    }
    return !selectors.findLoadMoreButton(doc);
  }

  // Identité du profil avant tout chargement. Discordance entre URL et menu, ou identifiant seul en localStorage : arrêt.
  // Aucun identifiant crédible : choix explicite (renvoyé en « choose »). Sinon profil vérifié.
  function checkProfile(doc, loc) {
    const credible = selectors.readCredibleProfileId(doc, loc);
    const menu = selectors.catalogProfileId(doc);
    if (credible && menu && menu !== credible) {
      return { error: 'Profil discordant entre l’URL et le menu : import arrêté, rien n’a été ajouté.' };
    }
    const profile = selectors.readActiveProfile(doc, loc);
    if (credible) return profile ? { profile } : { error: 'Profil actif introuvable : import annulé.' };
    if (profile) return { error: 'Source du profil trop faible : import arrêté, rien n’a été ajouté.' };
    return { choose: true };
  }

  // Choix explicite parmi les profils connus de la file : première option vide, annulation sans écriture.
  async function askProfile(doc, loc, buttons, status, full) {
    // Entrées sans profileId (anciennes ou altérées) écartées : le choix les rendrait inutilisables.
    const known = queueLib.summarize(await storage.loadQueue())
      .filter((p) => typeof p.profileId === 'string' && p.profileId !== '');
    doc.querySelector(`[${CHOICE_ATTR}]`)?.remove();
    if (known.length === 0) {
      status.textContent = 'Profil inconnu et aucun profil connu : import annulé.';
      return;
    }
    status.textContent = 'Profil inconnu : choisis un profil dans la liste.';
    const box = doc.createElement('div');
    box.setAttribute(CHOICE_ATTR, '');
    const select = doc.createElement('select');
    select.setAttribute('aria-label', 'Choisir un profil connu');
    const placeholder = doc.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choisis un profil';
    select.append(placeholder);
    // Libellé : nom du profil ; homonymes suivis des 4 derniers caractères de l'id.
    const label = (p) => p.profileName || p.profileId;
    for (const p of known) {
      const option = doc.createElement('option');
      option.value = p.profileId;
      const homonyme = known.filter((q) => label(q) === label(p)).length > 1;
      option.textContent = homonyme ? `${label(p)} (${p.profileId.slice(-4)})` : label(p);
      select.append(option);
    }
    const go = doc.createElement('button');
    go.type = 'button';
    go.textContent = 'Importer pour ce profil';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'Annuler';
    go.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      if (select.value === '') {
        status.textContent = 'Choisis un profil dans la liste.';
        return;
      }
      const chosen = known.find((p) => p.profileId === select.value);
      box.remove();
      runImport(doc, loc, buttons, status, { id: chosen.profileId, name: chosen.profileName }, full);
    });
    cancel.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      box.remove();
      status.textContent = 'Import annulé, rien n’a été ajouté.';
    });
    box.append(select, ' ', go, ' ', cancel);
    status.after(box);
  }

  // Identité vérifiée (ou profil choisi), charge l'historique, puis importe. Toute erreur reste visible et journalisée.
  async function runImport(doc, loc, buttons, status, chosen = null, full = false) {
    buttons.forEach((b) => {
      b.disabled = true;
    });
    status.textContent = 'Import en cours…';
    try {
      const first = checkProfile(doc, loc);
      if (chosen) {
        // Profil choisi : la page doit toujours ne pas l'identifier, sinon arrêt sans écriture.
        if (!first.choose) {
          status.textContent = first.error ?? 'Profil identifié pendant le choix : rien n’a été ajouté.';
          return;
        }
      } else if (first.choose) {
        await askProfile(doc, loc, buttons, status, full);
        return;
      } else if (first.error) {
        status.textContent = first.error;
        return;
      }
      const profile = chosen ?? first.profile;
      // Mode court : arrêt dès qu'une note « down » déjà importée (source « import ») pour ce profil, tous statuts.
      // Capture ou adoption ne prouvent pas l'historique plus ancien. File vide : jamais d'arrêt.
      let shouldStop = null;
      if (!full) {
        const known = new Set(
          (await storage.loadQueue()).entries.filter((e) => e.profileId === profile.id && e.source === 'import').map((e) => e.netflixId),
        );
        shouldStop = (ratings) => ratings.some((r) => r.rating === 'down' && known.has(r.netflixId));
      }
      const stop = {};
      const complete = await loadAllRows(doc, shouldStop, stop);
      // Nouveau contrôle après chargement : discordance ou changement de profil pendant l'import, rien écrit.
      const after = checkProfile(doc, loc);
      if (after.error) {
        status.textContent = after.error;
        return;
      }
      const sameProfile = chosen ? after.choose : after.profile?.id === profile.id;
      if (!sameProfile) {
        status.textContent = 'Profil changé pendant l’import, rien n’a été ajouté.';
        return;
      }
      // Ordre DOM supposé du plus récent au plus ancien (ratedAt absent), à vérifier sur Netflix réel.
      const ratings = selectors.readRatings(doc);
      let result;
      await storage.updateQueue((q) => {
        result = queueLib.importDownRatings(q, ratings, profile, new Date().toISOString());
        return result.queue;
      });
      const bilan = `${compte(result.added, 'titre ajouté', 'titres ajoutés')}, ${compte(result.skipped, 'ignoré', 'ignorés')}`;
      if (stop.stopped) status.textContent = `${bilan}. Arrêt aux titres déjà connus.`;
      else status.textContent = complete ? bilan : `${bilan}. Import peut-être incomplet : relancer le bouton.`;
    } catch (err) {
      status.textContent = `Import impossible : ${err?.message ?? err}`;
      console.warn(`[NetflixCleaner] import : ${err?.message ?? err}`);
    } finally {
      buttons.forEach((b) => {
        b.disabled = false;
      });
    }
  }

  // Insère les boutons (court puis complet) et leur zone de statut après l'onglet de l'historique (createElement, jamais innerHTML).
  function mountButton(doc, anchor, loc) {
    const wrap = doc.createElement('div');
    wrap.setAttribute(MOUNT_ATTR, '');
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = 'Importer mes pouces vers le bas';
    const fullButton = doc.createElement('button');
    fullButton.type = 'button';
    fullButton.textContent = 'Import complet';
    const buttons = [button, fullButton];
    const status = doc.createElement('span');
    status.setAttribute('role', 'status');
    wrap.append(button, ' ', fullButton, ' ', status);
    anchor.after(wrap);
    button.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      runImport(doc, loc, buttons, status);
    });
    fullButton.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      runImport(doc, loc, buttons, status, null, true);
    });
  }

  // Ancrage absent : attente bornée par MutationObserver, puis null.
  function waitForAnchor(doc) {
    const found = selectors.findRatingsAnchor(doc);
    if (found) return Promise.resolve(found);
    return new Promise((resolve) => {
      const finish = (el) => {
        observer.disconnect();
        clearTimeout(timer);
        resolve(el);
      };
      const observer = new MutationObserver(() => {
        const el = selectors.findRatingsAnchor(doc);
        if (el) finish(el);
      });
      const timer = setTimeout(() => finish(null), ANCHOR_TIMEOUT_MS);
      observer.observe(doc.documentElement, { childList: true, subtree: true });
    });
  }

  // main.js relance l'initialisation tant qu'elle renvoie false : le bouton n'est inséré qu'une fois.
  // Renvoie true si le bouton est monté ou déjà présente, false si l'ancre n'est pas venue à temps.
  async function initImport(doc, loc) {
    const anchor = await waitForAnchor(doc);
    if (!anchor) return false;
    if (doc.querySelector(`[${MOUNT_ATTR}]`)) return true;
    mountButton(doc, anchor, loc);
    return true;
  }

  const api = { initImport, settings };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).import = api;
})();
