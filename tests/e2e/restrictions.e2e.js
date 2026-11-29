// Préparation des titres sur « Restrictions en matière de programmes » (tâche 9), hors ligne.
// Les fixtures sont figées : les propositions déjà affichées servent de réponse de Netflix.
// Aucun clic ne doit atteindre un bouton de type submit ni un bouton de retrait.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { skipReason, fixturesSkipReason, expected, tryLaunchBrowser, openFixture, openHtml } = require('./harness.js');

const PROFILE_A = 'PROFILA0000000000000000000';
const PROFILE_B = 'PROFILB0000000000000000000';
const RESTRICTIONS = `https://www.netflix.com/settings/restrictions/${PROFILE_A}`;
const BANNER = '[data-nb-restrictions]';
const BUTTON = `${BANNER} button`;
const STATUS = `${BANNER} [role="status"]`;
const INPUT_TAG = /<input\b[^>]*parental-controls\+title-restrictions\+search[^>]*>/;

// Valeurs réelles dans fixtures/expected.json (jamais dans ce fichier).
const [FIXTURE_D_ID, FIXTURE_D_TITLE] = expected.proposals ? expected.proposals[0] : [];
const [FIXTURE_E_ID, FIXTURE_E_TITLE] = expected.restricted ? expected.restricted[0] : [];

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

// Espion de clics posé avant les scripts : cible, option de proposition, bouton submit, bouton de retrait, onglet.
const SPY = () => {
  window.__clicks = [];
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target instanceof Element ? e.target : null;
      window.__clicks.push({
        option: el?.closest('li[role="option"]')?.getAttribute('data-value') ?? null,
        submit: Boolean(el?.closest('button[type="submit"]')),
        remove: Boolean(el?.closest('[data-uia$="remove-button"]')),
        tab: Boolean(el?.closest('[data-uia="parental-controls+tabs+tab"]')),
      });
    },
    true,
  );
};

// Journal des états du bandeau (statut, Préparer, Reprendre) à chaque mutation : vérifie l'ordre sans attente fixe.
const TRACE = () => {
  window.__trace = [];
  new MutationObserver(() => {
    const status = document.querySelector('[data-nb-restrictions] [role="status"]')?.textContent;
    const buttons = document.querySelectorAll('[data-nb-restrictions] button');
    if (status === undefined || buttons.length < 2) return;
    const entry = `${status}|${buttons[0].disabled}|${buttons[1].disabled}`;
    if (window.__trace.at(-1) !== entry) window.__trace.push(entry);
  }).observe(document, { childList: true, subtree: true, characterData: true });
};

// Ouvre la fixture avec un stockage pré-rempli, exécute fn(page, pageErrors), puis ferme l'onglet.
async function withPage(fixture, seed, fn, transform) {
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', (err) => pageErrors.push(err));
  try {
    await page.addInitScript((s) => {
      window.__nbSeed = s;
    }, seed);
    await page.addInitScript(SPY);
    await page.addInitScript(TRACE);
    await openFixture(page, fixture, RESTRICTIONS, transform ?? (fixture === 'restrictions-proposals.html' ? followSearchInput : undefined));
    return await fn(page, pageErrors);
  } finally {
    await page.close();
  }
}

// Comme withPage, mais sur une page synthétique en ligne (HTML du test, aucune fixture).
async function withHtml(html, seed, fn) {
  const page = await browser.newPage();
  try {
    await page.addInitScript((s) => {
      window.__nbSeed = s;
    }, seed);
    await openHtml(page, html, RESTRICTIONS);
    return await fn(page);
  } finally {
    await page.close();
  }
}

// Titre à préparer : entrée pending du profil A.
const pending = (netflixId, title, profileId = PROFILE_A) => ({
  netflixId,
  title,
  profileId,
  profileName: 'Profil A',
  ratedAt: '2026-11-28T10:00:00.000Z',
  source: 'capture',
  status: 'pending',
});

const seedWith = (entries, version = 1) => ({ nbQueue: { version, entries } });

// Entrées de la file dans le faux stockage.
const readEntries = (page) =>
  page.evaluate(async () => (await browser.storage.local.get('nbQueue')).nbQueue?.entries ?? []);

// Attend la fin de l'initialisation : le bouton a reçu son compte (texte « Préparer … ») et la lecture de la liste
// est terminée (statut « Lecture de la liste… » retiré par load).
const waitInit = (page) =>
  page.waitForFunction(
    () =>
      document.querySelector('[data-nb-restrictions] button')?.textContent.startsWith('Préparer') &&
      document.querySelector('[data-nb-restrictions] [role="status"]')?.textContent !== 'Lecture de la liste des restrictions…',
  );

// Fin réelle d'une préparation : statut final rétabli seulement après le rechargement de la liste.
const waitDone = (page) =>
  page.waitForFunction((sel) => document.querySelector(sel)?.textContent === 'Préparation terminée.', STATUS);

