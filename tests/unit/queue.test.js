// Tests de la file d'attente pure (tâche 3).
const test = require('node:test');
const assert = require('node:assert');
const { emptyQueue, addEntry, removeEntry, importDownRatings, entriesToApply, summarize } = require('../../src/lib/queue.js');

const NOW = '2026-11-28T10:00:00.000Z';
const item = (netflixId, profileId = 'A', profileName = 'Alice') => ({
  netflixId,
  title: `Titre ${netflixId}`,
  profileId,
  profileName,
});

test('addEntry : doublon sur (profileId, netflixId) refusé, autre profil accepté', () => {
  let q = emptyQueue();
  let r = addEntry(q, item('1'), 'capture', NOW);
  assert.equal(r.added, true);
  q = r.queue;
  r = addEntry(q, item('1'), 'capture', NOW);
  assert.equal(r.added, false);
  assert.equal(r.queue.entries.length, 1);
  r = addEntry(r.queue, item('1', 'B', 'Bob'), 'capture', NOW);
  assert.equal(r.added, true);
  assert.equal(r.queue.entries.length, 2);
});

test('addEntry : profileId ou netflixId vide, ou profil illisible (null), refusés sans changement', () => {
  const q = emptyQueue();
  for (const bad of [item('1', ''), item(''), item('1', null)]) {
    const r = addEntry(q, bad, 'capture', NOW);
    assert.equal(r.added, false);
    assert.deepEqual(r.queue, q);
  }
});

test('addEntry : nouvelle entrée en pending avec ratedAt = nowIso', () => {
  const r = addEntry(emptyQueue(), item('1'), 'import', NOW);
  assert.deepEqual(r.queue.entries, [
    { netflixId: '1', title: 'Titre 1', profileId: 'A', profileName: 'Alice', ratedAt: NOW, source: 'import', status: 'pending' },
  ]);
});

test('removeEntry : supprime une entrée pending, refuse une entrée applied', () => {
  const q = addEntry(emptyQueue(), item('1'), 'capture', NOW).queue;
  const r = removeEntry(q, 'A', '1');
  assert.equal(r.removed, true);
  assert.equal(r.queue.entries.length, 0);

  const applied = { version: 1, entries: [{ ...q.entries[0], status: 'applied', appliedAt: NOW }] };
  const r2 = removeEntry(applied, 'A', '1');
  assert.equal(r2.removed, false);
  assert.equal(r2.queue.entries.length, 1);
});

test('importDownRatings : seules les nouvelles notes « down » sont ajoutées', () => {
  const q = addEntry(emptyQueue(), item('3'), 'capture', NOW).queue;
  const ratings = [
    { netflixId: '1', title: 'Titre 1', rating: 'down' },
    { netflixId: '2', title: 'Titre 2', rating: 'up' },
    { netflixId: '3', title: 'Titre 3', rating: 'down' },
  ];
  const r = importDownRatings(q, ratings, { id: 'A', name: 'Alice' }, NOW);
  assert.equal(r.added, 1);
  assert.equal(r.skipped, 2);
  assert.equal(r.queue.entries.length, 2);
});

test('importDownRatings : une note sans netflixId compte dans skipped', () => {
  const r = importDownRatings(emptyQueue(), [{ title: 'Sans id', rating: 'down' }], { id: 'A', name: 'Alice' }, NOW);
  assert.equal(r.added, 0);
  assert.equal(r.skipped, 1);
  assert.equal(r.queue.entries.length, 0);
});

test('addEntry : titre vide ou non textuel refusé sans changement', () => {
  const q = emptyQueue();
  for (const badTitle of ['', '   ', undefined, 42]) {
    const r = addEntry(q, { ...item('1'), title: badTitle }, 'capture', NOW);
    assert.equal(r.added, false);
    assert.deepEqual(r.queue, q);
  }
});

test('importDownRatings : profil null compte les notes en skipped sans lever d exception', () => {
  const ratings = [
    { netflixId: '1', title: 'T1', rating: 'down' },
    { netflixId: '2', title: 'T2', rating: 'down' },
  ];
  const q = emptyQueue();
  const r = importDownRatings(q, ratings, null, NOW);
  assert.equal(r.added, 0);
  assert.equal(r.skipped, 2);
  assert.deepEqual(r.queue, q);
});

test('entriesToApply : exclut applied et les autres profils', () => {
  let q = addEntry(emptyQueue(), item('1'), 'capture', NOW).queue;
  q = addEntry(q, item('2'), 'capture', NOW).queue;
  q = addEntry(q, item('3', 'B', 'Bob'), 'capture', NOW).queue;
  q.entries[1] = { ...q.entries[1], status: 'applied', appliedAt: NOW };
  const list = entriesToApply(q, 'A');
  assert.deepEqual(list.map((e) => e.netflixId), ['1']);
});

test('summarize : compte par statut et par profil', () => {
  let q = addEntry(emptyQueue(), item('1'), 'capture', NOW).queue;
  q = addEntry(q, item('2'), 'capture', NOW).queue;
  q = addEntry(q, item('3'), 'capture', NOW).queue;
  q = addEntry(q, item('4', 'B', 'Bob'), 'capture', NOW).queue;
  q.entries[0] = { ...q.entries[0], status: 'not_found' };
  q.entries[1] = { ...q.entries[1], status: 'applied', appliedAt: NOW };
  q.entries[3] = { ...q.entries[3], status: 'ambiguous' };
  assert.deepEqual(summarize(q), [
    { profileId: 'A', profileName: 'Alice', pending: 1, notFound: 1, ambiguous: 0, applied: 1 },
    { profileId: 'B', profileName: 'Bob', pending: 0, notFound: 0, ambiguous: 1, applied: 0 },
  ]);
});

