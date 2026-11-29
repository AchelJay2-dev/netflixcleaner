// Tests de la boucle de préparation, du bilan et de la réconciliation (tâche 4).
const test = require('node:test');
const assert = require('node:assert');
const { runPreparation, buildReport, applyOutcomes, reconcileApplied, adoptRestricted, createSingleFlight } = require('../../src/lib/preparation.js');

const NOW = '2026-11-28T10:00:00.000Z';
// Titres et identifiants inventés (aucune donnée réelle dans tests/).
const ALFA = 'Titre Alfa';
const BRAVO = 'Titre Bravo';

// Faux pilote : journalise chaque appel. propose(title) donne les propositions affichées,
// failType liste les titres dont la saisie lève une erreur.
function makeDriver({ propose = () => [], failType = [], clearResult } = {}) {
  const calls = [];
  let current = null;
  const driver = {
    async clear() {
      calls.push('clear');
      return clearResult;
    },
    async type(title) {
      calls.push(`type:${title}`);
      if (failType.includes(title)) throw new Error('délai dépassé');
      current = title;
    },
    // Valeur du champ lue avec les propositions : la valeur saisie, sauf dans les tests de péremption.
    async waitProposals() {
      calls.push('waitProposals');
      return { value: current, proposals: propose(current), ready: true };
    },
    async pick(index) {
      calls.push(`pick:${index}`);
    },
  };
  return { driver, calls };
}

const entry = (netflixId, title, profileId = 'A', status = 'pending') => ({
  netflixId,
  title,
  profileId,
  profileName: 'Alice',
  ratedAt: NOW,
  source: 'capture',
  status,
});

test('runPreparation : proposition unique, saisie puis clic sur l index 0', async () => {
  const { driver, calls } = makeDriver({ propose: (t) => (t === ALFA ? [ALFA] : []) });
  const { results } = await runPreparation([entry('1', ALFA)], [], driver);
  assert.deepEqual(calls, ['clear', `type:${ALFA}`, 'waitProposals', 'pick:0']);
  assert.deepEqual(results, [{ netflixId: '1', title: ALFA, outcome: 'prepared' }]);
});

test('runPreparation : titre déjà présent (casse différente) donne already, sans saisie', async () => {
  const { driver, calls } = makeDriver({ propose: () => [ALFA] });
  const { results } = await runPreparation([entry('1', ALFA)], [{ title: ALFA.toUpperCase() }], driver);
  assert.deepEqual(calls, []);
  assert.deepEqual(results, [{ netflixId: '1', title: ALFA, outcome: 'already' }]);
});

test('runPreparation : déjà présent par netflixId identique, même si le titre diffère', async () => {
  const { driver, calls } = makeDriver({ propose: () => [ALFA] });
  const { results } = await runPreparation([entry('1', ALFA)], [{ title: BRAVO, netflixId: '1' }], driver);
  assert.deepEqual(calls, []);
  assert.equal(results[0].outcome, 'already');
});

test('runPreparation : titre déjà restreint sous un autre netflixId donne already (rapprochement par titre)', async () => {
  const { driver, calls } = makeDriver({
    propose: (t) => (t === ALFA ? [{ title: ALFA, netflixId: '1' }] : []),
  });
  const { results } = await runPreparation([entry('1', ALFA)], [{ title: ALFA, netflixId: '2' }], driver);
  assert.deepEqual(calls, []);
  assert.equal(results[0].outcome, 'already');
});

test('runPreparation : existant sans netflixId, titre identique normalisé donne already', async () => {
  const { driver, calls } = makeDriver({ propose: () => [ALFA] });
  const { results } = await runPreparation([entry('1', ALFA)], [{ title: '  titre   alfa ' }], driver);
  assert.deepEqual(calls, []);
  assert.equal(results[0].outcome, 'already');
});

