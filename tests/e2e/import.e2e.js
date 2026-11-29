// Import de l'historique d'évaluations (tâche 8) sur les pages enregistrées, hors ligne.
// Le bouton « Afficher plus » des fixtures ne charge rien : la boucle doit s'arrêter seule.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { skipReason, fixturesSkipReason, expected, tryLaunchBrowser, openFixture, openHtml } = require('./harness.js');

const PROFILE_A = 'PROFILA0000000000000000000';
const HISTORY = `https://www.netflix.com/settings/rated/${PROFILE_A}`;
const BUTTON = '[data-nb-import] button';
// Valeurs réelles dans fixtures/expected.json (jamais dans ce fichier).
const [FIXTURE_C_ID, FIXTURE_C_TITLE] = expected.ratingsFull ? expected.ratingsFull[0] : [];

let browser;
let launchError = null;

before(async () => {
  if (skipReason) return;
  const res = await tryLaunchBrowser();
  if (res.error) launchError = res.error;
  else browser = res.browser;
});

after(async () => {
  if (browser) await browser.close();
});

// Test e2e : skip propre si Playwright manque ou si Chromium ne se lance pas. Par défaut, skip aussi si les fixtures manquent.
function e2e(name, fn, skip = skipReason || fixturesSkipReason) {
  test(name, { skip }, async (t) => {
    if (launchError) return t.skip(launchError);
    return fn();
  });
}

// Test synthétique (HTML fictif en mémoire) : n'a pas besoin des fixtures.
const synth = (name, fn) => e2e(name, fn, skipReason);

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

// Page d'historique synthétique, entièrement fictive : titres et identifiants inventés.
// Aucune fixture n'est lue : openHtml sert ce HTML directement.
const DOWN_ROWS = [
  ['90000003', 'Titre fictif C', 'down'],
  ['90000002', 'Titre fictif B', 'down'],
  ['90000001', 'Titre fictif A', 'down'],
];
const PROFILE_B = 'PROFILB0000000000000000000';
const BROKEN_HISTORY = 'https://www.netflix.com/settings/rated/%ZZ';

// Lignes d'historique seules (sert aussi aux pages à pagination).
function rowsHtml(rows) {
  return rows
    .map(([id, title, rating]) => {
      const on = (kind) => (rating === kind ? 'on' : 'off');
      return (
        `<li data-uia="rating-history-page+list-item">` +
        `<a data-uia="rating-history-page+list-item+description+title-link" href="/title/${id}">${title}</a>` +
        `<button data-uia="rating-history-page+list-item+thumbs-down-btn"><span class="${on('down')}"></span></button>` +
        `<button data-uia="rating-history-page+list-item+thumbs-up-btn"><span class="${on('up')}"></span></button>` +
        `<button data-uia="rating-history-page+list-item+thumbs-way-up-btn"><span class="${on('love')}"></span></button>` +
        `</li>`
      );
    })
    .join('');
}

function ratingsPage(rows, menuProfileId = null, loadMore = false) {
  const items = rowsHtml(rows);
  const menu = menuProfileId
    ? `<a data-uia="navigation+profile-menu+transfer-profile" href="/account/profile/transfer/${menuProfileId}">Transférer</a>`
    : '';
  const more = loadMore ? '<button data-uia="rating-history-page+show-more-btn">Afficher plus</button>' : '';
  return `<!doctype html><html><body>${menu}<div data-uia="rating-history-page+tabbed-layout+tabs"></div><ul>${items}</ul>${more}</body></html>`;
}

// Page synthétique servie à url. storedId : identifiant seul dans localStorage (source faible).
async function withSynthetic(url, html, { seed = {}, storedId = null }, fn) {
  const page = await browser.newPage();
  try {
    await page.addInitScript((s) => {
      window.__nbSeed = s;
    }, seed);
    if (storedId) {
      await page.addInitScript((id) => localStorage.setItem('MDX_PROFILEID', JSON.stringify({ id })), storedId);
    }
    await openHtml(page, html, url);
    return await fn(page);
  } finally {
    await page.close();
  }
}

// Entrées de la file lues dans le faux stockage.
const readEntries = (page) =>
  page.evaluate(async () => (await browser.storage.local.get('nbQueue')).nbQueue?.entries ?? []);