// Accélère les attentes du pilote (délais bornés, ici nuls) avant un clic de préparation.
async function prepareAndWait(page) {
  await page.evaluate(() => {
    NB.restrictions.settings.clearWaitMs = 0;
    NB.restrictions.settings.proposalsWaitMs = 200;
    NB.restrictions.settings.pollMs = 20;
  });
  await page.waitForSelector(`${BUTTON}:not([disabled])`);
  await page.click(BUTTON);
  await waitDone(page);
}

const clicksOf = (page) => page.evaluate(() => window.__clicks);

// Fixture sans panneau au chargement, comme Netflix : seul le panneau de l'onglet actif est monté.
// Le panneau « restrictions » est retiré au chargement et remonté seulement au clic sur son onglet.
const PANEL_SCRIPT = `<script>
  const panel = document.getElementById('panel-title-restrictions');
  const placeholder = document.createElement('div');
  panel.replaceWith(placeholder);
  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-uia="parental-controls+tabs+tab"]');
    if (tab && tab.getAttribute('aria-controls') === 'panel-title-restrictions') placeholder.replaceWith(panel);
  }, true);
</script>`;
const hidePanelUntilTab = (html) => html.replace('</body>', () => `${PANEL_SCRIPT}</body>`);

// Fixture sans champ et sans onglet qui le révèle : rien ne doit être fait.
const removeInput = (html) => html.replace(INPUT_TAG.exec(html)[0], () => '');
// Champ retiré de la fixture mais gardé dans un gabarit #nb-stash, pour le remettre en place pendant le test.
const stashInput = (html) => html.replace(INPUT_TAG.exec(html)[0], (tag) => `<template id="nb-stash">${tag}</template>`);

e2e('bandeau présent une seule fois, même si initRestrictions est rappelé', async () => {
  const count = await withPage('restrictions.html', {}, async (page) => {
    await page.waitForSelector(BANNER);
    await page.evaluate(() => NB.restrictions.initRestrictions(document, location));
    await page.evaluate(() => NB.restrictions.initRestrictions(document, location));
    return page.evaluate(() => document.querySelectorAll('[data-nb-restrictions]').length);
  });
  assert.equal(count, 1);
});

// Netflix retire le bandeau (redessin) : le même nœud, avec ses écouteurs, est réinséré sans rechargement.
e2e('bandeau retiré par la page : réinséré, même nœud, sans nouvelle initialisation', async () => {
  const result = await withPage('restrictions.html', {}, async (page) => {
    await waitInit(page);
    await page.evaluate(() => {
      window.__nbBanner = document.querySelector('[data-nb-restrictions]');
      window.__nbBanner.remove();
    });
    await page.waitForFunction(() => document.querySelector('[data-nb-restrictions]')?.isConnected);
    return page.evaluate(() => ({
      same: document.querySelector('[data-nb-restrictions]') === window.__nbBanner,
      count: document.querySelectorAll('[data-nb-restrictions]').length,
    }));
  });
  assert.equal(result.same, true);
  assert.equal(result.count, 1);
});

e2e('initRestrictions renvoie true une fois monté, false sans profil actif', async () => {
  const { mounted, withoutProfile } = await withPage('restrictions.html', {}, async (page) => {
    await page.waitForSelector(BANNER);
    const mounted = await page.evaluate(() => NB.restrictions.initRestrictions(document, location));
    const withoutProfile = await page.evaluate(() => {
      NB.selectors.readActiveProfile = () => null;
      return NB.restrictions.initRestrictions(document, location);
    });
    return { mounted, withoutProfile };
  });
  assert.equal(mounted, true);
  assert.equal(withoutProfile, false);
});

e2e('panneau absent au chargement : bandeau posé, onglet cliqué, puis champ trouvé', async () => {
  const result = await withPage(
    'restrictions.html',
    {},
    async (page) => {
      await waitInit(page);
      const clicks = await clicksOf(page);
      const hasInput = await page.evaluate(
        () => document.querySelector('input[data-uia="parental-controls+title-restrictions+search"]') !== null,
      );
      const status = await page.textContent(STATUS);
      return { tabClicked: clicks.some((c) => c.tab), hasInput, status };
    },
    hidePanelUntilTab,
  );
  assert.equal(result.tabClicked, true);
  assert.equal(result.hasInput, true);
  assert.equal(result.status, '');
});

e2e('réconciliation : entrée pending du profil A passe à applied, celle du profil B reste pending', async () => {
  const entries = await withPage(
    'restrictions.html',
    seedWith([
      pending(FIXTURE_E_ID, FIXTURE_E_TITLE, PROFILE_A),
      pending(FIXTURE_E_ID, FIXTURE_E_TITLE, PROFILE_B),
    ]),
    async (page) => {
      await waitInit(page);
      return readEntries(page);
    },
    withoutDefaultShowMore,
  );
  const [mine, other] = entries;
  assert.equal(mine.status, 'applied');
  assert.ok(typeof mine.appliedAt === 'string');
  assert.equal(other.status, 'pending');
});