test('fonctions pures : l entrée n est jamais mutée', () => {
  let q = addEntry(emptyQueue(), item('1'), 'capture', NOW).queue;
  const snapshot = structuredClone(q);
  addEntry(q, item('2'), 'capture', NOW);
  removeEntry(q, 'A', '1');
  importDownRatings(q, [{ netflixId: '5', title: 'T5', rating: 'down' }], { id: 'A', name: 'Alice' }, NOW);
  assert.deepEqual(q, snapshot);
});

test('addEntry : titre tronqué à 300 caractères', () => {
  const r = addEntry(emptyQueue(), { ...item('1'), title: 'x'.repeat(400) }, 'capture', NOW);
  assert.equal(r.queue.entries[0].title.length, 300);
});

test('importDownRatings : titre tronqué à 300 caractères', () => {
  const ratings = [{ netflixId: '1', title: 'y'.repeat(400), rating: 'down' }];
  const r = importDownRatings(emptyQueue(), ratings, { id: 'A', name: 'Alice' }, NOW);
  assert.equal(r.queue.entries[0].title.length, 300);
});

test('addEntry : nom de profil tronqué à 300 caractères', () => {
  const r = addEntry(emptyQueue(), { ...item('1'), profileName: 'z'.repeat(400) }, 'capture', NOW);
  assert.equal(r.queue.entries[0].profileName.length, 300);
});

test('importDownRatings : avec ratedAt, ajout du plus récent au plus ancien', () => {
  const ratings = [
    { netflixId: '1', title: 'Titre 1', rating: 'down', ratedAt: '2026-11-01T00:00:00.000Z' },
    { netflixId: '2', title: 'Titre 2', rating: 'down', ratedAt: '2026-11-20T00:00:00.000Z' },
    { netflixId: '3', title: 'Titre 3', rating: 'down', ratedAt: '2026-11-10T00:00:00.000Z' },
  ];
  const r = importDownRatings(emptyQueue(), ratings, { id: 'A', name: 'Alice' }, NOW);
  assert.deepEqual(r.queue.entries.map((e) => e.netflixId), ['2', '3', '1']);
});

test('importDownRatings : sans ratedAt, ordre fourni conservé (ordre DOM)', () => {
  const ratings = [
    { netflixId: '3', title: 'Titre 3', rating: 'down' },
    { netflixId: '1', title: 'Titre 1', rating: 'down' },
    { netflixId: '2', title: 'Titre 2', rating: 'down' },
  ];
  const r = importDownRatings(emptyQueue(), ratings, { id: 'A', name: 'Alice' }, NOW);
  assert.deepEqual(r.queue.entries.map((e) => e.netflixId), ['3', '1', '2']);
});

test('importDownRatings : une date invalide sur une note, ordre fourni conservé', () => {
  const ratings = [
    { netflixId: '1', title: 'Titre 1', rating: 'down', ratedAt: '2026-11-01T00:00:00.000Z' },
    { netflixId: '2', title: 'Titre 2', rating: 'down', ratedAt: 'pas une date' },
    { netflixId: '3', title: 'Titre 3', rating: 'down', ratedAt: '2026-11-20T00:00:00.000Z' },
  ];
  const r = importDownRatings(emptyQueue(), ratings, { id: 'A', name: 'Alice' }, NOW);
  assert.deepEqual(r.queue.entries.map((e) => e.netflixId), ['1', '2', '3']);
});

test('importDownRatings : entrée existante (autre source, applied) jamais remplacée', () => {
  let q = addEntry(emptyQueue(), item('1'), 'capture', NOW).queue;
  q.entries[0] = { ...q.entries[0], status: 'applied', appliedAt: NOW };
  const before = structuredClone(q.entries[0]);
  const r = importDownRatings(q, [{ netflixId: '1', title: 'Titre 1', rating: 'down' }], { id: 'A', name: 'Alice' }, NOW);
  assert.equal(r.added, 0);
  assert.deepEqual(r.queue.entries[0], before);
});

test('import et capture entrelacés : aucune écriture perdue', async () => {
  const { updateQueue } = require('../../src/lib/storage.js');
  let stored = { nbQueue: { version: 1, entries: [] } };
  const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
  const area = {
    get: async () => {
      await pause();
      return structuredClone(stored);
    },
    set: async (obj) => {
      await pause();
      stored = structuredClone(obj);
    },
  };
  const ratings = [
    { netflixId: '1', title: 'Titre 1', rating: 'down' },
    { netflixId: '2', title: 'Titre 2', rating: 'down' },
  ];
  const importing = updateQueue((q) => importDownRatings(q, ratings, { id: 'A', name: 'Alice' }, NOW).queue, area);
  const capturing = updateQueue((q) => addEntry(q, item('9'), 'capture', NOW).queue, area);
  await Promise.all([importing, capturing]);
  assert.deepEqual(stored.nbQueue.entries.map((e) => e.netflixId).sort(), ['1', '2', '9']);
});
