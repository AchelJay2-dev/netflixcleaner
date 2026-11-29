// Menu de l'extension : file par profil, retrait d'une entrée, ouverture des restrictions du profil.
// Construction du DOM par createElement et textContent uniquement : les titres viennent de Netflix.
(() => {
  'use strict';

  const queueLib = globalThis.NB.queue;
  const storage = globalThis.NB.storage;
  const selectors = globalThis.NB.selectors;

  const STATUS_LABELS = { pending: 'en attente', not_found: 'introuvable', ambiguous: 'ambigu' };
  const PROFILE_REQUEST = 'netflixcleaner:get-active-profile';
  const PROFILE_ID = /^[A-Za-z0-9_-]{8,64}$/;
  const ASK_TIMEOUT_MS = 1500;

  // Erreur visible dans le popup, et journalisée pour le débogage.
  function showError(doc, text, err) {
    const reason = err?.message ?? err;
    doc.getElementById('message').textContent = `${text} : ${reason}`;
    console.warn(`[NetflixCleaner] popup : ${reason}`);
  }

  // Retire l'entrée de la file puis réaffiche la file enregistrée.
  async function removeAndRender(doc, profileId, netflixId) {
    try {
      const next = await storage.updateQueue((q) => queueLib.removeEntry(q, profileId, netflixId).queue);
      renderPopup(doc, next);
    } catch (err) {
      showError(doc, 'Retrait impossible', err);
    }
  }

  // Tri du plus récent au plus ancien ; date invalide comptée pour 0, à égalité l'ordre de la file est conservé.
  const recentFirst = (key) => (a, b) => (Date.parse(b[key]) || 0) - (Date.parse(a[key]) || 0);

  // Date de tri des titres bannis : appliedAt pour « applied », ratedAt pour « not_found ».
  const bannedDate = (e) => Date.parse(e.status === 'applied' ? e.appliedAt : e.ratedAt) || 0;

  // Entrée avec libellé et bouton « Retirer » (gardé isTrusted).
  function renderRemovableItem(doc, e, labelText) {
    const item = doc.createElement('li');
    const label = doc.createElement('span');
    label.textContent = labelText;
    const remove = doc.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Retirer';
    remove.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      removeAndRender(doc, e.profileId, e.netflixId);
    });
    item.append(label, ' ', remove);
    return item;
  }

  // Bouton d'ouverture des restrictions d'un profil, placé en tête de popup.
  function renderRestrictionsButton(doc, summary) {
    const name = summary.profileName || summary.profileId;
    const open = doc.createElement('button');
    open.type = 'button';
    open.textContent = `Ouvrir les restrictions de ${name}`;
    open.addEventListener('click', (event) => {
      if (!event.isTrusted) return;
      browser.tabs
        .create({ url: selectors.restrictionsUrl(summary.profileId) })
        .catch((err) => showError(doc, 'Ouverture impossible', err));
    });
    return open;
  }

  // Bloc d'un profil : compteurs, titres à bannir (plus récents d'abord) avec leur statut, titres déjà bannis repliés.
  function renderProfile(doc, queue, summary) {
    const name = summary.profileName || summary.profileId;
    const section = doc.createElement('section');
    section.dataset.nbProfile = summary.profileId;

    const heading = doc.createElement('h2');
    heading.textContent = name;

    const counts = doc.createElement('p');
    counts.textContent = `En attente : ${summary.pending}, Introuvables : ${summary.notFound}, Ambigus : ${summary.ambiguous}, Appliqués : ${summary.applied}`;

    const subtitle = doc.createElement('h3');
    subtitle.textContent = 'À bannir';

    const list = doc.createElement('ul');
    // « À bannir » : les introuvables sont bannis, ils passent dans « Déjà bannis ».
    const toBan = queueLib
      .entriesToApply(queue, summary.profileId)
      .filter((e) => e.status !== 'not_found')
      .sort(recentFirst('ratedAt'));
    if (toBan.length === 0) {
      const empty = doc.createElement('li');
      empty.textContent = 'Aucun titre à bannir.';
      list.append(empty);
    }
    for (const e of toBan) list.append(renderRemovableItem(doc, e, `${e.title} (${STATUS_LABELS[e.status] ?? e.status})`));

    section.append(heading, counts, subtitle, list);

    // « Déjà bannis » : appliqués (appliedAt) et introuvables (ratedAt), du plus récent au plus ancien.
    const banned = queue.entries
      .filter((e) => e.profileId === summary.profileId && (e.status === 'applied' || e.status === 'not_found'))
      .sort((a, b) => bannedDate(b) - bannedDate(a));
    if (banned.length > 0) {
      const details = doc.createElement('details');
      const foldSummary = doc.createElement('summary');
      foldSummary.textContent = `Déjà bannis (${banned.length})`;
      const bannedList = doc.createElement('ul');
      for (const e of banned) {
        bannedList.append(
          e.status === 'applied'
            ? Object.assign(doc.createElement('li'), { textContent: e.title })
            : renderRemovableItem(doc, e, `${e.title} (${STATUS_LABELS[e.status]})`),
        );
      }
      details.append(foldSummary, bannedList);
      section.append(details);
    }
    return section;
  }

  // Affiche la file : boutons des restrictions, un bloc par profil, ou un message si elle est vide.
  function renderPopup(doc, queue) {
    const message = doc.getElementById('message');
    const profiles = doc.getElementById('profiles');
    const summaries = queueLib.summarize(queue);
    message.textContent = queue.entries.length === 0 ? 'Aucun titre en file.' : '';
    doc.getElementById('restrictions-actions').replaceChildren(...summaries.map((s) => renderRestrictionsButton(doc, s)));
    profiles.replaceChildren(...summaries.map((s) => renderProfile(doc, queue, s)));
  }

  // Demande l'id crédible à l'onglet actif (frame principal) ; null si réponse absente, invalide ou en retard.
  async function askActiveProfileId(tabId) {
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(null), ASK_TIMEOUT_MS);
    });
    try {
      const reply = await Promise.race([
        browser.tabs.sendMessage(tabId, { type: PROFILE_REQUEST }, { frameId: 0 }),
        timeout,
      ]);
      return typeof reply?.id === 'string' && PROFILE_ID.test(reply.id) ? reply.id : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Drapeau : un seul appel à la fois, pour qu’un double clic n’ouvre pas deux onglets.
  let busy = false;

  // Ouvre l'historique du profil actif vérifié ; sinon propose un choix parmi les profils connus.
  async function openActiveHistory(doc) {
    if (busy) return undefined;
    busy = true;
    const message = doc.getElementById('message');
    message.textContent = 'Vérification du profil actif…';
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      const id = tab?.id == null ? null : await askActiveProfileId(tab.id);
      if (id) {
        doc.getElementById('profile-choice')?.remove();
        return await openHistory(doc, id);
      }
      const known = queueLib.summarize(await storage.loadQueue()).filter((p) => PROFILE_ID.test(p.profileId));
      if (known.length === 0) {
        message.textContent = 'Profil actif non vérifié. Ouvre Netflix sur la page d’un profil.';
        return undefined;
      }
      showProfileChoice(doc, known);
      message.textContent = 'Profil actif non vérifié. Choisis explicitement un profil.';
      return undefined;
    } catch (err) {
      showError(doc, 'Historique non ouvert', err);
      return undefined;
    } finally {
      busy = false;
    }
  }

  // Choix explicite parmi les profils connus, placé avant la liste (remplacé à chaque demande).
  // Première option vide : aucun profil n'est choisi par défaut.
  function showProfileChoice(doc, known) {
    doc.getElementById('profile-choice')?.remove();
    const box = doc.createElement('div');
    box.id = 'profile-choice';
    const select = doc.createElement('select');
    select.setAttribute('aria-label', 'Choisir un profil connu');
    const placeholder = doc.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choisis un profil';
    select.append(placeholder);
    for (const p of known) {
      const option = doc.createElement('option');
      option.value = p.profileId;
      option.textContent = p.profileName || p.profileId;
      select.append(option);
    }
    const open = doc.createElement('button');
    open.type = 'button';
    open.textContent = 'Ouvrir l’historique du profil choisi';
    open.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      if (select.value === '') {
        doc.getElementById('message').textContent = 'Choisis un profil dans la liste.';
        return;
      }
      open.disabled = true;
      Promise.resolve(openHistory(doc, select.value)).finally(() => { open.disabled = false; });
    });
    box.append(select, ' ', open);
    doc.getElementById('profiles').before(box);
  }

  // Route historique construite après validation stricte de l'id.
  function openHistory(doc, id) {
    if (!PROFILE_ID.test(id)) return showError(doc, 'Historique non ouvert', 'Identifiant de profil invalide');
    return browser.tabs
      .create({ url: `https://www.netflix.com/settings/rated/${encodeURIComponent(id)}` })
      .then(() => {
        doc.getElementById('message').textContent = 'Historique ouvert.';
      })
      .catch((err) => showError(doc, 'Ouverture impossible', err));
  }

  async function init(doc) {
    // Conteneur des boutons de restrictions, placé avant le bouton d'historique (rempli par renderPopup).
    const restrictionsActions = doc.createElement('div');
    restrictionsActions.id = 'restrictions-actions';
    doc.getElementById('profiles').before(restrictionsActions);
    const historyButton = doc.createElement('button');
    historyButton.id = 'open-active-history';
    historyButton.type = 'button';
    historyButton.textContent = 'Ouvrir l’historique du profil actif';
    historyButton.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      openActiveHistory(doc);
    });
    doc.getElementById('profiles').before(historyButton);
    try {
      renderPopup(doc, await storage.loadQueue());
    } catch (err) {
      showError(doc, 'Impossible de lire la file', err);
    }
  }

  const api = { renderPopup, openActiveHistory };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    (globalThis.NB ??= {}).popup = api;
    init(document);
  }
})();