e2e('préparation : clic sur la proposition attendue, aucun submit ni retrait, bilan et statut pending', async () => {
  const result = await withPage(
    'restrictions-proposals.html',
    seedWith([pending(FIXTURE_D_ID, FIXTURE_D_TITLE)]),
    async (page) => {
      await waitInit(page);
      await prepareAndWait(page);
      const clicks = await clicksOf(page);
      const text = await page.textContent(BANNER);
      const entries = await readEntries(page);
      return { clicks, text, status: entries[0].status };
    },
  );
  const options = result.clicks.filter((c) => c.option !== null).map((c) => c.option);
  assert.deepEqual(options, [`Video:${FIXTURE_D_ID}`]);
  assert.equal(result.clicks.some((c) => c.submit || c.remove), false);
  assert.ok(result.text.includes(`Préparés (1) : ${FIXTURE_D_TITLE}`), result.text);
  assert.ok(result.text.includes('Titres ajoutés aux restrictions par Netflix au fil de la préparation.'), result.text);
  assert.equal(result.status, 'pending');
});

e2e('préparation : titre introuvable donne not_found dans le bilan, aucun clic sur une proposition', async () => {
  const result = await withPage(
    'restrictions-proposals.html',
    seedWith([pending('90000001', 'Gaspard Roc')]),
    async (page) => {
      await waitInit(page);
      await prepareAndWait(page);
      const clicks = await clicksOf(page);
      const text = await page.textContent(BANNER);
      const entries = await readEntries(page);
      return { clicks, text, status: entries[0].status };
    },
  );
  assert.equal(result.clicks.some((c) => c.option !== null), false);
  assert.ok(result.text.includes('Introuvables (1) : Gaspard Roc'), result.text);
  assert.equal(result.status, 'not_found');
});

e2e('file en format inconnu : message d’erreur visible, aucune exception de page, file inchangée', async () => {
  const result = await withPage(
    'restrictions.html',
    seedWith([pending(FIXTURE_E_ID, FIXTURE_E_TITLE)], 2),
    async (page, pageErrors) => {
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.textContent.includes('Format de la file inconnu'),
        STATUS,
      );
      const version = await page.evaluate(async () => (await browser.storage.local.get('nbQueue')).nbQueue.version);
      return { errors: pageErrors.length, version };
    },
  );
  assert.equal(result.errors, 0);
  assert.equal(result.version, 2);
});

e2e('champ disparu avant le clic : erreur fatale, rien n’est cliqué, file intacte', async () => {
  const result = await withPage(
    'restrictions-proposals.html',
    seedWith([pending(FIXTURE_D_ID, FIXTURE_D_TITLE)]),
    async (page) => {
      await waitInit(page);
      await page.evaluate(() =>
        document.querySelector('input[data-uia="parental-controls+title-restrictions+search"]').remove(),
      );
      await page.waitForSelector(`${BUTTON}:not([disabled])`);
      await page.click(BUTTON);
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.textContent.startsWith('Préparation interrompue'),
        STATUS,
      );
      const clicks = await clicksOf(page);
      const entries = await readEntries(page);
      return { clicks, status: entries[0].status };
    },
  );
  assert.equal(result.clicks.some((c) => c.option !== null || c.submit || c.remove), false);
  assert.equal(result.status, 'pending');
});

e2e('seconde préparation dans la même visite : titre déjà préparé donne already, sans nouveau clic sur une proposition', async () => {
  const result = await withPage(
    'restrictions-proposals.html',
    seedWith([pending(FIXTURE_D_ID, FIXTURE_D_TITLE)]),
    async (page) => {
      await waitInit(page);
      await prepareAndWait(page);
      // Entrée restreinte ajoutée après la fin du premier passage (aucune écriture en cours) : le rechargement
      // de fin du second passage la passe à applied.
      await page.evaluate(async (entry) => {
        const q = (await browser.storage.local.get('nbQueue')).nbQueue;
        q.entries.push(entry);
        await browser.storage.local.set({ nbQueue: q });
      }, pending(FIXTURE_E_ID, FIXTURE_E_TITLE));
      await page.waitForSelector(`${BUTTON}:not([disabled])`);
      await page.click(BUTTON);
      // La ligne « Déjà présents » contenant le titre n'existe qu'à partir du bilan du second passage.
      await page.waitForFunction(
        (title) =>
          [...document.querySelectorAll('[data-nb-restrictions] p')].some(
            (p) => p.textContent.startsWith('Déjà présents') && p.textContent.includes(title),
          ),
        FIXTURE_D_TITLE,
      );
      await waitDone(page);
      const clicks = await clicksOf(page);
      const entries = await readEntries(page);
      const already = await page.evaluate(
        () => [...document.querySelectorAll('[data-nb-restrictions] p')].map((p) => p.textContent).find((t) => t.startsWith('Déjà présents')),
      );
      return { options: clicks.filter((c) => c.option !== null).map((c) => c.option), entries, already };
    },
  );
  // Un seul clic de proposition, celui du premier passage : il n'est pas recliqué.
  assert.deepEqual(result.options, [`Video:${FIXTURE_D_ID}`]);
  assert.ok(result.already.includes(FIXTURE_D_TITLE), result.already);
  assert.equal(result.entries.find((e) => e.netflixId === FIXTURE_E_ID).status, 'applied');
});

