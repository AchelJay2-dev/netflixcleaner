// Seul module qui touche au DOM de Netflix. Sélecteurs fondés sur data-uia, aria et les liens
// /title/<id> (pages d'origine et valeurs attendues : fixtures/README.md).
(() => {
  'use strict';

  // Chemins des pages de réglages : page d'origine /settings/rated/<id> et /settings/restrictions/<id>.
  const RATED_PATH = /^\/settings\/rated\/([^/]+)$/;
  const RESTRICTIONS_PATH = /^\/settings\/restrictions\/([^/]+)$/;
  // Conteneur de modale : mini-modale du catalogue et fiche détaillée (catalog-hover, title-detail).
  const MODAL_SELECTOR = '[data-uia^="modal-motion-container-"]';
  const DETAIL_MODAL_SELECTOR = '[data-uia="modal-motion-container-DETAIL_MODAL"]';
  // Ligne de l'historique d'évaluations (ratings-history).
  const ROW_SELECTOR = '[data-uia="rating-history-page+list-item"]';
  // Lien du titre dans une ligne de l'historique (ratings-history).
  const ROW_TITLE_LINK = '[data-uia="rating-history-page+list-item+description+title-link"]';
  // Champ de recherche des restrictions de programmes (restrictions, restrictions-proposals).
  const SEARCH_INPUT = 'input[data-uia="parental-controls+title-restrictions+search"]';
  // Préfixe des items de titres restreints (restrictions).
  const RESTRICTED_ITEM_PREFIX = 'parental-controls+title-restrictions+restricted-titles-list+item-';

  // Boutons de note : data-uia -> kind. Les variantes « rated » sont les boutons de la note active.
  const RATING_KINDS = {
    // Sélecteur de note de la modale (catalogue, fiche).
    'thumbs-down-button': 'down',
    'thumbs-down-rated-button': 'down',
    'thumbs-up-button': 'up',
    'thumbs-up-rated-button': 'up',
    'thumbs-wayup-button': 'love',
    'thumbs-wayup-rated-button': 'love',
    // Historique d'évaluations.
    'rating-history-page+list-item+thumbs-down-btn': 'down',
    'rating-history-page+list-item+thumbs-up-btn': 'up',
    'rating-history-page+list-item+thumbs-way-up-btn': 'love',
  };
  const RATING_SELECTOR = Object.keys(RATING_KINDS).map((u) => `[data-uia="${u}"]`).join(', ');

  // Ligne d'historique : suffixe du bouton de chaque note.
  const ROW_KINDS = { down: 'thumbs-down-btn', up: 'thumbs-up-btn', love: 'thumbs-way-up-btn' };

  // Icône du bouton thumbs-rate-button de la modale ; l'ordre compte (ThumbsUpTwoFill avant ThumbsUpFill).
  const MODAL_ICONS = [
    [/^ThumbsDownFill/, 'down'],
    [/^ThumbsUpTwoFill/, 'love'],
    [/^ThumbsUpFill/, 'up'],
    [/^ThumbsUp/, 'none'],
  ];

  // decodeURIComponent sans lever d'exception ; null si la séquence est invalide.
  const decode = (s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return null;
    }
  };

  // Identifiant tiré d'une URL ; null si le chemin ne correspond pas.
  const idFrom = (re, loc) => {
    const m = re.exec(loc.pathname);
    return m ? decode(m[1]) : null;
  };

  // Identifiant de /title/<id> dans une URL (href relatif ou absolu).
  const titleIdFrom = (href) => {
    const m = /\/title\/(\d+)/.exec(href || '');
    return m ? m[1] : null;
  };

  // Identifiant de la fiche : /title/<id> ou ?jbv=<id> dans l'URL de la page.
  function idFromLocation(loc) {
    const m = /\/title\/(\d+)/.exec(loc.pathname) ?? /[?&]jbv=(\d+)/.exec(loc.search);
    return m ? m[1] : null;
  }

  function titleInfo(id, title) {
    return id && title ? { netflixId: id, title } : null;
  }

  function onRestrictionsPage(doc, profileId) {
    const id = idFrom(RESTRICTIONS_PATH, doc.location);
    return id !== null && id === profileId;
  }

  // Profil du catalogue : lien « transférer le profil » du menu de profil.
  function catalogProfileId(doc) {
    const link = doc.querySelector('a[data-uia="navigation+profile-menu+transfer-profile"]');
    const m = link && /\/account\/profile\/transfer\/([^/?#]+)/.exec(link.getAttribute('href'));
    return m ? decode(m[1]) : null;
  }

  // Repli : localStorage.MDX_PROFILEID = {"id": "<profileId>", ...}. Lecture protégée.
  function storedProfileId(doc) {
    try {
      const id = JSON.parse(doc.defaultView.localStorage.getItem('MDX_PROFILEID')).id;
      return typeof id === 'string' && id !== '' ? id : null;
    } catch {
      return null;
    }
  }

  // Nom du profil : alt de l'avatar du menu, sinon « Pour <nom> » sous le titre des réglages.
  function readProfileName(doc) {
    const avatar = doc.querySelector('img[data-uia="navigation+profile-menu+Avatar"]');
    if (avatar && avatar.alt.trim()) return avatar.alt.trim();
    const sub = doc.querySelector('[data-uia$="+nested-page-nav+title+TitleBlock+Subtitle"]');
    return sub ? sub.textContent.trim().replace(/^Pour\s+/, '') : '';
  }

  // Identifiant crédible seulement : URL de réglages ou lien du menu, sans repli localStorage. Null sinon.
  function readCredibleProfileId(doc, loc) {
    return idFrom(RATED_PATH, loc) ?? idFrom(RESTRICTIONS_PATH, loc) ?? catalogProfileId(doc);
  }

  function readActiveProfile(doc, loc) {
    const id =
      idFrom(RATED_PATH, loc) ??
      idFrom(RESTRICTIONS_PATH, loc) ??
      catalogProfileId(doc) ??
      storedProfileId(doc);
    if (!id) return null;
    return { id, name: readProfileName(doc) };
  }

  function findRatingButton(target) {
    if (typeof target?.closest !== 'function') return null;
    const btn = target.closest(RATING_SELECTOR);
    if (!btn) return null;
    const container = btn.closest(MODAL_SELECTOR) ?? btn.closest(ROW_SELECTOR);
    if (!container) return null;
    const uia = btn.getAttribute('data-uia');
    const kind = RATING_KINDS[uia];
    // rated : la note est déjà posée (la recliquer la retire). L'historique n'a pas de variante « rated » :
    // l'état se lit sur la ligne, avant le clic (capture).
    const rated = container.matches(ROW_SELECTOR) ? readRatingState(container) === kind : uia.endsWith('-rated-button');
    return { kind, rated, container };
  }

  function readModalState(container) {
    const rate = container.querySelector('[data-uia="thumbs-rate-button"]');
    if (!rate) return null;
    const icon = rate.querySelector('svg[data-icon]')?.getAttribute('data-icon') ?? '';
    const hit = MODAL_ICONS.find(([re]) => re.test(icon));
    if (hit) return hit[1];
    // Icône illisible : la présence du bouton « déjà évalué » fait foi.
    return container.querySelector('[data-uia="thumbs-down-rated-button"]') ? 'down' : null;
  }

  // Ligne d'historique : le bouton dont le span enfant a une classe différente des deux autres est actif.
  function readRowState(row) {
    const classes = {};
    for (const [kind, suffix] of Object.entries(ROW_KINDS)) {
      const span = row.querySelector(`[data-uia="rating-history-page+list-item+${suffix}"] span`);
      if (!span) return null;
      classes[kind] = span.className;
    }
    const { down, up, love } = classes;
    if (down === up && up === love) return 'none';
    if (up === love) return 'down';
    if (down === love) return 'up';
    if (down === up) return 'love';
    return null;
  }

  function readRatingState(container) {
    return container.querySelector('[data-uia="thumbs-rate-button"]')
      ? readModalState(container)
      : readRowState(container);
  }

  function readTitleInfo(container) {
    const row = container.querySelector(ROW_TITLE_LINK);
    if (row) return titleInfo(titleIdFrom(row.getAttribute('href')), row.textContent.trim());
    const link = container.querySelector('a[href*="/title/"]');
    let id = link ? titleIdFrom(link.getAttribute('href')) : null;
    // Fiche détaillée sans lien : l'identifiant vient de l'URL de la page.
    if (!id && container.matches(DETAIL_MODAL_SELECTOR)) {
      id = idFromLocation(container.ownerDocument.defaultView.location);
    }
    const img = container.querySelector('img.previewModal--boxart, img.playerModel--player__storyArt');
    return titleInfo(id, img ? img.alt.trim() : '');
  }

  function isRatingsPage(loc) {
    return RATED_PATH.test(loc.pathname);
  }

  function isRestrictionsPage(loc) {
    return RESTRICTIONS_PATH.test(loc.pathname);
  }

  function restrictionsUrl(profileId) {
    return `https://www.netflix.com/settings/restrictions/${encodeURIComponent(profileId)}`;
  }

  function findLoadMoreButton(doc) {
    return doc.querySelector('[data-uia="rating-history-page+show-more-btn"]');
  }

  // Une entrée par ligne. Ligne illisible : rating null, le consommateur filtre.
  function readRatings(doc) {
    return [...doc.querySelectorAll(ROW_SELECTOR)].map((row) => {
      const info = readTitleInfo(row);
      return {
        netflixId: info ? info.netflixId : null,
        title: info ? info.title : '',
        rating: readRowState(row),
      };
    });
  }

  // Onglets de l'historique : point d'insertion stable du bouton d'import.
  function findRatingsAnchor(doc) {
    return doc.querySelector('[data-uia="rating-history-page+tabbed-layout+tabs"]');
  }

  function findRestrictionInput(doc, profileId) {
    return onRestrictionsPage(doc, profileId) ? doc.querySelector(SEARCH_INPUT) : null;
  }

  // Onglet « Restrictions en matière de programmes » : celui qui pilote le panneau restrictions ; repli sur le second onglet.
  function findRestrictionsTab(doc, profileId) {
    if (!onRestrictionsPage(doc, profileId)) return null;
    return (
      doc.querySelector('[data-uia="parental-controls+tabs+tab"][aria-controls="panel-title-restrictions"]') ??
      doc.querySelectorAll('[data-uia="parental-controls+tabs+tab"]')[1] ??
      null
    );
  }

  // Ancre du bandeau : conteneur des onglets, hors du panneau (seul le panneau de l'onglet actif est monté).
  function findRestrictionsBannerAnchor(doc, profileId) {
    return onRestrictionsPage(doc, profileId) ? doc.querySelector('[data-uia="parental-controls+tabs"]') : null;
  }

  // Propositions : li[role="option"] du listbox désigné par aria-controls du champ.
  function readProposals(doc) {
    const input = doc.querySelector(SEARCH_INPUT);
    const listId = input?.getAttribute('aria-controls');
    const listbox = listId ? doc.getElementById(listId) : null;
    if (!listbox) return [];
    return [...listbox.querySelectorAll('li[role="option"]')].map((el) => {
      const m = /^Video:(.+)$/.exec(el.getAttribute('data-value') || '');
      return {
        title: el.textContent.replace(/\s+/g, ' ').trim().replace(/ \(\d{4}\)$/, ''),
        netflixId: m ? m[1] : null,
        element: el,
      };
    });
  }

  // Titres restreints : items dont le data-uia n'a pas de suffixe (+label, +remove-button…).
  function readRestrictedTitles(doc, profileId) {
    if (!onRestrictionsPage(doc, profileId)) return [];
    const out = [];
    for (const item of doc.querySelectorAll(`[data-uia^="${RESTRICTED_ITEM_PREFIX}Video:"]`)) {
      const uia = item.getAttribute('data-uia');
      const rest = uia.slice(RESTRICTED_ITEM_PREFIX.length);
      if (rest.includes('+')) continue;
      // Le titre seul est le premier span du libellé ; l'année suit en texte libre.
      const titleSpan = item.querySelector(`span[data-uia="${CSS.escape(uia)}+label"] span`);
      if (!titleSpan) continue;
      out.push({ title: titleSpan.textContent.trim(), netflixId: rest.slice('Video:'.length) });
    }
    return out;
  }

  function findRestrictedShowMore(doc) {
    return doc.querySelector('[data-uia="parental-controls+title-restrictions+restricted-titles-list+show-more-button"]');
  }

  // Passe par le setter natif pour que React enregistre la saisie, puis émet input.
  function setInputValue(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  const api = {
    readActiveProfile,
    readCredibleProfileId,
    catalogProfileId,
    findRatingButton,
    readRatingState,
    readTitleInfo,
    isRatingsPage,
    isRestrictionsPage,
    restrictionsUrl,
    findLoadMoreButton,
    readRatings,
    findRatingsAnchor,
    findRestrictionInput,
    findRestrictionsTab,
    findRestrictionsBannerAnchor,
    readProposals,
    readRestrictedTitles,
    findRestrictedShowMore,
    setInputValue,
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).selectors = api;
})();