test('runPreparation : un titre restreint absent est ignoré', async () => {
  const { driver } = makeDriver({ propose: () => [ALFA] });
  const { results } = await runPreparation([entry('1', ALFA)], [{ title: undefined }, { title: null }, { title: ALFA.toUpperCase() }], driver);
  assert.equal(results[0].outcome, 'already');
});

test('runPreparation : liste non vidée après clear (propositions périmées) donne stale, sans clic', async () => {
  const { driver, calls } = makeDriver({ propose: () => [BRAVO], clearResult: false });
  const { results } = await runPreparation([entry('1', ALFA)], [], driver);
  assert.ok(!calls.some((c) => c.startsWith('pick:')));
  assert.equal(results[0].outcome, 'stale');
});

test('runPreparation : deux propositions identiques donnent ambiguous, sans clic', async () => {
  const { driver, calls } = makeDriver({ propose: () => [ALFA, ALFA.toUpperCase()] });
  const { results } = await runPreparation([entry('1', ALFA)], [], driver);
  assert.ok(!calls.some((c) => c.startsWith('pick:')));
  assert.equal(results[0].outcome, 'ambiguous');
});

test('runPreparation : erreur technique du pilote donne error (jamais not_found), la boucle continue', async () => {
  const { driver, calls } = makeDriver({
    propose: (t) => (t === BRAVO ? [BRAVO] : []),
    failType: [ALFA],
  });
  const { results } = await runPreparation([entry('1', ALFA), entry('2', BRAVO)], [], driver);
  assert.deepEqual(results, [
    { netflixId: '1', title: ALFA, outcome: 'error' },
    { netflixId: '2', title: BRAVO, outcome: 'prepared' },
  ]);
  assert.ok(calls.includes('pick:0'));
});

test('runPreparation : valeur du champ différente de la requête (résultat périmé) donne stale, sans clic', async () => {
  // Champ resté sur le titre précédent : les propositions lues correspondent à ALFA, pas à BRAVO.
  const calls = [];
  const driver = {
    async clear() {},
    async type(title) { calls.push(`type:${title}`); },
    async waitProposals() {
      return { value: ALFA, proposals: [ALFA, BRAVO], ready: true };
    },
    async pick(index) { calls.push(`pick:${index}`); },
  };
  const { results } = await runPreparation([entry('2', BRAVO)], [], driver);
  assert.deepEqual(results, [{ netflixId: '2', title: BRAVO, outcome: 'stale' }]);
  assert.deepEqual(calls, [`type:${BRAVO}`]);
});

test('runPreparation : proposition lue avec un champ périmé ignorée, même si elle égale le titre courant', async () => {
  // Le champ affiche encore ALFA alors que BRAVO est demandé : la proposition est ignorée, aucun clic.
  const driver = {
    async clear() {},
    async type() {},
    async waitProposals() {
      return { value: ALFA, proposals: [{ title: BRAVO, netflixId: '7' }], ready: true };
    },
    async pick() { throw new Error('clic interdit'); },
  };
  const { results } = await runPreparation([entry('7', BRAVO)], [], driver);
  assert.equal(results[0].outcome, 'stale');
});

test('runPreparation : waitProposals vide sur le titre 1, not_found sans clic, titre 2 traité', async () => {
  const { driver, calls } = makeDriver({ propose: (t) => (t === BRAVO ? [BRAVO] : []) });
  const { results } = await runPreparation([entry('1', ALFA), entry('2', BRAVO)], [], driver);
  assert.deepEqual(results.map((r) => r.outcome), ['not_found', 'prepared']);
  assert.deepEqual(calls.filter((c) => c.startsWith('pick:')), ['pick:0']);
  assert.deepEqual(calls.slice(-4), ['clear', `type:${BRAVO}`, 'waitProposals', 'pick:0']);
});

