// Menu de l'extension (tâche 10) : popup.html ouvert en file://, hors ligne, avec le faux stockage.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { skipReason, tryLaunchBrowser } = require('./harness.js');

const POPUP_URL = pathToFileURL(path.join(__dirname, '..', '..', 'popup', 'popup.html')).href;
const SHIM = path.join(__dirname, 'browser-shim.js');
const PROFILE_A = 'PROFILA0000000000000000000';
const PROFILE_B = 'PROFILB0000000000000000000';
const WAIT = { timeout: 5000 };

const SKIP = skipReason;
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

// Ouvre le popup avec un stockage pré-rempli (window.__nbSeed) et un browser.tabs.create espion (window.__nbTabs).
async function withPopup(seed, fn) {
  const page = await browser.newPage();
  const log = { errors: [], warnings: [] };
  page.on('pageerror', (err) => log.errors.push(err.message));
  page.on('console', (m) => {
    if (m.type() === 'warning') log.warnings.push(m.text());
  });
  try {
    await page.addInitScript((s) => {
      window.__nbSeed = s;
    }, seed);
    await page.addInitScript({ path: SHIM });
    await page.addInitScript(() => {
      window.__nbTabs = [];
      browser.tabs = { create: async (opts) => { window.__nbTabs.push(opts); } };
    });
    await page.goto(POPUP_URL);
    return await fn(page, log);
  } finally {
    await page.close();
  }
}

const entry = (netflixId, title, profileId, profileName, status) => ({
  netflixId,
  title,
  profileId,
  profileName,
  ratedAt: '2026-11-28T10:00:00.000Z',
  source: 'capture',
  status,
});

const seedTwoProfiles = {
  nbQueue: {
    version: 1,
    entries: [
      entry('1', 'Titre A1', PROFILE_A, 'Profil A', 'pending'),
      entry('2', 'Titre A2', PROFILE_A, 'Profil A', 'not_found'),
      entry('3', 'Titre A3', PROFILE_A, 'Profil A', 'ambiguous'),
      entry('4', 'Titre A4', PROFILE_A, 'Profil A', 'applied'),
      entry('5', 'Titre B1', PROFILE_B, 'Profil B', 'pending'),
    ],
  },
};

e2e('deux profils : un groupe par profil, compteurs et motifs corrects', async () => {
  const sections = await withPopup(seedTwoProfiles, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.evaluate(() =>
      [...document.querySelectorAll('[data-nb-profile]')].map((s) => ({
        id: s.dataset.nbProfile,
        text: s.textContent,
      })),
    );
  });
  assert.deepEqual(sections.map((s) => s.id), [PROFILE_A, PROFILE_B]);
  assert.match(sections[0].text, /En attente : 1, Introuvables : 1, Ambigus : 1, Appliqués : 1/);
  assert.match(sections[1].text, /En attente : 1, Introuvables : 0, Ambigus : 0, Appliqués : 0/);
  assert.match(sections[0].text, /Titre A2 \(introuvable\)/);
  assert.match(sections[0].text, /Titre A3 \(ambigu\)/);
  // Titres appliqué et introuvable : hors de la liste « À bannir », présents dans « Déjà bannis ».
  assert.doesNotMatch(sections[0].text.split('Déjà bannis')[0], /Titre A4|Titre A2/);
  assert.match(sections[0].text, /Déjà bannis \(2\)/);
});

e2e('« Retirer » enlève l’entrée du stockage et de l’affichage', async () => {
  const { entries, text } = await withPopup(seedTwoProfiles, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    // Le titre introuvable est dans « Déjà bannis », replié : on l'ouvre d'abord.
    await page.getByText('Déjà bannis').click();
    await page.locator('li', { hasText: 'Titre A2' }).getByRole('button', { name: 'Retirer' }).click();
    await page.waitForFunction(() => !document.body.textContent.includes('Titre A2'), null, WAIT);
    return {
      entries: await page.evaluate(async () => (await browser.storage.local.get('nbQueue')).nbQueue.entries),
      text: await page.textContent('body'),
    };
  });
  assert.equal(entries.length, 4);
  assert.equal(entries.some((e) => e.netflixId === '2'), false);
  assert.doesNotMatch(text, /Titre A2/);
});

e2e('« Ouvrir les restrictions » appelle tabs.create avec l’URL du profil', async () => {
  const tabs = await withPopup(seedTwoProfiles, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    await page.getByRole('button', { name: 'Ouvrir les restrictions de Profil A' }).click();
    await page.waitForFunction(() => window.__nbTabs.length > 0, null, WAIT);
    return page.evaluate(() => window.__nbTabs);
  });
  assert.deepEqual(tabs, [{ url: `https://www.netflix.com/settings/restrictions/${PROFILE_A}` }]);
});