// Lecture initiale : le compteur s'affiche, mais Préparer et Reprendre restent désactivés jusqu'à la fin de load.
e2e('lecture initiale : Préparer et Reprendre désactivés pendant la lecture, compteur affiché', async () => {
  const trace = await withPage('restrictions-proposals.html', seedWith([pending(FIXTURE_D_ID, FIXTURE_D_TITLE)]), async (page) => {
    await waitInit(page);
    return page.evaluate(() => window.__trace);
  });
  const reading = trace.filter((e) => e.startsWith('Lecture de la liste des restrictions…|'));
  assert.ok(reading.length > 0, trace.join('\n'));
  for (const e of reading) assert.equal(e, 'Lecture de la liste des restrictions…|true|true');
});

// Fin de préparation : le rechargement de la liste affiche « Mise à jour… », puis le statut final est rétabli.
e2e('fin de préparation : statut « Mise à jour… » pendant le rechargement, puis statut final', async () => {
  const trace = await withPage('restrictions-proposals.html', seedWith([pending(FIXTURE_D_ID, FIXTURE_D_TITLE)]), async (page) => {
    await waitInit(page);
    await prepareAndWait(page);
    return page.evaluate(() => window.__trace);
  });
  assert.ok(
    trace.some((e) => e.startsWith('Mise à jour de la liste des restrictions…|')),
    trace.join('\n'),
  );
  assert.ok(trace.at(-1).startsWith('Préparation terminée.|'), trace.at(-1));
});

// Premier set du stockage refusé (une seule fois) : la lecture échoue après avoir trouvé le champ.
// Le shim définit browser en affectation globale : le setter reçoit l'objet et remplace set avant son usage.
const REJECT_FIRST_WRITE = () => {
  let rejected = false;
  Object.defineProperty(window, 'browser', {
    configurable: true,
    set(api) {
      const local = api.storage.local;
      const set = local.set;
      local.set = async (obj) => {
        if (!rejected) {
          rejected = true;
          throw new Error('écriture refusée (test)');
        }
        return set(obj);
      };
      Object.defineProperty(window, 'browser', { value: api, writable: true, configurable: true });
    },
  });
};

// Écriture refusée pendant la lecture : Réessayer reste visible, puis relance la lecture et le masque.
e2e('écriture refusée pendant la lecture : Réessayer visible, Réessayer relance la lecture', async () => {
  const page = await browser.newPage();
  try {
    await page.addInitScript((s) => {
      window.__nbSeed = s;
    }, seedWith([pending(FIXTURE_D_ID, FIXTURE_D_TITLE)]));
    await page.addInitScript(REJECT_FIRST_WRITE);
    await openFixture(page, 'restrictions-proposals.html', RESTRICTIONS, followSearchInput);
    await page.waitForFunction(() =>
      document.querySelector('[data-nb-restrictions] [role="status"]')?.textContent.startsWith('Initialisation impossible'),
    );
    const retry = page.getByRole('button', { name: 'Réessayer' });
    assert.equal(await retry.isVisible(), true);
    await retry.click();
    await page.waitForFunction(() => {
      const status = document.querySelector('[data-nb-restrictions] [role="status"]')?.textContent;
      const retryButton = [...document.querySelectorAll('[data-nb-restrictions] button')].find((b) => b.textContent === 'Réessayer');
      return status === '' && retryButton?.hidden === true;
    });
  } finally {
    await page.close();
  }
});

// Nouveau bandeau pendant une préparation du même profil : sa lecture initiale n'hérite pas du vol en cours et aboutit.
e2e('nouveau bandeau pendant une préparation : sa lecture aboutit, pas de blocage sur « Lecture… »', async () => {
  const result = await withPage('restrictions-proposals.html', seedWith([NEUTRE]), async (page) => {
    await waitInit(page);
    await page.evaluate(() => {
      NB.restrictions.settings.clearWaitMs = 0;
      NB.restrictions.settings.proposalsWaitMs = 3000;
      NB.restrictions.settings.pollMs = 20;
    });
    await page.waitForSelector(`${BUTTON}:not([disabled])`);
    await page.click(BUTTON);
    // Ancien bandeau retiré hors page des restrictions : son observateur se déconnecte avant la restauration.
    await page.evaluate(async () => {
      const original = NB.selectors.isRestrictionsPage;
      NB.selectors.isRestrictionsPage = () => false;
      document.querySelector('[data-nb-restrictions]').remove();
      await new Promise((resolve) => setTimeout(resolve, 0));
      NB.selectors.isRestrictionsPage = original;
    });
    return page.evaluate(async () => {
      await NB.restrictions.initRestrictions(document, location);
      const banners = document.querySelectorAll('[data-nb-restrictions]');
      return { count: banners.length, status: banners[0]?.querySelector('[role="status"]')?.textContent };
    });
  });
  assert.equal(result.count, 1);
  assert.equal(result.status, '');
});