// Clique le bouton d'import (sans délai entre deux « Afficher plus ») puis attend le bilan (préfixe : le suffixe « incomplet » peut suivre).
async function importAndWait(page, message) {
  await page.evaluate(() => {
    NB.import.settings.loadMoreDelayMs = 0;
  });
  await page.locator('[data-nb-import] button').first().click();
  await page.waitForFunction(
    (text) => document.querySelector('[data-nb-import] [role="status"]')?.textContent.startsWith(text),
    message,
  );
}

// Titre déjà présent dans la file, même profil et même netflixId que la fixture.
const seedWithImported = {
  nbQueue: {
    version: 1,
    entries: [
      {
        netflixId: FIXTURE_C_ID,
        title: FIXTURE_C_TITLE,
        profileId: PROFILE_A,
        profileName: 'Profil A',
        ratedAt: '2026-11-28T10:00:00.000Z',
        source: 'capture',
        status: 'pending',
      },
    ],
  },
};

// Seeds fictifs des tests synthétiques : identifiants 9000000x, aucune valeur réelle.
const FICTIVE_TIME = '2026-11-28T10:00:00.000Z';
const seedFictive = {
  nbQueue: {
    version: 1,
    entries: [
      { netflixId: '90000009', title: 'Titre fictif Z', profileId: PROFILE_A, profileName: 'Profil A', ratedAt: FICTIVE_TIME, source: 'capture', status: 'pending' },
    ],
  },
};
// Deux profils connus sous le même nom : le libellé du choix doit les distinguer.
const seedHomonymes = {
  nbQueue: {
    version: 1,
    entries: [
      { netflixId: '90000008', title: 'Titre fictif Y', profileId: 'PROFILA000000000000000AAAA', profileName: 'Profil commun', ratedAt: FICTIVE_TIME, source: 'capture', status: 'pending' },
      { netflixId: '90000008', title: 'Titre fictif Y', profileId: 'PROFILB000000000000000BBBB', profileName: 'Profil commun', ratedAt: FICTIVE_TIME, source: 'capture', status: 'pending' },
    ],
  },
};

e2e('bouton présent une seule fois, même si initImport est rappelé', async () => {
  const count = await withPage('ratings-history.html', HISTORY, {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate(() => NB.import.initImport(document, location));
    await page.evaluate(() => NB.import.initImport(document, location));
    return page.evaluate(() => document.querySelectorAll('[data-nb-import]').length);
  });
  assert.equal(count, 1);
});

e2e('clic : une entrée import par titre noté down, puis second clic n’ajoute rien', async () => {
  const { first, second } = await withPage('ratings-history.html', HISTORY, {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await importAndWait(page, '6 titres ajoutés, 0 ignoré');
    const first = await readEntries(page);
    await importAndWait(page, '0 titre ajouté, 6 ignorés');
    return { first, second: await readEntries(page) };
  });
  assert.equal(first.length, 6);
  assert.ok(first.every((e) => e.source === 'import' && e.status === 'pending' && e.profileId === PROFILE_A));
  const fixtureC = first.find((e) => e.netflixId === FIXTURE_C_ID);
  assert.equal(fixtureC.title, FIXTURE_C_TITLE);
  assert.equal(second.length, 6);
});

e2e('entrée déjà présente (même profil, même netflixId) : pas de doublon', async () => {
  const entries = await withPage('ratings-history.html', HISTORY, seedWithImported, async (page) => {
    await page.waitForSelector(BUTTON);
    await importAndWait(page, '5 titres ajoutés, 1 ignoré');
    return readEntries(page);
  });
  assert.equal(entries.length, 6);
  const dup = entries.filter((e) => e.netflixId === FIXTURE_C_ID);
  assert.equal(dup.length, 1);
  assert.equal(dup[0].source, 'capture');
});

e2e('ratings-history-full : 12 entrées, la boucle s’arrête si « Afficher plus » ne charge rien', async () => {
  const entries = await withPage('ratings-history-full.html', HISTORY, {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await importAndWait(page, '12 titres ajoutés, 0 ignoré');
    return readEntries(page);
  });
  assert.equal(entries.length, 12);
});