test('runPreparation : propositions {title, netflixId} : le netflixId identique prime sur les homonymes', async () => {
  const { driver, calls } = makeDriver({
    propose: (t) => (t === ALFA ? [{ title: ALFA, netflixId: '900001' }, { title: ALFA, netflixId: '99' }] : []),
  });
  const { results } = await runPreparation([entry('99', ALFA)], [], driver);
  assert.deepEqual(calls.filter((c) => c.startsWith('pick:')), ['pick:1']);
  assert.deepEqual(results, [{ netflixId: '99', title: ALFA, outcome: 'prepared' }]);
});

test('runPreparation : propositions {title, netflixId} sans netflixId identique, repli sur le titre', async () => {
  const { driver } = makeDriver({
    propose: (t) => (t === ALFA ? [{ title: ALFA, netflixId: '900001' }] : []),
  });
  const { results } = await runPreparation([entry('1', ALFA)], [], driver);
  assert.equal(results[0].outcome, 'prepared');
});

test('runPreparation : propositions {title, netflixId} sans netflixId identique et titres identiques, ambiguous', async () => {
  const { driver, calls } = makeDriver({
    propose: () => [{ title: ALFA, netflixId: '900001' }, { title: ALFA, netflixId: '99' }],
  });
  const { results } = await runPreparation([entry('3', ALFA)], [], driver);
  assert.ok(!calls.some((c) => c.startsWith('pick:')));
  assert.equal(results[0].outcome, 'ambiguous');
});

test('runPreparation : erreur fatale relancée, les titres suivants ne sont pas traités', async () => {
  const calls = [];
  const driver = {
    async clear() {
      calls.push('clear');
      throw Object.assign(new Error('champ de recherche introuvable'), { fatal: true });
    },
    async type() {},
    async waitProposals() {
      return [];
    },
    async pick() {},
  };
  await assert.rejects(runPreparation([entry('1', ALFA), entry('2', BRAVO)], [], driver), {
    message: 'champ de recherche introuvable',
    fatal: true,
  });
  assert.deepEqual(calls, ['clear']);
});

test('runPreparation : titre non textuel traité en error, la boucle continue', async () => {
  const { driver } = makeDriver({ propose: (t) => (t === BRAVO ? [BRAVO] : []) });
  const bad = { netflixId: '1', title: undefined, profileId: 'A', profileName: 'Alice', status: 'pending' };
  const { results } = await runPreparation([bad, entry('2', BRAVO)], [], driver);
  assert.deepEqual(results.map((r) => r.outcome), ['error', 'prepared']);
});

test('runPreparation : titres traités dans l ordre, un clear avant chaque saisie', async () => {
  const { driver, calls } = makeDriver({ propose: (t) => [t] });
  await runPreparation([entry('1', ALFA), entry('2', BRAVO)], [], driver);
  assert.deepEqual(calls, [
    'clear', `type:${ALFA}`, 'waitProposals', 'pick:0',
    'clear', `type:${BRAVO}`, 'waitProposals', 'pick:0',
  ]);
});

test('runPreparation : entrées non mutées', async () => {
  const entries = [entry('1', ALFA)];
  const snapshot = structuredClone(entries);
  const { driver } = makeDriver({ propose: () => [ALFA] });
  await runPreparation(entries, [], driver);
  assert.deepEqual(entries, snapshot);
});

test('buildReport : répartit les résultats par issue', () => {
  const results = [
    { netflixId: '1', title: 'A', outcome: 'prepared' },
    { netflixId: '2', title: 'B', outcome: 'already' },
    { netflixId: '3', title: 'C', outcome: 'not_found' },
    { netflixId: '4', title: 'D', outcome: 'ambiguous' },
  ];
  const report = buildReport(results);
  assert.deepEqual(report.prepared.map((r) => r.netflixId), ['1']);
  assert.deepEqual(report.already.map((r) => r.netflixId), ['2']);
  assert.deepEqual(report.notFound.map((r) => r.netflixId), ['3']);
  assert.deepEqual(report.ambiguous.map((r) => r.netflixId), ['4']);
});