// Champ absent dès le chargement : attente bornée (settings.waitMs, 10 s par défaut) puis message. Le bandeau reste monté,
// l'onglet n'est cliqué qu'une fois. Le bandeau n'est pas retiré à la main : il est gardé par son observateur.
e2e('champ introuvable : bandeau gardé avec message et « Réessayer », onglet cliqué une seule fois, file intacte', async () => {
  const result = await withPage('restrictions.html', seedWith([NEUTRE]), async (page) => {
    await page.waitForFunction(() =>
      document.querySelector('[data-nb-restrictions] [role="status"]')?.textContent.startsWith('Champ de recherche introuvable'),
    );
    await page.waitForTimeout(1500);
    const clicks = await clicksOf(page);
    return {
      tabClicks: clicks.filter((c) => c.tab).length,
      count: await page.locator(BANNER).count(),
      status: await page.textContent(STATUS),
      retryVisible: await page.getByRole('button', { name: 'Réessayer' }).isVisible(),
      entries: await readEntries(page),
      clicks,
    };
  }, removeInput);
  assert.equal(result.tabClicks, 1);
  assert.equal(result.count, 1);
  assert.ok(result.status.includes('Champ de recherche introuvable'), result.status);
  assert.equal(result.retryVisible, true);
  assert.equal(result.clicks.some((c) => c.option !== null || c.submit || c.remove), false);
  assert.equal(result.entries[0].status, 'pending');
});

// Titre neutre (valeurs inventées) : sa saisie ne trouve aucune proposition.
const NEUTRE = pending('1000002', 'Titre neutre deux');

e2e('préparation : erreur fatale au 2e titre, second passage ne reclique pas le 1er', async () => {
  const result = await withPage(
    'restrictions-proposals.html',
    seedWith([pending(FIXTURE_D_ID, FIXTURE_D_TITLE), NEUTRE]),
    async (page) => {
      await waitInit(page);
      // Champ masqué dès qu'une proposition est cliquée : le 2e titre lève une erreur fatale.
      await page.evaluate(() => {
        NB.restrictions.settings.clearWaitMs = 0;
        NB.restrictions.settings.proposalsWaitMs = 200;
        NB.restrictions.settings.pollMs = 20;
        const findInput = NB.selectors.findRestrictionInput;
        NB.selectors.findRestrictionInput = (doc, profileId) => (window.__hideField ? null : findInput(doc, profileId));
        document.addEventListener(
          'click',
          (e) => {
            if (e.target instanceof Element && e.target.closest('li[role="option"]')) window.__hideField = true;
          },
          true,
        );
      });
      await page.waitForSelector(`${BUTTON}:not([disabled])`);
      await page.click(BUTTON);
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.textContent.startsWith('Préparation interrompue'),
        STATUS,
      );
      // Champ rétabli : second passage, qui ne doit pas recliquer le 1er titre déjà ajouté.
      await page.evaluate(() => {
        window.__hideField = false;
      });
      await page.waitForSelector(`${BUTTON}:not([disabled])`);
      await page.click(BUTTON);
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.textContent === 'Préparation terminée.',
        STATUS,
      );
      return { clicks: await clicksOf(page), text: await page.textContent(BANNER) };
    },
  );
  const options = result.clicks.filter((c) => c.option !== null).map((c) => c.option);
  assert.deepEqual(options, [`Video:${FIXTURE_D_ID}`]);
  assert.ok(result.text.includes(`Déjà présents (1) : ${FIXTURE_D_TITLE}`), result.text);
});

e2e('champ rétabli : clic de confiance sur « Réessayer » relance la lecture, le bandeau devient fonctionnel', async () => {
  const result = await withPage('restrictions.html', seedWith([NEUTRE]), async (page) => {
    await page.waitForFunction(() =>
      document.querySelector('[data-nb-restrictions] [role="status"]')?.textContent.startsWith('Champ de recherche introuvable'),
    );
    // Champ remis en place (gabarit #nb-stash), puis « Réessayer » : le statut est vidé en fin de lecture.
    await page.evaluate(() => {
      document.body.append(document.getElementById('nb-stash').content.cloneNode(true));
    });
    await page.getByRole('button', { name: 'Réessayer' }).click();
    await page.waitForFunction((sel) => document.querySelector(sel)?.textContent === '', STATUS);
    await waitInit(page);
    return {
      count: await page.locator(BANNER).count(),
      text: await page.textContent(BANNER),
      status: await page.textContent(STATUS),
      retryVisible: await page.getByRole('button', { name: 'Réessayer' }).isVisible(),
      button: await page.textContent(BUTTON),
    };
  }, stashInput);
  assert.equal(result.count, 1);
  assert.equal(result.status, '');
  assert.equal(result.retryVisible, false);
  assert.equal(result.button, 'Préparer 1 titre');
  assert.ok(result.text.includes('1 titre en attente pour ce profil'), result.text);
});