e2e('profil changé pendant le chargement : rien écrit, message affiché', async () => {
  const { entries, status } = await withPage('ratings-history.html', HISTORY, {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate(() => {
      NB.import.settings.loadMoreDelayMs = 0;
      const original = NB.selectors.readActiveProfile;
      let calls = 0;
      NB.selectors.readActiveProfile = (doc, loc) => {
        calls += 1;
        const p = original(doc, loc);
        return calls === 1 ? p : { ...p, id: 'PROFILB0000000000000000000' };
      };
    });
    await page.locator('[data-nb-import] button').first().click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.includes('Profil changé'));
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
    };
  });
  assert.deepEqual(entries, []);
  assert.match(status, /Profil changé/);
});

e2e('file de version inconnue : message d’erreur, aucune exception non gérée', async () => {
  const seed = { nbQueue: { version: 2 } };
  const { errors, status } = await withPage('ratings-history.html', HISTORY, seed, async (page) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.waitForSelector(BUTTON);
    await importAndWait(page, 'Import impossible : Format de la file inconnu');
    return { errors, status: await page.textContent('[data-nb-import] [role="status"]') };
  });
  assert.deepEqual(errors, []);
  assert.match(status, /Format de la file inconnu/);
});

e2e('profil illisible : rien écrit, message d’erreur affiché', async () => {
  const { entries, status } = await withPage('ratings-history.html', HISTORY, {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate(() => {
      NB.selectors.readActiveProfile = () => null;
    });
    await page.locator('[data-nb-import] button').first().click();
    // Attendre le message final : « Import en cours… » est affiché avant la lecture du profil.
    await page.waitForFunction(() => {
      const text = document.querySelector('[data-nb-import] [role="status"]').textContent;
      return text !== '' && text !== 'Import en cours…';
    });
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
    };
  });
  assert.deepEqual(entries, []);
  assert.equal(status, 'Profil actif introuvable : import annulé.');
});

e2e('el.click() déclenché par un script de la page : aucun import', async () => {
  const { entries, status } = await withPage('ratings-history.html', HISTORY, {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate(() => document.querySelector('[data-nb-import] button').click());
    await page.waitForTimeout(1500);
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
    };
  });
  assert.deepEqual(entries, []);
  assert.equal(status, '');
});

synth('ordre : titres ajoutés dans l’ordre du DOM fictif, du plus récent au plus ancien', async () => {
  const entries = await withSynthetic(HISTORY, ratingsPage(DOWN_ROWS), {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await importAndWait(page, '3 titres ajoutés, 0 ignoré');
    return readEntries(page);
  });
  assert.deepEqual(
    entries.map((e) => e.netflixId),
    DOWN_ROWS.map(([id]) => id),
  );
});

synth('discordance entre URL et menu de profil : arrêt, rien écrit, URL inchangée', async () => {
  const { entries, status, url } = await withSynthetic(HISTORY, ratingsPage(DOWN_ROWS, PROFILE_B), {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await importAndWait(page, 'Profil discordant');
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
      url: page.url(),
    };
  });
  assert.deepEqual(entries, []);
  assert.match(status, /Profil discordant/);
  assert.equal(url, HISTORY);
});

synth('source faible (identifiant seul dans localStorage) : arrêt, rien écrit, URL inchangée', async () => {
  const { entries, status, url } = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), { storedId: PROFILE_B }, async (page) => {
    await page.waitForSelector(BUTTON);
    await importAndWait(page, 'Source du profil trop faible');
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
      url: page.url(),
    };
  });
  assert.deepEqual(entries, []);
  assert.match(status, /trop faible/);
  assert.equal(url, BROKEN_HISTORY);
});

synth('identité inconnue : choix explicite d’un profil connu, import pour ce profil', async () => {
  const entries = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), { seed: seedFictive }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.locator(BUTTON).first().click();
    await page.waitForSelector('[data-nb-import-choice] select');
    await page.selectOption('[data-nb-import-choice] select', PROFILE_A);
    await page.locator('[data-nb-import-choice] button', { hasText: 'Importer pour ce profil' }).click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith('3 titres ajoutés'));
    return readEntries(page);
  });
  assert.equal(entries.length, 4);
  assert.equal(entries.filter((e) => e.profileId === PROFILE_A).length, 4);
});