test('applyOutcomes : already reste pending, ambiguous devient ambiguous, jamais applied', () => {
  const queue = {
    version: 1,
    entries: [entry('1', 'A'), entry('2', 'B'), entry('3', 'C', 'A', 'not_found')],
  };
  const next = applyOutcomes(queue, 'A', [
    { netflixId: '1', title: 'A', outcome: 'already' },
    { netflixId: '2', title: 'B', outcome: 'ambiguous' },
    { netflixId: '3', title: 'C', outcome: 'prepared' },
  ]);
  assert.deepEqual(next.entries.map((e) => e.status), ['pending', 'ambiguous', 'pending']);
});

test('applyOutcomes : not_found et entrée applied non rétrogradée', () => {
  const queue = {
    version: 1,
    entries: [entry('1', 'A', 'A', 'applied'), entry('2', 'B')],
  };
  const next = applyOutcomes(queue, 'A', [
    { netflixId: '1', title: 'A', outcome: 'not_found' },
    { netflixId: '2', title: 'B', outcome: 'not_found' },
  ]);
  assert.deepEqual(next.entries.map((e) => e.status), ['applied', 'not_found']);
});

test('applyOutcomes : entrée non mutée', () => {
  const queue = { version: 1, entries: [entry('1', 'A')] };
  const snapshot = structuredClone(queue);
  applyOutcomes(queue, 'A', [{ netflixId: '1', title: 'A', outcome: 'ambiguous' }]);
  assert.deepEqual(queue, snapshot);
});

test('reconcileApplied : passe à applied par titre normalisé, seulement pour le profil visé', () => {
  const queue = {
    version: 1,
    entries: [entry('1', ALFA, 'A'), entry('1', ALFA, 'B')],
  };
  const r = reconcileApplied(queue, 'A', [{ title: ALFA.toUpperCase() }], NOW, { complete: true });
  assert.equal(r.applied, 1);
  assert.deepEqual(r.queue.entries[0], { ...queue.entries[0], status: 'applied', appliedAt: NOW });
  assert.equal(r.queue.entries[1].status, 'pending');
});

test('reconcileApplied : par netflixId quand les deux côtés l ont', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A')] };
  const miss = reconcileApplied(queue, 'A', [{ title: 'Autre', netflixId: '2' }], NOW, { complete: true });
  assert.equal(miss.applied, 0);
  const hit = reconcileApplied(queue, 'A', [{ title: 'Autre', netflixId: '1' }], NOW, { complete: true });
  assert.equal(hit.applied, 1);
});

test('reconcileApplied : netflixId différent mais titre normalisé identique, rapprochement par titre', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A', 'not_found')] };
  const r = reconcileApplied(queue, 'A', [{ title: ALFA.toUpperCase(), netflixId: '2' }], NOW, { complete: true });
  assert.equal(r.applied, 1);
  assert.equal(r.queue.entries[0].status, 'applied');
});

test('adoptRestricted : titre déjà en file sous un autre netflixId, pas d’adoption', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A')] };
  const r = adoptRestricted(queue, PROFILE_A, [{ title: ALFA.toUpperCase(), netflixId: '2' }], NOW, { complete: true });
  assert.equal(r.adopted, 0);
  assert.deepEqual(r.queue.entries, queue.entries);
});

test('reconcileApplied : entrée not_found présente dans restricted passe à applied', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A', 'not_found')] };
  const r = reconcileApplied(queue, 'A', [{ title: ALFA }], NOW, { complete: true });
  assert.equal(r.applied, 1);
  assert.equal(r.queue.entries[0].status, 'applied');
});

test('reconcileApplied : titre absent côté restricted, rapprochement par netflixId seul', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A')] };
  const r = reconcileApplied(queue, 'A', [{ netflixId: '1' }], NOW, { complete: true });
  assert.equal(r.applied, 1);
});

test('reconcileApplied : sans titre ni netflixId exploitable, aucune exception ni rapprochement', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A')] };
  const r = reconcileApplied(queue, 'A', [{}, { netflixId: '   ' }], NOW, { complete: true });
  assert.equal(r.applied, 0);
  assert.equal(r.queue.entries[0].status, 'pending');
});

