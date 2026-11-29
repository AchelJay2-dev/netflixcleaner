// Tests des sélecteurs DOM sur les pages enregistrées (fixtures/), hors ligne.
// Valeurs attendues : fixtures/README.md.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { skipReason, fixturesSkipReason, expected, tryLaunchBrowser, openFixture } = require('./harness.js');
const selectors = require('../../src/dom/selectors.js');

const PROFILE_A = 'PROFILA0000000000000000000';
const OTHER_PROFILE = 'AUTRE-PROFIL';
const BROWSE = 'https://www.netflix.com/browse';
// Valeurs réelles dans fixtures/expected.json (jamais dans ce fichier).
const [FIXTURE_B_ID, FIXTURE_B_TITLE] = expected.fixtureB ?? [];
const TITLE_DETAIL = `https://www.netflix.com/title/${FIXTURE_B_ID}`;
const RATED = `https://www.netflix.com/settings/rated/${PROFILE_A}`;
const RESTRICTIONS = `https://www.netflix.com/settings/restrictions/${PROFILE_A}`;
const RATINGS_FULL = expected.ratingsFull;
const RESTRICTED = expected.restricted;
const PROPOSALS = expected.proposals;
const FIXTURE_A = expected.fixtureA;

const SKIP = skipReason || fixturesSkipReason;
let browser;
let launchError = null;

before(async () => {
  if (SKIP) return;
  const res = await tryLaunchBrowser();
  if (res.error) launchError = res.error;
  else browser = res.browser;
});

after(async () => {
  if (browser) await browser.close();
});

// Test e2e : skip propre si Playwright manque ou si Chromium ne se lance pas.
function e2e(name, fn) {
  test(name, { skip: SKIP }, async (t) => {
    if (launchError) return t.skip(launchError);
    return fn();
  });
}

// Ouvre la fixture dans un onglet neuf, exécute fn(page), puis ferme l'onglet.
async function withPage(fixture, url, fn) {
  const page = await browser.newPage();
  try {
    await openFixture(page, fixture, url);
    return await fn(page);
  } finally {
    await page.close();
  }
}

e2e('readActiveProfile : catalogue (profil A, nom depuis l’avatar)', async () => {
  const profile = await withPage('catalog-hover.html', BROWSE, (page) =>
    page.evaluate(() => NB.selectors.readActiveProfile(document, location)),
  );
  assert.deepEqual(profile, { id: PROFILE_A, name: 'Profil A' });
});

e2e('readActiveProfile : catalogue sans lien transfer-profile, repli sur localStorage', async () => {
  const profile = await withPage('catalog-hover.html', BROWSE, (page) =>
    page.evaluate((id) => {
      document.querySelector('a[data-uia="navigation+profile-menu+transfer-profile"]').remove();
      localStorage.setItem('MDX_PROFILEID', JSON.stringify({ id }));
      const found = NB.selectors.readActiveProfile(document, location);
      localStorage.removeItem('MDX_PROFILEID');
      return found;
    }, PROFILE_A),
  );
  assert.deepEqual(profile, { id: PROFILE_A, name: 'Profil A' });
});

e2e('readActiveProfile : fiche titre (profil A)', async () => {
  const profile = await withPage('title-detail.html', TITLE_DETAIL, (page) =>
    page.evaluate(() => NB.selectors.readActiveProfile(document, location)),
  );
  assert.deepEqual(profile, { id: PROFILE_A, name: 'Profil A' });
});

e2e('readActiveProfile : historique d’évaluations (id depuis l’URL, nom depuis l’en-tête)', async () => {
  const profile = await withPage('ratings-history.html', RATED, (page) =>
    page.evaluate(() => NB.selectors.readActiveProfile(document, location)),
  );
  assert.deepEqual(profile, { id: PROFILE_A, name: 'Profil A' });
});

e2e('readActiveProfile : restrictions (id depuis l’URL, nom depuis l’en-tête)', async () => {
  const profile = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate(() => NB.selectors.readActiveProfile(document, location)),
  );
  assert.deepEqual(profile, { id: PROFILE_A, name: 'Profil A' });
});

e2e('findRatingButton : bouton pouce baissé de la mini-modale', async () => {
  const found = await withPage('catalog-hover.html', BROWSE, (page) =>
    page.evaluate(() => {
      const r = NB.selectors.findRatingButton(document.querySelector('[data-uia="thumbs-down-button"]'));
      return r && { kind: r.kind, rated: r.rated, container: r.container.getAttribute('data-uia') };
    }),
  );
  assert.deepEqual(found, { kind: 'down', rated: false, container: 'modal-motion-container-MINI_MODAL' });
});