e2e('titre contenant du HTML : affiché en texte brut, aucune image créée', async () => {
  const payload = '<img src=x onerror="window.__nbPwned = 1">';
  const seed = { nbQueue: { version: 1, entries: [entry('9', payload, PROFILE_A, 'Profil A', 'pending')] } };
  const r = await withPopup(seed, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.evaluate(() => ({
      imgs: document.querySelectorAll('#profiles img').length,
      text: document.body.textContent,
      pwned: window.__nbPwned ?? null,
    }));
  });
  assert.equal(r.imgs, 0);
  assert.equal(r.pwned, null);
  assert.ok(r.text.includes(payload));
});

e2e('clic synthétique (isTrusted false) sur « historique du profil actif » : ignoré', async () => {
  const message = await withPopup(seedTwoProfiles, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.evaluate(() => {
      document.getElementById('open-active-history').dispatchEvent(new MouseEvent('click'));
      return new Promise((r) => setTimeout(() => r(document.getElementById('message').textContent), 100));
    });
  });
  assert.equal(message, '');
});

e2e('file vide : message explicite', async () => {
  const message = await withPopup({}, async (page) => {
    await page.waitForSelector('#message:not(:empty)', WAIT);
    return page.textContent('#message');
  });
  assert.equal(message, 'Aucun titre en file.');
});

e2e('format inconnu {version:2} : message d’erreur, console.warn, aucune pageerror', async () => {
  const r = await withPopup({ nbQueue: { version: 2, entries: [] } }, async (page, log) => {
    await page.waitForSelector('#message:not(:empty)', WAIT);
    return { message: await page.textContent('#message'), log };
  });
  assert.match(r.message, /Format de la file inconnu/);
  assert.deepEqual(r.log.errors, []);
  assert.ok(r.log.warnings.some((w) => w.startsWith('[NetflixCleaner] popup : ')));
});

e2e('rejet de tabs.create : message visible, aucune pageerror', async () => {
  const r = await withPopup(seedTwoProfiles, async (page, log) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    await page.evaluate(() => {
      browser.tabs = { create: async () => { throw new Error('x'); } };
    });
    await page.getByRole('button', { name: 'Ouvrir les restrictions de Profil A' }).click();
    await page.waitForSelector('#message:not(:empty)', WAIT);
    return { message: await page.textContent('#message'), log };
  });
  assert.equal(r.message, 'Ouverture impossible : x');
  assert.deepEqual(r.log.errors, []);
  assert.ok(r.log.warnings.some((w) => w.startsWith('[NetflixCleaner] popup : ')));
});

e2e('statut inconnu : affiché tel quel, jamais « undefined »', async () => {
  const seed = { nbQueue: { version: 1, entries: [entry('7', 'Titre X', PROFILE_A, 'Profil A', 'skipped')] } };
  const text = await withPopup(seed, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.textContent('body');
  });
  assert.ok(text.includes('Titre X (skipped)'));
  assert.doesNotMatch(text, /undefined/);
});

e2e('updateQueue rejeté pendant « Retirer » : message visible, file inchangée', async () => {
  const r = await withPopup(seedTwoProfiles, async (page, log) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    await page.evaluate(() => browser.storage.local.set({ nbQueue: { version: 2, entries: [] } }));
    await page.getByText('Déjà bannis').click();
    await page.locator('li', { hasText: 'Titre A2' }).getByRole('button', { name: 'Retirer' }).click();
    await page.waitForSelector('#message:not(:empty)', WAIT);
    return {
      message: await page.textContent('#message'),
      stored: await page.evaluate(async () => (await browser.storage.local.get('nbQueue')).nbQueue),
      text: await page.textContent('body'),
      log,
    };
  });
  assert.match(r.message, /^Retrait impossible : Format de la file inconnu/);
  assert.deepEqual(r.stored, { version: 2, entries: [] });
  assert.match(r.text, /Titre A2/);
  assert.deepEqual(r.log.errors, []);
});

e2e('ordre : boutons des restrictions avant le bouton d’historique', async () => {
  const labels = await withPopup(seedTwoProfiles, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.$$eval('button', (bs) => bs.map((b) => b.textContent));
  });
  assert.deepEqual(labels.slice(0, 3), [
    'Ouvrir les restrictions de Profil A',
    'Ouvrir les restrictions de Profil B',
    'Ouvrir l’historique du profil actif',
  ]);
});