test('reconcileApplied : netflixId blanc ignoré, rapprochement par titre', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A')] };
  const r = reconcileApplied(queue, 'A', [{ netflixId: '  ', title: ALFA.toUpperCase() }], NOW, { complete: true });
  assert.equal(r.applied, 1);
});

test('reconcileApplied : entrée non mutée', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A')] };
  const snapshot = structuredClone(queue);
  reconcileApplied(queue, 'A', [{ title: ALFA }], NOW, { complete: true });
  assert.deepEqual(queue, snapshot);
});

test('reconcileApplied : avec ou sans complete, réconcilie si titre présent', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A')] };
  for (const options of [{ complete: false }, { complete: true }, {}, undefined]) {
    const r = reconcileApplied(queue, 'A', [{ title: ALFA, netflixId: '1' }], NOW, options);
    assert.equal(r.applied, 1, `options: ${JSON.stringify(options)}`);
    assert.equal(r.queue.entries[0].status, 'applied', `options: ${JSON.stringify(options)}`);
  }
});

const PROFILE_A = { id: 'A', name: 'Alice' };

test('adoptRestricted : titre restreint absent de la file, complete true : ajouté en applied', () => {
  const queue = { version: 1, entries: [] };
  const r = adoptRestricted(queue, PROFILE_A, [{ title: ALFA, netflixId: '1' }], NOW, { complete: true });
  assert.equal(r.adopted, 1);
  assert.deepEqual(r.queue.entries, [
    { netflixId: '1', title: ALFA, profileId: 'A', profileName: 'Alice', ratedAt: NOW, source: 'restrictions', status: 'applied', appliedAt: NOW },
  ]);
});

test('adoptRestricted : complete false ou absent, titre présent adopté quand même (aucune absence conclue)', () => {
  const queue = { version: 1, entries: [] };
  for (const options of [{ complete: false }, {}, undefined]) {
    const r = adoptRestricted(queue, PROFILE_A, [{ title: ALFA, netflixId: '1' }], NOW, options);
    assert.equal(r.adopted, 1, `options: ${JSON.stringify(options)}`);
    assert.equal(r.queue.entries[0].status, 'applied', `options: ${JSON.stringify(options)}`);
  }
});

test('adoptRestricted : pas de doublon, quel que soit le statut déjà en file', () => {
  for (const status of ['pending', 'not_found', 'ambiguous', 'applied']) {
    const queue = { version: 1, entries: [entry('1', ALFA, 'A', status)] };
    const r = adoptRestricted(queue, PROFILE_A, [{ title: ALFA, netflixId: '1' }], NOW, { complete: true });
    assert.equal(r.adopted, 0);
    assert.deepEqual(r.queue.entries, queue.entries);
  }
});

test('adoptRestricted : même netflixId deux fois dans la liste, une seule entrée', () => {
  const queue = { version: 1, entries: [] };
  const r = adoptRestricted(queue, PROFILE_A, [{ title: ALFA, netflixId: '1' }, { title: ALFA, netflixId: '1' }], NOW, { complete: true });
  assert.equal(r.adopted, 1);
  assert.equal(r.queue.entries.length, 1);
});

test('adoptRestricted : sans netflixId exploitable, ignoré', () => {
  const queue = { version: 1, entries: [] };
  const r = adoptRestricted(queue, PROFILE_A, [{ title: ALFA }, { title: BRAVO, netflixId: '  ' }], NOW, { complete: true });
  assert.equal(r.adopted, 0);
  assert.deepEqual(r.queue.entries, []);
});

test('adoptRestricted : autre profil non concerné, même netflixId ne bloque pas', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'B')] };
  const r = adoptRestricted(queue, PROFILE_A, [{ title: ALFA, netflixId: '1' }], NOW, { complete: true });
  assert.equal(r.adopted, 1);
  assert.equal(r.queue.entries.length, 2);
  assert.equal(r.queue.entries[0].profileId, 'B');
  assert.equal(r.queue.entries[0].status, 'pending');
  assert.equal(r.queue.entries[1].profileId, 'A');
});