e2e('findRatingButton : pouce baissé déjà évalué de la fiche (container DETAIL_MODAL, rated)', async () => {
  const found = await withPage('title-detail.html', TITLE_DETAIL, (page) =>
    page.evaluate(() => {
      const r = NB.selectors.findRatingButton(document.querySelector('[data-uia="thumbs-down-rated-button"]'));
      return r && { kind: r.kind, rated: r.rated, container: r.container.getAttribute('data-uia') };
    }),
  );
  assert.deepEqual(found, { kind: 'down', rated: true, container: 'modal-motion-container-DETAIL_MODAL' });
});

e2e('findRatingButton : bouton d’une ligne d’historique (container = ligne)', async () => {
  const found = await withPage('ratings-history.html', RATED, (page) =>
    page.evaluate(() => {
      const r = NB.selectors.findRatingButton(
        document.querySelector('[data-uia="rating-history-page+list-item+thumbs-down-btn"]'),
      );
      return r && { kind: r.kind, container: r.container.getAttribute('data-uia') };
    }),
  );
  assert.deepEqual(found, { kind: 'down', container: 'rating-history-page+list-item' });
});

e2e('readRatingState : titre non noté (catalogue) puis pouce baissé (fiche)', async () => {
  const none = await withPage('catalog-hover.html', BROWSE, (page) =>
    page.evaluate(() =>
      NB.selectors.readRatingState(
        document.querySelector('[data-uia="thumbs-rate-button"]').closest('[data-uia^="modal-motion-container-"]'),
      ),
    ),
  );
  const down = await withPage('title-detail.html', TITLE_DETAIL, (page) =>
    page.evaluate(() =>
      NB.selectors.readRatingState(
        document.querySelector('[data-uia="thumbs-rate-button"]').closest('[data-uia^="modal-motion-container-"]'),
      ),
    ),
  );
  assert.equal(none, 'none');
  assert.equal(down, 'down');
});

e2e('readRatingState : ligne d’historique = pouce baissé', async () => {
  const state = await withPage('ratings-history.html', RATED, (page) =>
    page.evaluate(() => NB.selectors.readRatingState(document.querySelector('[data-uia="rating-history-page+list-item"]'))),
  );
  assert.equal(state, 'down');
});

e2e('readTitleInfo : lien /title/ de la mini-modale', async () => {
  const info = await withPage('catalog-hover.html', BROWSE, (page) =>
    page.evaluate(() =>
      NB.selectors.readTitleInfo(
        document.querySelector('[data-uia="thumbs-rate-button"]').closest('[data-uia^="modal-motion-container-"]'),
      ),
    ),
  );
  assert.deepEqual(info, { netflixId: FIXTURE_A[0], title: FIXTURE_A[1] });
});

e2e('readTitleInfo : identifiant tiré de l’URL de la fiche', async () => {
  const info = await withPage('title-detail.html', TITLE_DETAIL, (page) =>
    page.evaluate(() =>
      NB.selectors.readTitleInfo(
        document.querySelector('[data-uia="thumbs-rate-button"]').closest('[data-uia^="modal-motion-container-"]'),
      ),
    ),
  );
  assert.deepEqual(info, { netflixId: FIXTURE_B_ID, title: FIXTURE_B_TITLE });
});

e2e('readRatings : 6 lignes, toutes pouce baissé', async () => {
  const rows = await withPage('ratings-history.html', RATED, (page) =>
    page.evaluate(() => NB.selectors.readRatings(document)),
  );
  assert.deepEqual(rows.map((r) => [r.netflixId, r.title]), RATINGS_FULL.slice(0, 6));
  assert.equal(rows.filter((r) => r.rating === 'down').length, 6);
});

e2e('readRatings : ligne illisible gardée avec rating null', async () => {
  const rows = await withPage('ratings-history.html', RATED, (page) =>
    page.evaluate(() => {
      // Retire le bouton pouce baissé de la première ligne : son état devient illisible.
      document.querySelector('[data-uia="rating-history-page+list-item+thumbs-down-btn"]').remove();
      return NB.selectors.readRatings(document);
    }),
  );
  assert.equal(rows.length, 6);
  assert.equal(rows[0].netflixId, RATINGS_FULL[0][0]);
  assert.equal(rows[0].rating, null);
  assert.equal(rows.slice(1).filter((r) => r.rating === 'down').length, 5);
});

e2e('readRatings : 12 lignes après « Afficher plus », toutes pouce baissé', async () => {
  const rows = await withPage('ratings-history-full.html', RATED, (page) =>
    page.evaluate(() => NB.selectors.readRatings(document)),
  );
  assert.deepEqual(rows.map((r) => [r.netflixId, r.title]), RATINGS_FULL);
  assert.equal(rows.filter((r) => r.rating === 'down').length, 12);
});