synth('identité inconnue : annulation du choix, rien écrit', async () => {
  const { entries, choiceLeft } = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), { seed: seedFictive }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.locator(BUTTON).first().click();
    await page.waitForSelector('[data-nb-import-choice] select');
    await page.locator('[data-nb-import-choice] button', { hasText: 'Annuler' }).click();
    await page.waitForSelector('[data-nb-import-choice]', { state: 'detached' });
    return { entries: await readEntries(page), choiceLeft: await page.locator('[data-nb-import-choice]').count() };
  });
  assert.equal(choiceLeft, 0);
  assert.deepEqual(entries, seedFictive.nbQueue.entries);
});

synth('choix : « Importer pour ce profil » sans profil choisi : rien écrit, message affiché', async () => {
  const { entries, status } = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), { seed: seedFictive }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.locator(BUTTON).first().click();
    await page.waitForSelector('[data-nb-import-choice] select');
    await page.locator('[data-nb-import-choice] button', { hasText: 'Importer pour ce profil' }).click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent === 'Choisis un profil dans la liste.');
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
    };
  });
  assert.deepEqual(entries, seedFictive.nbQueue.entries);
  assert.equal(status, 'Choisis un profil dans la liste.');
});

synth('aucun profil connu : message affiché, aucun choix proposé, rien écrit', async () => {
  const { entries, status, choices } = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.locator(BUTTON).first().click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith('Profil inconnu et aucun'));
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
      choices: await page.locator('[data-nb-import-choice]').count(),
    };
  });
  assert.deepEqual(entries, []);
  assert.equal(status, 'Profil inconnu et aucun profil connu : import annulé.');
  assert.equal(choices, 0);
});

synth('clics « Importer » et « Annuler » non fiables (el.click() de la page) : rien ne se passe', async () => {
  const { entries, choices, status } = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), { seed: seedFictive }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.locator(BUTTON).first().click();
    await page.waitForSelector('[data-nb-import-choice] select');
    await page.selectOption('[data-nb-import-choice] select', PROFILE_A);
    await page.evaluate(() => document.querySelectorAll('[data-nb-import-choice] button')[0].click());
    await page.evaluate(() => document.querySelectorAll('[data-nb-import-choice] button')[1].click());
    await page.waitForTimeout(300);
    return {
      entries: await readEntries(page),
      choices: await page.locator('[data-nb-import-choice]').count(),
      status: await page.textContent('[data-nb-import] [role="status"]'),
    };
  });
  assert.deepEqual(entries, seedFictive.nbQueue.entries);
  assert.equal(choices, 1);
  assert.equal(status, 'Profil inconnu : choisis un profil dans la liste.');
});

synth('capture faite pendant l’import : conservée, import non écrasé', async () => {
  const rows = [...DOWN_ROWS, ['90000007', 'Titre fictif X', 'none']];
  const entries = await withSynthetic(HISTORY, ratingsPage(rows, null, true), { seed: seedFictive }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate(() => {
      NB.import.settings.loadMoreDelayMs = 800;
    });
    await page.locator(BUTTON).first().click();
    await page.waitForTimeout(200);
    await page
      .locator('li[data-uia="rating-history-page+list-item"]')
      .nth(3)
      .locator('[data-uia="rating-history-page+list-item+thumbs-down-btn"]')
      .click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith('3 titres ajoutés'));
    return readEntries(page);
  });
  assert.equal(entries.length, 5);
  const capture = entries.find((e) => e.netflixId === '90000007');
  assert.equal(capture.source, 'capture');
  assert.equal(entries.filter((e) => e.source === 'import').length, 3);
});

synth('deux profils homonymes : libellé du choix suivi des 4 derniers caractères de l’id', async () => {
  const labels = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), { seed: seedHomonymes }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.locator(BUTTON).first().click();
    await page.waitForSelector('[data-nb-import-choice] select');
    return page.$$eval('[data-nb-import-choice] option', (opts) => opts.map((o) => o.textContent));
  });
  assert.deepEqual(labels, ['Choisis un profil', 'Profil commun (AAAA)', 'Profil commun (BBBB)']);
});

synth('menu rendu avec un autre profil après l’affichage du choix : arrêt, rien écrit', async () => {
  const { entries, status } = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS), { seed: seedFictive }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.locator(BUTTON).first().click();
    await page.waitForSelector('[data-nb-import-choice] select');
    await page.evaluate((id) => {
      const link = document.createElement('a');
      link.setAttribute('data-uia', 'navigation+profile-menu+transfer-profile');
      link.setAttribute('href', `/account/profile/transfer/${id}`);
      document.body.append(link);
    }, PROFILE_B);
    await page.selectOption('[data-nb-import-choice] select', PROFILE_A);
    await page.locator('[data-nb-import-choice] button', { hasText: 'Importer pour ce profil' }).click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith('Profil identifié'));
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
    };
  });
  assert.deepEqual(entries, seedFictive.nbQueue.entries);
  assert.match(status, /Profil identifié/);
});