test('adoptRestricted : titre tronqué à 300 caractères, entrée non mutée', () => {
  const queue = { version: 1, entries: [] };
  const snapshot = structuredClone(queue);
  const r = adoptRestricted(queue, PROFILE_A, [{ title: 'x'.repeat(400), netflixId: '1' }], NOW, { complete: true });
  assert.equal(r.queue.entries[0].title.length, 300);
  assert.deepEqual(queue, snapshot);
});

test('adoptRestricted : nom du profil repris d’une entrée existante du même profil', () => {
  const queue = { version: 1, entries: [entry('1', ALFA, 'A'), entry('2', BRAVO, 'B')] };
  const r = adoptRestricted(queue, { id: 'A', name: 'Nouveau nom' }, [{ title: 'Titre Charlie', netflixId: '3' }], NOW, { complete: true });
  assert.equal(r.queue.entries[2].profileName, 'Alice');
});

test('adoptRestricted : sans entrée existante exploitable, nom du profil courant', () => {
  const queue = { version: 1, entries: [{ ...entry('1', ALFA, 'A'), profileName: '' }] };
  const r = adoptRestricted(queue, PROFILE_A, [{ title: BRAVO, netflixId: '2' }], NOW, { complete: true });
  assert.equal(r.queue.entries[1].profileName, 'Alice');
});

test('adoptRestricted : titre vide après trim ignoré', () => {
  const queue = { version: 1, entries: [] };
  const r = adoptRestricted(queue, PROFILE_A, [{ title: '   ', netflixId: '1' }, { netflixId: '2' }], NOW, { complete: true });
  assert.equal(r.adopted, 0);
  assert.deepEqual(r.queue.entries, []);
});

test('adoptRestricted : profileName tronqué à 300 caractères', () => {
  const queue = { version: 1, entries: [] };
  const r = adoptRestricted(queue, { id: 'A', name: 'n'.repeat(400) }, [{ title: ALFA, netflixId: '1' }], NOW, { complete: true });
  assert.equal(r.queue.entries[0].profileName.length, 300);
});

// Ancien stock : entrées importées (source 'import'), seules concernées par la règle des cinq réponses vides.
const old = (netflixId, title, profileId = 'A') => ({ ...entry(netflixId, title, profileId), source: 'import' });
// Fabrique de pilote : chaque titre donne une réponse vide confirmée (aucune proposition, champ cohérent).
const emptyDriver = () => makeDriver({ propose: () => [] }).driver;

test('runPreparation : cinq réponses vides confirmées consécutives de l ancien stock arrêtent la boucle', async () => {
  const titles = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const entries = titles.map((t, i) => old(String(i + 1), t));
  const { driver, calls } = makeDriver({ propose: () => [] });
  const { results } = await runPreparation(entries, [], driver);
  assert.deepEqual(results.map((r) => r.outcome), ['not_found', 'not_found', 'not_found', 'not_found', 'not_found']);
  assert.equal(results.length, 5);
  assert.ok(!calls.includes('type:T6'));
});

test('runPreparation : pilote sans ready explicite donne error, jamais not_found, sans pause', async () => {
  // Pilote qui ne renvoie pas ready : la fiabilité du champ n'est pas prouvée, donc aucune absence conclue.
  const entries = [1, 2, 3, 4, 5, 6].map((n) => old(String(n), `U${n}`));
  const driver = {
    async clear() {},
    async type() {},
    async waitProposals() {
      return { value: 'U1', proposals: [] };
    },
    async pick() {},
  };
  const { results, stopped } = await runPreparation(entries, [], driver);
  assert.deepEqual(results.map((r) => r.outcome), ['error', 'error', 'error', 'error', 'error', 'error']);
  assert.equal(stopped, false);
});

