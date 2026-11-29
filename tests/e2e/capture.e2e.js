// Capture du pouce vers le bas (tâche 7) sur les pages enregistrées, hors ligne.
// Les pages ne réagissent pas au clic : on lit l'état figé de la fixture.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { skipReason, fixturesSkipReason, expected, tryLaunchBrowser, openFixture } = require('./harness.js');

const PROFILE_A = 'PROFILA0000000000000000000';
const BROWSE = 'https://www.netflix.com/browse';
// Valeurs réelles dans fixtures/expected.json (jamais dans ce fichier).
const [FIXTURE_A_ID, FIXTURE_A_TITLE] = expected.fixtureA ?? [];
const [FIXTURE_B_ID, FIXTURE_B_TITLE] = expected.fixtureB ?? [];
const TITLE_DETAIL = `https://www.netflix.com/title/${FIXTURE_B_ID}`;
// Le faux stockage est en mémoire : une courte attente suffit après le clic.
const SETTLE_MS = 100;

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

// Ouvre la fixture avec un stockage pré-rempli (window.__nbSeed), exécute fn(page), puis ferme l'onglet.
async function withPage(fixture, url, seed, fn) {
  const page = await browser.newPage();
  try {
    await page.addInitScript((s) => {
      window.__nbSeed = s;
    }, seed);
    await openFixture(page, fixture, url);
    return await fn(page);
  } finally {
    await page.close();
  }
}

// Entrées de la file lues dans le faux stockage.
const readEntries = (page) =>
  page.evaluate(async () => (await browser.storage.local.get('nbQueue')).nbQueue?.entries ?? []);

// Clic de confiance (Playwright, force : pas de contrôle de visibilité pour les boutons hors viewport de la fiche).
// Prouve seulement la chaîne clic de confiance → décision → file. Ne prouve pas que le bouton réel est
// atteignable dans la mise en page de Netflix : le déplacement en position fixe est une hypothèse de test.
const trustedClick = async (page, selector) => {
  await page.evaluate((sel) => {
    // Ancêtres transformés (menu superposé) : retirer la transformation ramène le bouton dans la zone visible.
    for (let el = document.querySelector(sel); el; el = el.parentElement) el.style.transform = 'none';
    Object.assign(document.querySelector(sel).style, { position: 'fixed', top: '10px', left: '10px', zIndex: '99999' });
  }, selector);
  await page.locator(selector).first().click();
};

const seedWithEntry = (id, title) => ({
  nbQueue: {
    version: 1,
    entries: [
      {
        netflixId: id,
        title,
        profileId: PROFILE_A,
        profileName: 'Profil A',
        ratedAt: '2026-11-28T10:00:00.000Z',
        source: 'capture',
        status: 'pending',
      },
    ],
  },
});

e2e('down sur le sélecteur (titre non noté) : entrée pending avec profil, netflixId et source capture', async () => {
  const entries = await withPage('catalog-hover.html', BROWSE, {}, async (page) => {
    await page.locator('[data-uia="thumbs-down-button"]').first().click();
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].netflixId, FIXTURE_A_ID);
  assert.equal(entries[0].title, FIXTURE_A_TITLE);
  assert.equal(entries[0].profileId, PROFILE_A);
  assert.equal(entries[0].source, 'capture');
  assert.equal(entries[0].status, 'pending');
});