// Introuvable = banni : jamais recherché à nouveau, donc exclu du compteur « en attente ».
e2e('introuvable : exclu de la préparation et du compteur « en attente »', async () => {
  const seed = seedWith([pending('200000101', 'Titre neutre A'), { ...pending('200000102', 'Titre neutre B'), status: 'not_found' }]);
  const result = await withPage('restrictions.html', seed, async (page) => {
    await waitInit(page);
    return { button: await page.textContent(BUTTON), text: await page.textContent(BANNER) };
  });
  assert.equal(result.button, 'Préparer 1 titre');
  assert.ok(result.text.includes('1 titre en attente pour ce profil'), result.text);
});

e2e('initRestrictions : bandeau d’un autre profil retiré', async () => {
  const count = await withPage('restrictions.html', {}, async (page) => {
    await page.waitForSelector(BANNER);
    await page.evaluate(() => {
      NB.selectors.readActiveProfile = () => ({ id: 'PROFILB0000000000000000000', name: 'Profil B' });
      return NB.restrictions.initRestrictions(document, location);
    });
    return page.locator(BANNER).count();
  });
  assert.equal(count, 0);
});

// Bandeau du profil B présent sur la page du profil A : il est remplacé par un bandeau du profil A, un seul.
e2e('initRestrictions : bandeau d’un profil B présent sur la page du profil A, remplacé par un seul bandeau du profil A', async () => {
  const result = await withPage('restrictions.html', {}, async (page) => {
    await page.waitForSelector(BANNER);
    await page.evaluate((profileB) => {
      document.querySelector('[data-nb-restrictions]').setAttribute('data-nb-profile', profileB);
    }, PROFILE_B);
    await page.evaluate(() => NB.restrictions.initRestrictions(document, location));
    return page.evaluate(() =>
      [...document.querySelectorAll('[data-nb-restrictions]')].map((el) => el.getAttribute('data-nb-profile')),
    );
  });
  assert.deepEqual(result, [PROFILE_A]);
});

// Ancien stock : entrée importée (source « import »), soumise à la règle des cinq réponses vides.
const oldPending = (netflixId, title, profileId = PROFILE_A) => ({ ...pending(netflixId, title, profileId), source: 'import' });
// Titres inventés sans proposition dans la fixture de propositions.
const NEUTRES = [1, 2, 3, 4, 5, 6].map((i) => oldPending(`200000${i}`, `Titre neutre ${i}`));
const readBacklog = (page) => page.evaluate(async () => (await browser.storage.local.get('nbBacklog')).nbBacklog);
const pausedBacklog = (examinedIds) => ({ version: 1, profiles: { [PROFILE_A]: { paused: true, examinedIds } } });
// Journal des saisies dans le champ de recherche, pour vérifier qu'un titre n'est pas recherché deux fois.
const SPY_TYPED = () => {
  window.__typed = [];
  document.addEventListener(
    'input',
    (e) => {
      if (e.target.matches('input[data-uia="parental-controls+title-restrictions+search"]') && e.target.value) {
        window.__typed.push(e.target.value);
      }
    },
    true,
  );
};
const SHOW_MORE = 'parental-controls+title-restrictions+restricted-titles-list+show-more-button';
// Bouton « Voir plus » injecté en tête du document : inerte, ou disparaissant au clic si onClick est fourni.
const withShowMore = (onClick) => (html) =>
  html.replace(/<body[^>]*>/, (m) =>
    `${m}<button type="button" id="nb-more" data-uia="${SHOW_MORE}"${onClick}>Voir plus</button>`,
  );
// Retire le « Voir plus » du fixture (inerte par défaut), sauf celui injecté par withShowMore.
const withoutDefaultShowMore = (html) =>
  html.replace('</body>', () => `<script>document.querySelectorAll('[data-uia="${SHOW_MORE}"]').forEach((e) => { if (e.id !== 'nb-more') e.remove(); });</script></body>`);
// Fixture de propositions : la liste suit le champ, comme Netflix (vide après effacement, présente après saisie).
const followSearchInput = (html) =>
  html.replace('</body>', () => `<script>
    const input = document.querySelector('input[data-uia="parental-controls+title-restrictions+search"]');
    const listbox = document.getElementById(input.getAttribute('aria-controls'));
    const saved = [...listbox.querySelectorAll('li[role="option"]')];
    input.addEventListener('input', () => {
      listbox.replaceChildren(...(input.value ? saved.map((li) => li.cloneNode(true)) : []));
    });
  </script></body>`);