test('runPreparation : quatre vides, une stale, une vide : aucune pause (la stale rompt la série)', async () => {
  // Pilote dont la valeur lue diffère pour le titre S : résultat périmé, rien n'est cliqué.
  let current = null;
  const driver = {
    async clear() {},
    async type(title) { current = title; },
    async waitProposals() {
      return { value: current === 'S' ? 'autre' : current, proposals: [], ready: true };
    },
    async pick() { throw new Error('clic interdit'); },
  };
  const entries = ['E1', 'E2', 'E3', 'E4', 'S', 'E5'].map((n, i) => old(String(i + 1), n));
  const { results, stopped } = await runPreparation(entries, [], driver);
  assert.deepEqual(results.map((r) => r.outcome), ['not_found', 'not_found', 'not_found', 'not_found', 'stale', 'not_found']);
  assert.equal(stopped, false);
});

test('applyOutcomes : stale ne change aucun statut', () => {
  const queue = { version: 1, entries: [entry('1', 'A'), entry('2', 'B', 'A', 'not_found')] };
  const next = applyOutcomes(queue, 'A', [
    { netflixId: '1', title: 'A', outcome: 'stale' },
    { netflixId: '2', title: 'B', outcome: 'stale' },
  ]);
  assert.deepEqual(next.entries.map((e) => e.status), ['pending', 'not_found']);
});

test('runPreparation : une proposition, une erreur ou une réponse non vide remet le compteur à zéro', async () => {
  // 4 vides, 1 erreur, 4 vides, 1 réponse non vide (ALFA absent) : aucune série de 5, les 10 titres sont traités.
  const names = ['E1', 'E2', 'E3', 'E4', 'ERR', 'E5', 'E6', 'E7', 'E8', 'NV'];
  const entries = names.map((n, i) => old(String(i + 1), n));
  const { driver } = makeDriver({
    propose: (t) => (t === 'NV' ? ['Autre'] : []),
    failType: ['ERR'],
  });
  const { results } = await runPreparation(entries, [], driver);
  assert.equal(results.length, 10);
  assert.equal(results[4].outcome, 'error');
  assert.equal(results[9].outcome, 'not_found');
});

test('runPreparation : les réponses vides des nouvelles captures ne comptent pas et ne stoppent pas', async () => {
  const entries = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'].map((t, i) => entry(String(i + 1), t));
  const { driver } = makeDriver({ propose: () => [] });
  const { results } = await runPreparation(entries, [], driver);
  assert.equal(results.length, 6);
});

test('runPreparation : titre déjà présent (already) ne compte pas comme réponse vide', async () => {
  const entries = [old('1', 'T1'), old('2', 'T2'), old('3', 'T3'), old('4', 'T4'), old('5', 'T5'), old('6', 'T6')];
  const existing = [{ title: 'T1' }, { title: 'T2' }];
  const { results } = await runPreparation(entries, existing, emptyDriver());
  // 2 already neutres + 4 vides : pas de série de 5, les 6 titres sont traités.
  assert.equal(results.length, 6);
  assert.deepEqual(results.slice(0, 2).map((r) => r.outcome), ['already', 'already']);
});

test('applyOutcomes : error laisse le statut inchangé (aucun not_found)', () => {
  const queue = { version: 1, entries: [entry('1', 'A'), entry('2', 'B', 'A', 'ambiguous')] };
  const next = applyOutcomes(queue, 'A', [
    { netflixId: '1', title: 'A', outcome: 'error' },
    { netflixId: '2', title: 'B', outcome: 'error' },
  ]);
  assert.deepEqual(next.entries.map((e) => e.status), ['pending', 'ambiguous']);
});

test('buildReport : erreurs techniques comptées à part', () => {
  const report = buildReport([{ netflixId: '1', title: 'A', outcome: 'error' }]);
  assert.deepEqual(report.error.map((r) => r.netflixId), ['1']);
  assert.deepEqual(report.notFound, []);
});

