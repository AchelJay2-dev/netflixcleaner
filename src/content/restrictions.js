// Préparation des titres en attente sur « Restrictions en matière de programmes ».
// L'extension saisit les titres et clique les propositions ; l'utilisateur vérifie puis enregistre.
// Jamais de clic sur Enregistrer ni sur un bouton de retrait.
(() => {
  'use strict';

  const selectors = typeof require === 'function' ? require('../dom/selectors.js') : globalThis.NB.selectors;
  const normalizer = typeof require === 'function' ? require('../lib/normalize.js') : globalThis.NB.normalize;
  const queueLib = typeof require === 'function' ? require('../lib/queue.js') : globalThis.NB.queue;
  const preparation = typeof require === 'function' ? require('../lib/preparation.js') : globalThis.NB.preparation;
  const storage = typeof require === 'function' ? require('../lib/storage.js') : globalThis.NB.storage;

  // Garde-fous : au plus 200 clics sur « Voir plus ». Attentes bornées ; délais modifiables pour les tests.
  const MAX_SHOW_MORE_CLICKS = 200;
  // Marque du bandeau : sert à ne l'insérer qu'une fois.
  const MOUNT_ATTR = 'data-nb-restrictions';
  // Profil auquel le bandeau appartient : un changement de profil le remonte.
  const PROFILE_ATTR = 'data-nb-profile';
  const settings = {
    waitMs: 10000,
    showMoreDelayMs: 1000,
    clearWaitMs: 1500,
    proposalsWaitMs: 4000,
    pollMs: 100,
  };
  // Une seule boucle de préparation par profil à la fois (demandes concurrentes ignorées).
  const flight = preparation.createSingleFlight();
  // Instance unique de stockage, créée au premier usage (browser.storage absent au chargement sous Node).
  let storeInstance = null;
  const store = () => (storeInstance ??= storage.createStorage());
  // Observateur du bandeau courant : un seul à la fois, arrêté au remplacement du bandeau ou hors page des restrictions.
  let bannerObserver = null;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const key = (title) => normalizer.normalizeTitle(title);
  // Accord simple : « 1 titre », « 6 titres », « 0 titre ».
  const plural = (n) => (n > 1 ? 'titres' : 'titre');

  // Sonde interrogée à l'appel puis à chaque mutation : première valeur vraie, sinon null après settings.waitMs.
  function waitFor(doc, probe) {
    const found = probe();
    if (found) return Promise.resolve(found);
    return new Promise((resolve) => {
      const finish = (value) => {
        observer.disconnect();
        clearTimeout(timer);
        resolve(value);
      };
      const observer = new MutationObserver(() => {
        const value = probe();
        if (value) finish(value);
      });
      const timer = setTimeout(() => finish(null), settings.waitMs);
      observer.observe(doc.documentElement, { childList: true, subtree: true });
    });
  }

  // Sonde interrogée toutes les settings.pollMs jusqu'à timeoutMs : valeur vraie, sinon dernière valeur fausse.
  async function poll(probe, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const value = probe();
      if (value || Date.now() >= deadline) return value;
      await sleep(settings.pollMs);
    }
  }

  // Pilote DOM de runPreparation. Chaque étape relit le DOM : Netflix peut redessiner la page.
  function createDomDriver(doc, profileId, addedThisVisit = []) {
    let typed = '';
    let typedInput = null;
    let shown = [];
    // Champ absent : erreur fatale, la préparation s'arrête (les issues déjà obtenues sont conservées).
    const field = () => {
      const input = selectors.findRestrictionInput(doc, profileId);
      if (!input) throw Object.assign(new Error('champ de recherche introuvable'), { fatal: true });
      return input;
    };
    // Liste liée au champ (aria-controls) présente dans la page.
    const hasListbox = (input) => {
      const id = input.getAttribute('aria-controls');
      return Boolean(id && doc.getElementById(id));
    };
    return {
      // Vrai si la liste est vidée ; faux si des propositions restent (résultat périmé).
      async clear() {
        selectors.setInputValue(field(), '');
        return poll(() => selectors.readProposals(doc).length === 0, settings.clearWaitMs);
      },
      async type(title) {
        typed = title;
        typedInput = field();
        typedInput.focus();
        selectors.setInputValue(typedInput, title);
      },
      // Valeur du champ lue avec les propositions : runPreparation ignore celles d'une requête périmée.
      // Vide confirmé seulement si le champ saisi est toujours connecté et identique au champ courant,
      // que la liste existe et qu'aucune proposition n'apparaît. Ce signal reste à confirmer dans Firefox réel :
      // sinon ready vaut false et l'issue est une erreur, jamais une absence (aucune pause).
      async waitProposals() {
        await poll(() => {
          shown = selectors.readProposals(doc);
          return shown.some((p) => key(p.title) === key(typed));
        }, settings.proposalsWaitMs);
        const current = selectors.findRestrictionInput(doc, profileId);
        const ready = Boolean(typedInput && typedInput.isConnected && typedInput === current && hasListbox(typedInput));
        shown = selectors.readProposals(doc);
        return {
          value: typedInput ? typedInput.value : '',
          proposals: shown.map(({ title, netflixId }) => ({ title, netflixId })),
          ready,
        };
      },
      // Relit la liste au clic : même netflixId (ou même index sans id), élément encore dans la page.
      async pick(index) {
        const target = shown[index];
        if (!target) throw new Error('proposition absente');
        const now = selectors.readProposals(doc);
        const same = target.netflixId !== null ? now.find((p) => p.netflixId === target.netflixId) : now[index];
        if (!same?.element?.isConnected) throw new Error('proposition périmée');
        same.element.click();
        // Ajout fait pendant cette visite : un second passage après erreur ne le reclique pas.
        addedThisVisit.push({ title: target.title, netflixId: target.netflixId });
      },
    };
  }

  // Bandeau : compteur, bouton, statut, état de pause, reprise et bilan (createElement et textContent, jamais innerHTML).
  // Inséré avant les onglets, hors du panneau qui change à chaque onglet.
  function mountBanner(doc, anchor, profileId) {
    const wrap = doc.createElement('div');
    wrap.setAttribute(MOUNT_ATTR, '');
    wrap.setAttribute(PROFILE_ATTR, profileId);
    const count = doc.createElement('span');
    const button = doc.createElement('button');
    button.type = 'button';
    button.disabled = true;
    const status = doc.createElement('span');
    status.setAttribute('role', 'status');
    // Ancien stock en pause : état lisible et reprise explicite (masquée tant que la pause n'est pas active).
    const pauseInfo = doc.createElement('span');
    const resume = doc.createElement('button');
    resume.type = 'button';
    resume.textContent = 'Reprendre l’ancien stock';
    resume.hidden = true;
    const report = doc.createElement('div');
    // Relance de la lecture du champ : masqué tant que le champ n'a pas été trouvé.
    const retry = doc.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Réessayer';
    retry.hidden = true;
    wrap.append(count, ' ', button, ' ', status, pauseInfo, ' ', resume, report, retry);
    anchor.before(wrap);
    return { wrap, button, count, status, pauseInfo, resume, report, retry, pending: null };
  }

  // Réinsère le même bandeau (même nœud, mêmes écouteurs) s'il a été retiré, sans doublon.
  function keepBanner(doc, profileId, ui) {
    if (ui.wrap.isConnected || doc.querySelector(`[${MOUNT_ATTR}]`)) return;
    const anchor = selectors.findRestrictionsBannerAnchor(doc, profileId);
    if (anchor) anchor.before(ui.wrap);
  }

  // Titres réellement traités par la prochaine préparation (captures puis ancien stock si non en pause),
  // examinés exclus. Même calcul pour le compteur du bouton et pour runPrepare.
  function toProcess(queue, profileId, state) {
    // « Introuvable » = banni : jamais recherché à nouveau.
    const open = queueLib
      .entriesToApply(queue, profileId)
      .filter((e) => e.status !== 'not_found' && !state.examinedIds.includes(e.netflixId));
    const captures = open.filter((e) => e.source === 'capture');
    const backlog = state.paused ? [] : open.filter((e) => e.source !== 'capture');
    return { ordered: [...captures, ...backlog], backlog };
  }

  // Compteur, bouton et état de pause d'après la file et l'état du profil.
  function showCount(ui, queue, profileId, state) {
    const { ordered } = toProcess(queue, profileId, state);
    const n = ordered.length;
    ui.pending = n;
    ui.count.textContent = `${n} ${plural(n)} en attente pour ce profil`;
    ui.button.textContent = `Préparer ${n} ${plural(n)}`;
    ui.button.disabled = n === 0;
    const rest = queueLib
      .entriesToApply(queue, profileId)
      .filter((e) => e.source !== 'capture' && e.status !== 'not_found' && !state.examinedIds.includes(e.netflixId)).length;
    ui.pauseInfo.textContent = state.paused ? `Ancien stock en pause : ${rest} ${plural(rest)} restant${rest > 1 ? 's' : ''}` : '';
    ui.resume.hidden = !state.paused;
  }

  // Bilan par rubrique, puis rappel avant l'enregistrement par Netflix.
  function showReport(doc, report, results) {
    const bilan = preparation.buildReport(results);
    const rubriques = [
      ['Préparés', bilan.prepared],
      ['Déjà présents', bilan.already],
      ['Introuvables', bilan.notFound],
      ['Ambigus', bilan.ambiguous],
      ['Erreurs techniques', bilan.error],
      ['Résultats périmés', bilan.stale],
    ];
    const lignes = rubriques.map(([label, items]) => {
      const p = doc.createElement('p');
      p.textContent = `${label} (${items.length}) : ${items.length ? items.map((r) => r.title).join(', ') : 'aucun'}`;
      return p;
    });
    const rappel = doc.createElement('p');
    rappel.textContent = 'Titres ajoutés aux restrictions par Netflix au fil de la préparation.';
    report.replaceChildren(...lignes, rappel);
  }

  // Champ présent : rien à faire. Sinon clic sur l'onglet (bandeau remis en place), puis attente du champ.
  async function openSearchInput(doc, profileId, ui) {
    const present = selectors.findRestrictionInput(doc, profileId);
    if (present) return present;
    const tab = await waitFor(doc, () => selectors.findRestrictionsTab(doc, profileId));
    if (!tab) return null;
    tab.click();
    keepBanner(doc, profileId, ui);
    return waitFor(doc, () => selectors.findRestrictionInput(doc, profileId));
  }

  // Déplie « Voir plus » tant qu'il ajoute des titres. Renvoie { complete: true } si le bouton est absent
  // (liste courte) ou disparaît après dépliage ; sinon { complete: false } (liste incomplète, aucune absence conclue).
  async function expandRestrictedList(doc, profileId) {
    for (let i = 0; i < MAX_SHOW_MORE_CLICKS; i += 1) {
      const button = selectors.findRestrictedShowMore(doc);
      if (!button) return { complete: true };
      const before = selectors.readRestrictedTitles(doc, profileId).length;
      button.click();
      // Poll jusqu'à ce que le nombre de titres augmente ou que le bouton disparaisse, borné par showMoreDelayMs.
      const increased = await poll(
        () => selectors.readRestrictedTitles(doc, profileId).length > before || !selectors.findRestrictedShowMore(doc),
        settings.showMoreDelayMs,
      );
      if (!increased) {
        return { complete: false };
      }
    }
    return { complete: false };
  }

  // Lit la file, prépare les titres en attente, puis enregistre les issues, la pause éventuelle et le bilan.
  // Erreur fatale en cours de boucle : les issues déjà obtenues sont enregistrées et l'interruption est signalée (M6).
  // Autre erreur : message visible et journal, aucune écriture.
  async function runPrepare(doc, loc, profileId, ui, addedThisVisit) {
    const { button, status, report } = ui;
    button.disabled = true;
    ui.resume.disabled = true;
    status.textContent = 'Préparation en cours…';
    report.replaceChildren();
    try {
      const queue = await storage.loadQueue();
      const state = await store().readProfile(profileId);
      const { ordered, backlog } = toProcess(queue, profileId, state);
      const restricted = selectors.readRestrictedTitles(doc, profileId);
      let results = [];
      let stopped = false;
      let failure = null;
      try {
        // Titres ajoutés dans le formulaire pendant cette visite : non recliqués, comptés « déjà présents ».
        ({ results, stopped } = await preparation.runPreparation(
          ordered,
          [...restricted, ...addedThisVisit],
          createDomDriver(doc, profileId, addedThisVisit),
        ));
      } catch (err) {
        if (!err?.fatal) throw err;
        results = err.results ?? [];
        failure = err;
      }
      const current = selectors.readActiveProfile(doc, loc);
      if (!current || current.id !== profileId) {
        status.textContent = 'Profil changé pendant la préparation : rien n’a été enregistré dans la file.';
        return;
      }
      // Examinés : seuls les titres de l'ancien stock dont l'issue est « pas trouvé ». Les « préparés » restent
      // traitables à la visite suivante, tant qu'ils ne sont pas réconciliés.
      const backlogIds = new Set(backlog.map((e) => e.netflixId));
      const examinedIds = [
        ...state.examinedIds,
        ...results.filter((r) => backlogIds.has(r.netflixId) && r.outcome === 'not_found').map((r) => r.netflixId),
      ];
      await store().updateProfile(profileId, stopped ? { paused: true, examinedIds } : { examinedIds });
      const next = await storage.updateQueue((q) => preparation.applyOutcomes(q, profileId, results));
      showCount(ui, next, profileId, await store().readProfile(profileId));
      showReport(doc, report, results);
      const finalStatus = failure ? `Préparation interrompue : ${failure.message}` : 'Préparation terminée.';

      // Relecture de la liste pour rapprocher les titres ajoutés par Netflix pendant la préparation.
      // Sautée après une interruption. Bouton désactivé pendant ce rechargement : un clic serait ignoré par le single-flight.
      // load ne lève pas d'erreur (quiet : statut inchangé) ; le compteur est déjà à jour.
      if (!failure && selectors.readActiveProfile(doc, loc)?.id === profileId) {
        button.disabled = true;
        status.textContent = 'Mise à jour de la liste des restrictions…';
        await ui.load(true);
      }
      status.textContent = finalStatus;
    } catch (err) {
      status.textContent = `Préparation impossible : ${err?.message ?? err}`;
      console.warn(`[NetflixCleaner] restrictions : ${err?.message ?? err}`);
    } finally {
      button.disabled = ui.pending === 0;
      ui.resume.disabled = false;
    }
  }

  // main.js relance l'initialisation à chaque retour sur la page : le bandeau n'est inséré qu'une fois.
  // Le bandeau est posé avant le clic sur l'onglet, car seul le panneau de l'onglet actif est monté.
  // Renvoie true si le bandeau est monté ou déjà présent, false si profil ou ancre manquent (relance par main.js).
  async function initRestrictions(doc, loc) {
    const profile = selectors.readActiveProfile(doc, loc);
    if (!profile) return false;
    // Bandeau d'un autre profil : retiré, il sera remonté pour le profil actif.
    const mounted = doc.querySelector(`[${MOUNT_ATTR}]`);
    if (mounted && mounted.getAttribute(PROFILE_ATTR) !== profile.id) {
      bannerObserver?.disconnect();
      mounted.remove();
    }
    const anchor = await waitFor(doc, () => selectors.findRestrictionsBannerAnchor(doc, profile.id));
    if (!anchor) return false;
    if (doc.querySelector(`[${MOUNT_ATTR}]`)) return true;
    const ui = mountBanner(doc, anchor, profile.id);
    const addedThisVisit = [];

    // Chargement initial : afficher le compteur et le statut de lecture avant de lancer load().
    try {
      const queue = await storage.loadQueue();
      const state = await store().readProfile(profile.id);
      ui.status.textContent = 'Lecture de la liste des restrictions…';
      showCount(ui, queue, profile.id, state);
      // Préparer et Reprendre restent désactivés jusqu'à la fin de la lecture (load les réactive).
      ui.button.disabled = true;
      ui.resume.disabled = true;
    } catch (err) {
      console.warn(`[NetflixCleaner] restrictions : ${err?.message ?? err}`);
    }

    // Bandeau persistant : observateur qui réinsère le bandeau si Netflix le retire, tant que la page reste celle des restrictions.
    const observer = new MutationObserver(() => {
      if (!selectors.isRestrictionsPage(loc)) {
        observer.disconnect();
      } else if (!ui.wrap.isConnected) {
        keepBanner(doc, profile.id, ui);
      }
    });
    bannerObserver?.disconnect();
    bannerObserver = observer;
    observer.observe(doc.documentElement, { childList: true, subtree: true });

    ui.button.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      flight.run(profile.id, () => runPrepare(doc, loc, profile.id, ui, addedThisVisit));
    });
    // Reprise explicite de l'ancien stock : seul endroit où la pause est levée, puis préparation.
    ui.resume.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      flight.run(profile.id, async () => {
        try {
          await store().updateProfile(profile.id, { paused: false });
        } catch (err) {
          ui.status.textContent = `Reprise impossible : ${err?.message ?? err}`;
          return;
        }
        await runPrepare(doc, loc, profile.id, ui, addedThisVisit);
      });
    });
    // Lecture de la liste ; champ absent ou erreur : message et bouton « Réessayer ».
    // Si quiet est true (rechargement après préparation), aucun message de status n'est écrit ; les erreurs restent journalisées.
    // loadRan indique à initRestrictions si ce bandeau a déjà lancé sa propre lecture.
    let loadRan = false;
    const load = async (quiet = false) => {
      loadRan = true;
      try {
        if (!(await openSearchInput(doc, profile.id, ui))) {
          if (!quiet) {
            ui.status.textContent = 'Champ de recherche introuvable : rien n’a été fait.';
            ui.retry.hidden = false;
          }
          return;
        }
        ui.retry.hidden = true;
        const { complete } = await expandRestrictedList(doc, profile.id);
        const restricted = selectors.readRestrictedTitles(doc, profile.id);
        const nowIso = new Date().toISOString();
        const next = await storage.updateQueue((q) => {
          const reconciled = preparation.reconcileApplied(q, profile.id, restricted, nowIso, { complete }).queue;
          return preparation.adoptRestricted(reconciled, profile, restricted, nowIso, { complete }).queue;
        });
        showCount(ui, next, profile.id, await store().readProfile(profile.id));
        ui.resume.disabled = false;
        // Statut du chargement initial vidé seulement une fois la liste lue et le compteur à jour.
        if (!quiet) ui.status.textContent = '';
      } catch (err) {
        // Erreur journalisée dans tous les cas ; hors mode quiet, message visible et Réessayer pour relancer la lecture.
        if (!quiet) {
          ui.status.textContent = `Initialisation impossible : ${err?.message ?? err}`;
          ui.retry.hidden = false;
        }
        console.warn(`[NetflixCleaner] restrictions : ${err?.message ?? err}`);
      }
    };
    // Passer load via ui pour l'accès depuis runPrepare.
    ui.load = load;
    // Une seule clé de vol par profil : Préparer, Reprendre, Réessayer et la lecture initiale ne se chevauchent pas.
    ui.retry.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      flight.run(profile.id, load);
    });
    // Le vol en cours peut être celui de l'ancien bandeau du même profil : sa lecture ne vaut pas la nôtre.
    await flight.run(profile.id, load);
    if (!loadRan) await flight.run(profile.id, load);
    return true;
  }

  const api = { initRestrictions, createDomDriver, settings };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).restrictions = api;
})();