// Retire les propositions statiques du fixture : la recherche obtient une réponse vide confirmée.
const withoutProposals = (html) =>
  html.replace('</body>', () => `<script>document.querySelectorAll('li[role="option"]').forEach((e) => e.remove());</script></body>`);

e2e('ancien stock : cinq absences confirmées de suite mettent en pause, examinedIds conservés', async () => {
  const result = await withPage(
    'restrictions-proposals.html',
    { nbQueue: { version: 1, entries: NEUTRES } },
    async (page) => {
      await waitInit(page);
      await prepareAndWait(page);
      return {
        backlog: await readBacklog(page),
        text: await page.textContent(BANNER),
        entries: await readEntries(page),
      };
    },
    withoutProposals,
  );
  const state = result.backlog.profiles[PROFILE_A];
  assert.equal(state.paused, true);
  assert.deepEqual(state.examinedIds, NEUTRES.slice(0, 5).map((e) => e.netflixId));
  assert.ok(result.text.includes('Ancien stock en pause : 1 titre restant'), result.text);
  assert.equal(result.entries.find((e) => e.netflixId === NEUTRES[5].netflixId).status, 'pending');
});

e2e('pause : les nouvelles captures sont traitées, l ancien stock n est pas recherché', async () => {
  const capture = pending(FIXTURE_D_ID, FIXTURE_D_TITLE);
  const result = await withPage(
    'restrictions-proposals.html',
    { nbQueue: { version: 1, entries: [...NEUTRES, capture] }, nbBacklog: pausedBacklog([]) },
    async (page) => {
      await page.evaluate(SPY_TYPED);
      await waitInit(page);
      await prepareAndWait(page);
      return {
        typed: await page.evaluate(() => window.__typed),
        options: (await clicksOf(page)).filter((c) => c.option !== null).map((c) => c.option),
        entries: await readEntries(page),
      };
    },
  );
  assert.deepEqual(result.options, [`Video:${FIXTURE_D_ID}`]);
  assert.deepEqual(result.typed, [FIXTURE_D_TITLE]);
  assert.equal(result.entries.find((e) => e.netflixId === FIXTURE_D_ID).status, 'pending');
});

e2e('reprise : bouton de confiance, aucun titre déjà examiné recherché à nouveau', async () => {
  const examined = NEUTRES.slice(0, 5).map((e) => e.netflixId);
  const result = await withPage(
    'restrictions-proposals.html',
    { nbQueue: { version: 1, entries: NEUTRES }, nbBacklog: pausedBacklog(examined) },
    async (page) => {
      await page.evaluate(SPY_TYPED);
      await waitInit(page);
      const before = await page.textContent(BANNER);
      await page.getByRole('button', { name: 'Reprendre l’ancien stock' }).click();
      await page.waitForFunction(
        (sel) => document.querySelector(sel)?.textContent === 'Préparation terminée.',
        STATUS,
      );
      return {
        before,
        typed: await page.evaluate(() => window.__typed),
        backlog: await readBacklog(page),
        text: await page.textContent(BANNER),
      };
    },
    withoutProposals,
  );
  assert.ok(result.before.includes('Ancien stock en pause : 1 titre restant'), result.before);
  assert.deepEqual(result.typed, [NEUTRES[5].title]);
  assert.equal(result.backlog.profiles[PROFILE_A].paused, false);
  assert.deepEqual(result.backlog.profiles[PROFILE_A].examinedIds, [...examined, NEUTRES[5].netflixId]);
  assert.equal(result.text.includes('Ancien stock en pause'), false);
});

// Liste incomplète : un titre présent prouve la restriction (applied), un titre absent reste pending (aucune absence conclue).
e2e('pagination incomplète : « Voir plus » inerte, titre présent applied, titre absent pending', async () => {
  const entries = await withPage(
    'restrictions.html',
    seedWith([pending(FIXTURE_E_ID, FIXTURE_E_TITLE), NEUTRE]),
    async (page) => {
      await waitInit(page);
      return readEntries(page);
    },
    withShowMore(''),
  );
  assert.equal(entries[0].status, 'applied');
  assert.equal(entries[1].status, 'pending');
});

e2e('pagination complète : « Voir plus » disparu après dépliage, réconciliation positive', async () => {
  const entries = await withPage(
    'restrictions.html',
    seedWith([pending(FIXTURE_E_ID, FIXTURE_E_TITLE)]),
    async (page) => {
      await waitInit(page);
      return readEntries(page);
    },
    (html) => withShowMore(' onclick="this.remove()"')(withoutDefaultShowMore(html)),
  );
  assert.equal(entries[0].status, 'applied');
});

e2e('ancien stock préparé : titre non examiné, traitable à la visite suivante', async () => {
  const examinedIds = await withPage(
    'restrictions-proposals.html',
    { nbQueue: { version: 1, entries: [oldPending(FIXTURE_D_ID, FIXTURE_D_TITLE)] } },
    async (page) => {
      await waitInit(page);
      await prepareAndWait(page);
      return (await readBacklog(page)).profiles[PROFILE_A].examinedIds;
    },
  );
  assert.deepEqual(examinedIds, []);
});