test('createSingleFlight : deux demandes simultanées pour un même profil ne lancent qu une boucle', async () => {
  const flight = createSingleFlight();
  let runs = 0;
  const task = async () => {
    runs += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return 'fait';
  };
  const [first, second] = await Promise.all([flight.run('A', task), flight.run('A', task)]);
  assert.equal(runs, 1);
  assert.equal(first, 'fait');
  assert.equal(second, 'fait');
});

test('createSingleFlight : profils différents et demande suivante après fin lancent chacun leur boucle', async () => {
  const flight = createSingleFlight();
  let runs = 0;
  const task = async () => { runs += 1; };
  await Promise.all([flight.run('A', task), flight.run('B', task)]);
  await flight.run('A', task);
  assert.equal(runs, 3);
});

test('runPreparation : champ resté sur le titre précédent (péremption) donne stale, puis le titre suivant est traité', async () => {
  // Premier titre : le champ affiche encore AVANT, donc les propositions lues sont périmées. Aucun clic.
  const calls = [];
  let typed = null;
  let reads = 0;
  const driver = {
    async clear() {},
    async type(title) { typed = title; },
    async waitProposals() {
      reads += 1;
      return reads === 1 ? { value: 'AVANT', proposals: [ALFA], ready: true } : { value: typed, proposals: [BRAVO], ready: true };
    },
    async pick(index) { calls.push(`pick:${index}`); },
  };
  const { results } = await runPreparation([entry('1', ALFA), entry('2', BRAVO)], [], driver);
  assert.deepEqual(results.map((r) => r.outcome), ['stale', 'prepared']);
  assert.deepEqual(calls, ['pick:0']);
});

// Pilote au champ remplacé ou à liste absente : signal non fiable (ready faux), jamais une absence.
const notReadyDriver = () => ({
  async clear() {},
  async type() {},
  async waitProposals() {
    return { value: '', proposals: [], ready: false };
  },
  async pick() {
    throw new Error('clic interdit');
  },
});

test('runPreparation : champ remplacé ou liste absente (ready faux) donne error, jamais de pause', async () => {
  const entries = ['T1', 'T2', 'T3', 'T4', 'T5'].map((t, i) => old(String(i + 1), t));
  const { results, stopped } = await runPreparation(entries, [], notReadyDriver());
  assert.deepEqual(results.map((r) => r.outcome), ['error', 'error', 'error', 'error', 'error']);
  assert.equal(stopped, false);
});

test('runPreparation : exactement cinq titres vides de l ancien stock, la pause vaut même sur la dernière entrée', async () => {
  const entries = ['T1', 'T2', 'T3', 'T4', 'T5'].map((t, i) => old(String(i + 1), t));
  const { results, stopped } = await runPreparation(entries, [], emptyDriver());
  assert.equal(results.length, 5);
  assert.equal(stopped, true);
});

test('runPreparation : erreur fatale en cours de boucle, issues déjà obtenues portées par l erreur', async () => {
  let current = null;
  let clears = 0;
  const driver = {
    async clear() {
      clears += 1;
      if (clears === 2) throw Object.assign(new Error('champ de recherche introuvable'), { fatal: true });
    },
    async type(title) { current = title; },
    async waitProposals() { return { value: current, proposals: [current], ready: true }; },
    async pick() {},
  };
  await assert.rejects(runPreparation([entry('1', ALFA), entry('2', BRAVO)], [], driver), (err) => {
    assert.equal(err.fatal, true);
    assert.deepEqual(err.results, [{ netflixId: '1', title: ALFA, outcome: 'prepared' }]);
    return true;
  });
});

test('buildReport : résultats périmés (stale) comptés à part', () => {
  const report = buildReport([{ netflixId: '1', title: 'A', outcome: 'stale' }]);
  assert.deepEqual(report.stale.map((r) => r.netflixId), ['1']);
  assert.deepEqual(report.notFound, []);
});