synth('menu passé à un autre profil pendant le chargement : arrêt, rien écrit', async () => {
  const { entries, status } = await withSynthetic(BROKEN_HISTORY, ratingsPage(DOWN_ROWS, null, true), { seed: seedFictive }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate((id) => {
      const original = NB.selectors.findLoadMoreButton;
      let injected = false;
      NB.selectors.findLoadMoreButton = (doc) => {
        if (!injected) {
          injected = true;
          const link = doc.createElement('a');
          link.setAttribute('data-uia', 'navigation+profile-menu+transfer-profile');
          link.setAttribute('href', `/account/profile/transfer/${id}`);
          doc.body.append(link);
        }
        return original(doc);
      };
    }, PROFILE_B);
    await page.locator(BUTTON).first().click();
    await page.waitForSelector('[data-nb-import-choice] select');
    await page.selectOption('[data-nb-import-choice] select', PROFILE_A);
    await page.locator('[data-nb-import-choice] button', { hasText: 'Importer pour ce profil' }).click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith('Profil changé'));
    return {
      entries: await readEntries(page),
      status: await page.textContent('[data-nb-import] [role="status"]'),
    };
  });
  assert.deepEqual(entries, seedFictive.nbQueue.entries);
  assert.match(status, /Profil changé/);
});

// Historique paginé fictif : chaque « Afficher plus » ajoute le lot suivant (batches[0] est affiché d’emblée).
async function withPaged(url, batches, seed, fn) {
  return withSynthetic(url, ratingsPage(batches[0], null, true), { seed }, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate((lots) => {
      let next = 0;
      document.querySelector('[data-uia="rating-history-page+show-more-btn"]').addEventListener('click', () => {
        if (next >= lots.length) return;
        document.querySelector('ul').append(document.createRange().createContextualFragment(lots[next]));
        next += 1;
      });
    }, batches.slice(1).map(rowsHtml));
    return fn(page);
  });
}

// Lots fictifs, du plus récent au plus ancien. 90000001 est le titre déjà connu des tests du mode court.
const PAGED = [
  [['90000005', 'Titre fictif E', 'down'], ['90000004', 'Titre fictif D', 'down']],
  [['90000003', 'Titre fictif C', 'down'], ['90000001', 'Titre fictif A', 'down']],
  [['90000002', 'Titre fictif B', 'down'], ['90000000', 'Titre fictif F', 'down']],
];
const seedKnownA = {
  nbQueue: {
    version: 1,
    entries: [{ netflixId: '90000001', title: 'Titre fictif A', profileId: PROFILE_A, profileName: 'Profil A', ratedAt: FICTIVE_TIME, source: 'import', status: 'applied' }],
  },
};
const rowsCount = (page) => page.locator('li[data-uia="rating-history-page+list-item"]').count();

synth('mode court : arrêt dès qu’un titre « down » déjà en file apparaît, aucun clic de plus', async () => {
  const { entries, rows, status } = await withPaged(HISTORY, PAGED, seedKnownA, async (page) => {
    await importAndWait(page, '3 titres ajoutés, 1 ignoré');
    return { entries: await readEntries(page), rows: await rowsCount(page), status: await page.textContent('[data-nb-import] [role="status"]') };
  });
  assert.equal(rows, 4);
  assert.equal(entries.length, 4);
  assert.equal(status, '3 titres ajoutés, 1 ignoré. Arrêt aux titres déjà connus.');
});

synth('mode court : titre connu en source « capture » ou « restrictions » ne déclenche pas l’arrêt', async () => {
  const seed = {
    nbQueue: {
      version: 1,
      entries: [
        { netflixId: '90000001', title: 'Titre fictif A', profileId: PROFILE_A, profileName: 'Profil A', ratedAt: FICTIVE_TIME, source: 'capture', status: 'pending' },
        { netflixId: '90000003', title: 'Titre fictif C', profileId: PROFILE_A, profileName: 'Profil A', ratedAt: FICTIVE_TIME, source: 'restrictions', status: 'applied' },
      ],
    },
  };
  const { rows, status } = await withPaged(HISTORY, PAGED, seed, async (page) => {
    await importAndWait(page, '4 titres ajoutés, 2 ignorés');
    return { rows: await rowsCount(page), status: await page.textContent('[data-nb-import] [role="status"]') };
  });
  assert.equal(rows, 6);
  assert.doesNotMatch(status, /Arrêt/);
});