// Titres fictifs, dates fictives : le titre R4 et le titre R5 partagent la même date (ordre de la file conservé).
const seedOrdered = {
  nbQueue: {
    version: 1,
    entries: [
      { ...entry('11', 'Titre R1', PROFILE_A, 'Profil A', 'pending'), ratedAt: '2026-11-27T10:00:00.000Z' },
      { ...entry('12', 'Titre R2', PROFILE_A, 'Profil A', 'pending'), ratedAt: '2026-11-29T10:00:00.000Z' },
      { ...entry('13', 'Titre R3', PROFILE_A, 'Profil A', 'not_found'), ratedAt: '2026-11-28T10:00:00.000Z' },
      { ...entry('14', 'Titre R4', PROFILE_A, 'Profil A', 'pending'), ratedAt: '2026-11-28T12:00:00.000Z' },
      { ...entry('15', 'Titre R5', PROFILE_A, 'Profil A', 'pending'), ratedAt: '2026-11-28T12:00:00.000Z' },
    ],
  },
};

e2e('« À bannir » : titres les plus récents d’abord, égalité dans l’ordre de la file', async () => {
  const items = await withPopup(seedOrdered, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.$$eval('[data-nb-profile] ul', (uls) => [...uls[0].querySelectorAll('li')].map((li) => li.textContent));
  });
  // R3 (introuvable) n'est plus dans « À bannir » : il est banni, donc dans « Déjà bannis ».
  assert.deepEqual(items.map((t) => t.split(' (')[0]), ['Titre R2', 'Titre R4', 'Titre R5', 'Titre R1']);
});

e2e('« Déjà bannis » : replié avec le compte, « Retirer » seulement sur les introuvables', async () => {
  const r = await withPopup(seedTwoProfiles, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.evaluate(() => {
      const details = document.querySelector('[data-nb-profile] details');
      const items = [...details.querySelectorAll('li')];
      return {
        open: details.open,
        summary: details.querySelector('summary').textContent,
        removeButtons: details.querySelectorAll('button').length,
        removeOnApplied: items.some((li) => li.textContent.includes('Titre A4') && li.querySelector('button')),
        detailsCount: document.querySelectorAll('[data-nb-profile] details').length,
      };
    });
  });
  assert.equal(r.open, false);
  assert.equal(r.summary, 'Déjà bannis (2)');
  assert.equal(r.removeButtons, 1);
  assert.equal(r.removeOnApplied, false);
  assert.equal(r.detailsCount, 1);
});

e2e('introuvable : hors de « À bannir », listé dans « Déjà bannis » avec « (introuvable) » et « Retirer »', async () => {
  const r = await withPopup(seedTwoProfiles, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.evaluate(() => {
      const section = document.querySelector('[data-nb-profile]');
      const ban = [...section.querySelector('ul').querySelectorAll('li')].map((li) => li.textContent);
      const banned = [...section.querySelector('details ul').querySelectorAll('li')].map((li) => (li.querySelector('span') ?? li).textContent);
      return { ban, banned, retirer: section.querySelector('details li button')?.textContent ?? null };
    });
  });
  assert.ok(r.ban.every((t) => !t.includes('Titre A2')));
  assert.ok(r.banned.includes('Titre A2 (introuvable)'));
  assert.equal(r.retirer, 'Retirer');
});

e2e('« Déjà bannis » : appliqués (appliedAt) et introuvables (ratedAt) triés ensemble, plus récent d’abord', async () => {
  const seed = {
    nbQueue: {
      version: 1,
      entries: [
        { ...entry('21', 'Titre X1', PROFILE_A, 'Profil A', 'applied'), appliedAt: '2026-11-20T10:00:00.000Z' },
        { ...entry('22', 'Titre X2', PROFILE_A, 'Profil A', 'not_found'), ratedAt: '2026-11-25T10:00:00.000Z' },
        { ...entry('23', 'Titre X3', PROFILE_A, 'Profil A', 'applied'), appliedAt: '2026-11-27T10:00:00.000Z' },
      ],
    },
  };
  const banned = await withPopup(seed, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.$$eval('[data-nb-profile] details li', (lis) => lis.map((li) => (li.querySelector('span') ?? li).textContent));
  });
  assert.deepEqual(banned, ['Titre X3', 'Titre X2 (introuvable)', 'Titre X1']);
});

e2e('« À bannir » vide : message « Aucun titre à bannir. », pas de bloc « Déjà bannis » sans titre', async () => {
  const seed = { nbQueue: { version: 1, entries: [entry('16', 'Titre D1', PROFILE_B, 'Profil B', 'applied')] } };
  const r = await withPopup(seed, async (page) => {
    await page.waitForSelector('[data-nb-profile]', WAIT);
    return page.evaluate(() => {
      const section = document.querySelector('[data-nb-profile]');
      return {
        banList: section.querySelector('ul').textContent,
        details: section.querySelectorAll('details').length,
      };
    });
  });
  assert.equal(r.banList, 'Aucun titre à bannir.');
  assert.equal(r.details, 1);
});