e2e('compteur du bouton : même liste que la préparation, examinés exclus', async () => {
  const text = await withPage(
    'restrictions-proposals.html',
    {
      nbQueue: { version: 1, entries: [pending(FIXTURE_D_ID, FIXTURE_D_TITLE), ...NEUTRES.slice(0, 3)] },
      nbBacklog: { version: 1, profiles: { [PROFILE_A]: { paused: false, examinedIds: [NEUTRES[0].netflixId] } } },
    },
    async (page) => {
      await waitInit(page);
      return page.textContent(BUTTON);
    },
  );
  assert.equal(text, 'Préparer 3 titres');
});

e2e('pause : exactement cinq absences de l ancien stock, la cinquième est la dernière entrée', async () => {
  const backlog = await withPage(
    'restrictions-proposals.html',
    { nbQueue: { version: 1, entries: NEUTRES.slice(0, 5) } },
    async (page) => {
      await waitInit(page);
      await prepareAndWait(page);
      return readBacklog(page);
    },
    withoutProposals,
  );
  assert.equal(backlog.profiles[PROFILE_A].paused, true);
});

e2e('Réessayer : double clic ne lance qu une lecture de la liste', async () => {
  const tabClicks = await withPage(
    'restrictions.html',
    {},
    async (page) => {
      await page.waitForFunction(() => document.querySelector('[data-nb-restrictions] [role="status"]')?.textContent.startsWith('Champ de recherche introuvable'));
      const before = (await clicksOf(page)).filter((c) => c.tab).length;
      await page.evaluate(() => { NB.restrictions.settings.waitMs = 50; });
      await page.getByRole('button', { name: 'Réessayer' }).dblclick();
      await page.waitForTimeout(1000);
      return (await clicksOf(page)).filter((c) => c.tab).length - before;
    },
    removeInput,
  );
  assert.equal(tabClicks, 1);
});

// Page synthétique (titres fictifs) : Netflix ajoute le titre à la liste restreinte dès la proposition cliquée.
const SYNTH_ID = '3000001';
const SYNTH_TITLE = 'Titre fictif alpha';
const SYNTH_HTML = `<!doctype html>
<html><body>
<div data-uia="parental-controls+tabs"><button type="button" data-uia="parental-controls+tabs+tab" aria-controls="panel-title-restrictions">Restrictions</button></div>
<div id="panel-title-restrictions">
<input data-uia="parental-controls+title-restrictions+search" aria-controls="nb-list" autocomplete="off">
<ul id="nb-list"><li role="option" data-value="Video:${SYNTH_ID}">${SYNTH_TITLE}</li></ul>
<ul data-uia="parental-controls+title-restrictions+restricted-titles-list"></ul>
</div>
<script>
  const input = document.querySelector('input[data-uia="parental-controls+title-restrictions+search"]');
  const listbox = document.getElementById('nb-list');
  const saved = [...listbox.querySelectorAll('li[role="option"]')].map((li) => li.cloneNode(true));
  input.addEventListener('input', () => {
    listbox.replaceChildren(...(input.value ? saved.map((li) => li.cloneNode(true)) : []));
  });
  listbox.addEventListener('click', (e) => {
    const option = e.target.closest('li[role="option"]');
    if (!option) return;
    const id = option.getAttribute('data-value').slice('Video:'.length);
    const uia = 'parental-controls+title-restrictions+restricted-titles-list+item-Video:' + id;
    const text = document.createElement('span');
    text.textContent = option.textContent;
    const label = document.createElement('span');
    label.setAttribute('data-uia', uia + '+label');
    label.append(text);
    const item = document.createElement('li');
    item.setAttribute('data-uia', uia);
    item.append(label);
    document.querySelector('[data-uia="parental-controls+title-restrictions+restricted-titles-list"]').append(item);
  });
</script>
</body></html>`;

// Après « Préparer » : le titre ajouté par Netflix passe à applied et le compteur baisse, sans rechargement de la page.
e2e('après préparation : titre ajouté par Netflix passe à applied, compteur mis à jour sans rechargement', async () => {
  const result = await withHtml(SYNTH_HTML, seedWith([pending(SYNTH_ID, SYNTH_TITLE)]), async (page) => {
    await waitInit(page);
    await page.evaluate(() => {
      window.__nbNoReload = true;
    });
    await prepareAndWait(page);
    await page.waitForFunction(() => document.querySelector('[data-nb-restrictions] button')?.textContent === 'Préparer 0 titre');
    return {
      noReload: await page.evaluate(() => window.__nbNoReload === true),
      banner: await page.textContent(BANNER),
      entries: await readEntries(page),
    };
  });
  assert.equal(result.noReload, true);
  assert.ok(result.banner.includes('0 titre en attente pour ce profil'), result.banner);
  assert.equal(result.entries[0].status, 'applied');
});