// Bouton de la fiche hors viewport : trustedClick le déplace (voir sa note). Chaîne prouvée : clic de confiance → décision → file.
e2e('down sur la fiche : pouce baissé déjà posé, l’entrée pré-semée est retirée', async () => {
  const entries = await withPage('title-detail.html', TITLE_DETAIL, seedWithEntry(FIXTURE_B_ID, FIXTURE_B_TITLE), async (page) => {
    await trustedClick(page, '[data-uia="thumbs-down-rated-button"]');
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
});

e2e('up sur le catalogue (état none) : rien créé', async () => {
  const entries = await withPage('catalog-hover.html', BROWSE, {}, async (page) => {
    await page.locator('[data-uia="thumbs-up-button"]').first().click();
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
});

e2e('up sur le catalogue : l’entrée pending pré-semée est retirée', async () => {
  const entries = await withPage('catalog-hover.html', BROWSE, seedWithEntry(FIXTURE_A_ID, FIXTURE_A_TITLE), async (page) => {
    await page.locator('[data-uia="thumbs-up-button"]').first().click();
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
});

e2e('ouverture du sélecteur (thumbs-rate-button) : rien créé', async () => {
  const entries = await withPage('catalog-hover.html', BROWSE, {}, async (page) => {
    await page.locator('[data-uia="thumbs-rate-button"]').first().click();
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
});

e2e('conteneur retiré juste après le clic : l’entrée est tout de même enregistrée', async () => {
  const entries = await withPage('catalog-hover.html', BROWSE, {}, async (page) => {
    // Retrait du conteneur en phase bouillonnante : après la capture, avant l'écriture de la file.
    await page.evaluate(() => {
      const modal = document.querySelector('[data-uia="modal-motion-container-MINI_MODAL"]');
      document.addEventListener('click', () => modal.remove(), { once: true });
    });
    await page.locator('[data-uia="thumbs-down-button"]').first().click();
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].netflixId, FIXTURE_A_ID);
});

// Même réserve que « down sur la fiche » : le bouton est déplacé par trustedClick, la chaîne seule est prouvée.
e2e('profil illisible (readActiveProfile null) : rien créé, avertissement', async () => {
  const warnings = [];
  const entries = await withPage('title-detail.html', TITLE_DETAIL, {}, async (page) => {
    page.on('console', (m) => {
      if (m.type() === 'warning') warnings.push(m.text());
    });
    await page.evaluate(() => {
      NB.selectors.readActiveProfile = () => null;
    });
    await trustedClick(page, '[data-uia="thumbs-down-rated-button"]');
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
  assert.ok(warnings.some((w) => w.startsWith('[NetflixCleaner] capture : ')));
});

e2e('titre illisible (readTitleInfo null) : rien créé, avertissement', async () => {
  const warnings = [];
  const entries = await withPage('catalog-hover.html', BROWSE, {}, async (page) => {
    page.on('console', (m) => {
      if (m.type() === 'warning') warnings.push(m.text());
    });
    await page.evaluate(() => {
      NB.selectors.readTitleInfo = () => null;
    });
    await page.locator('[data-uia="thumbs-down-button"]').first().click();
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
  assert.ok(warnings.some((w) => w.startsWith('[NetflixCleaner] capture : ')));
});

const RATED_URL = 'https://www.netflix.com/settings/rated/PROFILA0000000000000000000';

e2e('historique : clic sur le pouce bas déjà actif, rien n’est ajouté', async () => {
  const entries = await withPage('ratings-history.html', RATED_URL, {}, async (page) => {
    const index = await page.evaluate(() =>
      [...document.querySelectorAll('[data-uia="rating-history-page+list-item"]')].findIndex(
        (row) => NB.selectors.readRatingState(row) === 'down',
      ),
    );
    assert.ok(index >= 0, 'aucune ligne notée d’un pouce bas dans la fixture');
    await page
      .locator('[data-uia="rating-history-page+list-item"]')
      .nth(index)
      .locator('[data-uia="rating-history-page+list-item+thumbs-down-btn"]')
      .click();
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
});

e2e('el.click() déclenché par un script de la page : aucune entrée', async () => {
  const entries = await withPage('catalog-hover.html', BROWSE, {}, async (page) => {
    await page.evaluate(() => document.querySelector('[data-uia="thumbs-down-button"]').click());
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
});

// Événement synthétique (isTrusted false) : la capture doit l'ignorer. Sans le garde isTrusted, il écrirait une entrée.
e2e('dispatchEvent(click) synthétique dans la page : aucune entrée', async () => {
  const entries = await withPage('catalog-hover.html', BROWSE, {}, async (page) => {
    await page.evaluate(() =>
      document
        .querySelector('[data-uia="thumbs-down-button"]')
        .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })),
    );
    await page.waitForTimeout(SETTLE_MS);
    return readEntries(page);
  });
  assert.deepEqual(entries, []);
});