e2e('findLoadMoreButton : « Afficher plus » présent', async () => {
  const present = await withPage('ratings-history.html', RATED, (page) =>
    page.evaluate(() => NB.selectors.findLoadMoreButton(document) !== null),
  );
  assert.equal(present, true);
});

e2e('findRatingsAnchor : point d’insertion présent sur l’historique', async () => {
  const present = await withPage('ratings-history.html', RATED, (page) =>
    page.evaluate(() => NB.selectors.findRatingsAnchor(document) !== null),
  );
  assert.equal(present, true);
});

e2e('findRestrictionInput : champ trouvé pour le profil A, null pour un autre profil', async () => {
  const same = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate((id) => NB.selectors.findRestrictionInput(document, id) !== null, PROFILE_A),
  );
  const other = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate((id) => NB.selectors.findRestrictionInput(document, id) !== null, OTHER_PROFILE),
  );
  assert.equal(same, true);
  assert.equal(other, false);
});

e2e('findRestrictionsTab : second onglet pour le profil A, null pour un autre profil', async () => {
  const same = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate((id) => {
      const tab = NB.selectors.findRestrictionsTab(document, id);
      return tab !== null && tab.getAttribute('aria-controls') === 'panel-title-restrictions';
    }, PROFILE_A),
  );
  const other = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate((id) => NB.selectors.findRestrictionsTab(document, id) !== null, OTHER_PROFILE),
  );
  assert.equal(same, true);
  assert.equal(other, false);
});

e2e('findRestrictionsBannerAnchor : conteneur des onglets, hors du panneau ; null pour un autre profil', async () => {
  const result = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate(
      (ids) => ({
        outside: NB.selectors.findRestrictionsBannerAnchor(document, ids.same)?.closest('#panel-title-restrictions') === null,
        found: NB.selectors.findRestrictionsBannerAnchor(document, ids.same) !== null,
        other: NB.selectors.findRestrictionsBannerAnchor(document, ids.other) === null,
      }),
      { same: PROFILE_A, other: OTHER_PROFILE },
    ),
  );
  assert.deepEqual(result, { outside: true, found: true, other: true });
});

e2e('setInputValue : valeur mise à jour et événement input reçu', async () => {
  const result = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate(() => {
      const input = document.querySelector('input[data-uia="parental-controls+title-restrictions+search"]');
      let received = false;
      input.addEventListener('input', () => {
        received = true;
      });
      NB.selectors.setInputValue(input, 'Saisie test');
      return { value: input.value, received };
    }),
  );
  assert.deepEqual(result, { value: 'Saisie test', received: true });
});

e2e('readProposals : les 5 propositions consignées', async () => {
  const proposals = await withPage('restrictions-proposals.html', RESTRICTIONS, (page) =>
    page.evaluate(() => NB.selectors.readProposals(document).map((p) => ({ title: p.title, netflixId: p.netflixId }))),
  );
  assert.deepEqual(proposals.map((p) => [p.netflixId, p.title]), PROPOSALS);
});

e2e('readRestrictedTitles : 20 titres consignés', async () => {
  const titles = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate((id) => NB.selectors.readRestrictedTitles(document, id), PROFILE_A),
  );
  assert.deepEqual(titles.map((t) => [t.netflixId, t.title]), RESTRICTED);
});

e2e('readRestrictedTitles : vide pour un autre profil', async () => {
  const titles = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate((id) => NB.selectors.readRestrictedTitles(document, id), OTHER_PROFILE),
  );
  assert.deepEqual(titles, []);
});

e2e('findRestrictedShowMore : « Voir plus » présent', async () => {
  const present = await withPage('restrictions.html', RESTRICTIONS, (page) =>
    page.evaluate(() => NB.selectors.findRestrictedShowMore(document) !== null),
  );
  assert.equal(present, true);
});

test('isRatingsPage / isRestrictionsPage : chemins des pages de réglages', () => {
  assert.equal(selectors.isRatingsPage(new URL(RATED)), true);
  assert.equal(selectors.isRestrictionsPage(new URL(RATED)), false);
  assert.equal(selectors.isRestrictionsPage(new URL(RESTRICTIONS)), true);
  assert.equal(selectors.isRatingsPage(new URL(RESTRICTIONS)), false);
  assert.equal(selectors.isRatingsPage(new URL(BROWSE)), false);
});

test('restrictionsUrl : forme de l’URL des restrictions', () => {
  assert.equal(
    selectors.restrictionsUrl(PROFILE_A),
    `https://www.netflix.com/settings/restrictions/${PROFILE_A}`,
  );
});