synth('mode court, file vide pour le profil : jamais d’arrêt, tous les lots chargés', async () => {
  const { entries, rows, status } = await withPaged(HISTORY, PAGED, {}, async (page) => {
    await importAndWait(page, '6 titres ajoutés, 0 ignoré');
    return { entries: await readEntries(page), rows: await rowsCount(page), status: await page.textContent('[data-nb-import] [role="status"]') };
  });
  assert.equal(rows, 6);
  assert.equal(entries.length, 6);
  assert.doesNotMatch(status, /Arrêt/);
});

synth('mode court : titre connu d’un autre profil ignoré, aucun arrêt', async () => {
  const seedOther = { nbQueue: { version: 1, entries: [{ ...seedKnownA.nbQueue.entries[0], profileId: PROFILE_B }] } };
  const rows = await withPaged(HISTORY, PAGED, seedOther, async (page) => {
    await importAndWait(page, '6 titres ajoutés, 0 ignoré');
    return rowsCount(page);
  });
  assert.equal(rows, 6);
});

synth('« Import complet » : ignore l’arrêt, tout l’historique chargé', async () => {
  const { entries, rows } = await withPaged(HISTORY, PAGED, seedKnownA, async (page) => {
    await page.evaluate(() => {
      NB.import.settings.loadMoreDelayMs = 0;
    });
    await page.locator('[data-nb-import] button').nth(1).click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith('5 titres ajoutés, 1 ignoré'));
    return { entries: await readEntries(page), rows: await rowsCount(page) };
  });
  assert.equal(rows, 6);
  assert.equal(entries.length, 6);
});

// Import via le choix de profil (identité inconnue) ; nth : 0 bouton court, 1 bouton complet.
async function choiceImport(page, nth, message) {
  await page.evaluate(() => {
    NB.import.settings.loadMoreDelayMs = 0;
  });
  await page.locator('[data-nb-import] button').nth(nth).click();
  await page.waitForSelector('[data-nb-import-choice] select');
  await page.selectOption('[data-nb-import-choice] select', PROFILE_A);
  await page.locator('[data-nb-import-choice] button', { hasText: 'Importer pour ce profil' }).click();
  await page.waitForFunction((text) => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith(text), message);
}

synth('profil choisi : le mode court est conservé', async () => {
  const entries = await withPaged(BROKEN_HISTORY, PAGED, seedKnownA, async (page) => {
    await choiceImport(page, 0, '3 titres ajoutés, 1 ignoré');
    return readEntries(page);
  });
  assert.equal(entries.length, 4);
});

synth('profil choisi : le mode « Import complet » est conservé', async () => {
  const entries = await withPaged(BROKEN_HISTORY, PAGED, seedKnownA, async (page) => {
    await choiceImport(page, 1, '5 titres ajoutés, 1 ignoré');
    return readEntries(page);
  });
  assert.equal(entries.length, 6);
});

synth('pendant un import, les deux boutons sont désactivés puis réactivés', async () => {
  const { during, after } = await withSynthetic(HISTORY, ratingsPage(DOWN_ROWS, null, true), {}, async (page) => {
    await page.waitForSelector(BUTTON);
    await page.evaluate(() => {
      NB.import.settings.loadMoreDelayMs = 400;
    });
    await page.locator(BUTTON).first().click();
    await page.waitForFunction(() => document.querySelector('[data-nb-import] button').disabled);
    const during = await page.$$eval('[data-nb-import] button', (bs) => bs.map((b) => b.disabled));
    await page.waitForFunction(() => document.querySelector('[data-nb-import] [role="status"]').textContent.startsWith('3 titres ajoutés'));
    const after = await page.$$eval('[data-nb-import] button', (bs) => bs.map((b) => b.disabled));
    return { during, after };
  });
  assert.deepEqual(during, [true, true]);
  assert.deepEqual(after, [false, false]);
});
