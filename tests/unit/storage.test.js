'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createStorage, loadQueue, updateQueue } = require('../../src/lib/storage');
const queue = require('../../src/lib/queue');

function memoryArea(seed = {}) {
  const data = { ...seed };
  return {
    data,
    async get(key) { return { [key]: data[key] }; },
    async set(values) { Object.assign(data, values); }
  };
}

test('QUEUE_KEY vaut nbQueue', () => {
  assert.equal(require('../../src/lib/storage').QUEUE_KEY, 'nbQueue');
});

test('loadQueue : zone vide renvoie emptyQueue()', async () => {
  assert.deepEqual(await loadQueue(memoryArea()), queue.emptyQueue());
});

test('updateQueue : deux appels concurrents conservent les deux ajouts', async () => {
  const area = memoryArea();
  const add = (id) => updateQueue((current) => queue.addEntry(current, { profileId: 'p', netflixId: id, title: `T${id}` }, 'test', 'now').queue, area);
  await Promise.all([add('1'), add('2')]);
  assert.deepEqual((await loadQueue(area)).entries.map((entry) => entry.netflixId), ['1', '2']);
});

test('updateQueue : schéma inconnu est refusé sans écriture', async () => {
  for (const stored of [{ version: 2, entries: [] }, { version: 1 }]) {
    const area = memoryArea({ nbQueue: stored });
    await assert.rejects(updateQueue((current) => current, area));
    assert.deepEqual(area.data.nbQueue, stored);
  }
});

test('loadQueue sans zone explicite utilise browser.storage.local à l’appel', async () => {
  const area = memoryArea();
  globalThis.browser = { storage: { local: area } };
  try {
    assert.deepEqual(await loadQueue(), queue.emptyQueue());
  } finally {
    delete globalThis.browser;
  }
});

test('loadQueue : valeur null renvoie emptyQueue()', async () => {
  assert.deepEqual(await loadQueue(memoryArea({ nbQueue: null })), queue.emptyQueue());
});

test('updateQueue : retours invalides sont refusés sans écriture', async () => {
  for (const mutator of [() => ({ queue: queue.emptyQueue(), added: true }), () => undefined]) {
    const area = memoryArea();
    await assert.rejects(updateQueue(mutator, area));
    assert.equal(area.data.nbQueue, undefined);
  }
});

test('updateQueue : erreur mutateur ne bloque pas l’appel suivant', async () => {
  const area = memoryArea();
  await assert.rejects(updateQueue(() => { throw new Error('mutation error'); }, area));
  assert.equal(area.data.nbQueue, undefined);
  await updateQueue((current) => queue.addEntry(current, { profileId: 'p', netflixId: '1', title: 'T' }, 'test', 'now').queue, area);
  assert.equal((await loadQueue(area)).entries.length, 1);
});

test('filtrage des entrées invalides avertit sans révéler les données', async () => {
  const area = memoryArea({ nbQueue: { version: 1, entries: [null] } });
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(message);
  try {
    assert.deepEqual((await loadQueue(area)).entries, []);
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /1 entrées invalides écartées/);
  assert.doesNotMatch(warnings[0], /secret|private/);
});

test('filtrage sans entrées invalides ne produit aucun avertissement', async () => {
  const area = memoryArea({ nbQueue: { version: 1, entries: [{ netflixId: 'n', title: 'T', profileId: 'p' }] } });
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (message) => warnings.push(message);
  try {
    await loadQueue(area);
  } finally {
    console.warn = originalWarn;
  }
  assert.deepEqual(warnings, []);
});

test('lecture donne pause désactivée et aucun identifiant examiné par défaut', async () => {
  const area = memoryArea({ nbQueue: { version: 1, items: [{ profileId: 'p', netflixId: '1' }] } });
  const queueSnapshot = structuredClone(area.data.nbQueue);
  const storage = createStorage(area);
  assert.deepEqual(await storage.readProfile('p'), { paused: false, examinedIds: [] });
  assert.deepEqual(area.data.nbQueue, queueSnapshot);
});

test('écriture par profil persiste pause et ensemble stable d’identifiants dans nbBacklog', async () => {
  const area = memoryArea({ nbQueue: { version: 1, entries: ['untouched'] } });
  const before = structuredClone(area.data.nbQueue);
  const storage = createStorage(area);
  await storage.updateProfile('profile-A', { paused: true, examinedIds: ['id-2', 'id-1', 'id-2'] });
  await storage.updateProfile('profile-B', { examinedIds: ['id-x'] });
  assert.deepEqual(await storage.readProfile('profile-A'), { paused: true, examinedIds: ['id-2', 'id-1'] });
  assert.deepEqual(await storage.readProfile('profile-B'), { paused: false, examinedIds: ['id-x'] });
  assert.deepEqual(area.data.nbQueue, before);
});

test('schéma inconnu ou mal formé ne déclenche aucune écriture', async () => {
  for (const stored of [{ version: 99, profiles: {} }, { version: 1, profiles: { p: null } }]) {
    const area = memoryArea({ nbBacklog: stored, nbQueue: { version: 1, items: ['safe'] } });
    const snapshot = structuredClone(area.data);
    const storage = createStorage(area);
    await assert.rejects(storage.readProfile('p'));
    await assert.rejects(storage.updateProfile('p', { paused: true }));
    assert.deepEqual(area.data, snapshot);
  }
});

test('updateProfile rejeté sur profileId ou IDs invalides (promesse, pas exception synchrone)', async () => {
  const area = memoryArea();
  const storage = createStorage(area);
  await assert.rejects(storage.updateProfile('', { paused: true }));
  await assert.rejects(storage.updateProfile('p', { examinedIds: [''] }));
  assert.equal(area.data.nbBacklog, undefined);
});

test('profil hérité du prototype est absent puis stocké indépendamment', async () => {
  const area = memoryArea();
  const storage = createStorage(area);
  for (const profileId of ['toString', 'constructor']) {
    assert.deepEqual(await storage.readProfile(profileId), { paused: false, examinedIds: [] });
    await storage.updateProfile(profileId, { paused: true, examinedIds: [profileId] });
    assert.deepEqual(await storage.readProfile(profileId), { paused: true, examinedIds: [profileId] });
  }
});

test('updateQueue/updateProfile entrelacées sur même area, aucune perte', async () => {
  const area = memoryArea();
  const qAdd = updateQueue((q) => queue.addEntry(q, { profileId: 'p', netflixId: 'n1', title: 'T1' }, 'test', 'now').queue, area);
  const pUpdate = createStorage(area).updateProfile('p', { paused: true });
  await Promise.all([qAdd, pUpdate]);
  const nbQueue = await loadQueue(area);
  const storage = createStorage(area);
  const profile = await storage.readProfile('p');
  assert.equal(nbQueue.entries.length, 1);
  assert.equal(profile.paused, true);
});

test('updateProfile concurrentes sur même profil : examinedIds et pause conservés', async () => {
  const area = memoryArea();
  const storage = createStorage(area);
  await Promise.all([
    storage.updateProfile('p', { examinedIds: ['a'] }),
    storage.updateProfile('p', { paused: true }),
  ]);
  assert.deepEqual(await storage.readProfile('p'), { paused: true, examinedIds: ['a'] });
});

test('area.set rejeté : aucune corruption, appel suivant ok', async () => {
  const area = {
    data: {},
    async get(key) { return { [key]: area.data[key] }; },
    async set(values) { throw new Error('écrit impossible'); }
  };
  const storage = createStorage(area);
  await assert.rejects(storage.updateProfile('p', { paused: true }));
  area.set = async (values) => { Object.assign(area.data, values); };
  await storage.updateProfile('p', { paused: true });
  assert.deepEqual(await storage.readProfile('p'), { paused: true, examinedIds: [] });
});

test('loadQueue sur version inconnue rejette', async () => {
  const area = memoryArea({ nbQueue: { version: 99 } });
  await assert.rejects(loadQueue(area));
  assert.deepEqual(area.data.nbQueue, { version: 99 });
});

test('profileId __proto__ stocké comme clé propre, prototype intact', async () => {
  const area = memoryArea();
  const storage = createStorage(area);
  assert.deepEqual(await storage.readProfile('__proto__'), { paused: false, examinedIds: [] });
  await storage.updateProfile('__proto__', { paused: true });
  assert.deepEqual(await storage.readProfile('__proto__'), { paused: true, examinedIds: [] });
  assert.deepEqual(await storage.readProfile('p'), { paused: false, examinedIds: [] });
  assert.equal(Object.getPrototypeOf(area.data.nbBacklog.profiles), Object.prototype);
});

test('instances createStorage partagent sérialisation sur même area', async () => {
  const area = memoryArea();
  const first = createStorage(area);
  const second = createStorage(area);
  await Promise.all([
    first.updateProfile('first', { examinedIds: ['a'] }),
    second.updateProfile('second', { examinedIds: ['b'] })
  ]);
  assert.deepEqual(await first.readProfile('first'), { paused: false, examinedIds: ['a'] });
  assert.deepEqual(await second.readProfile('second'), { paused: false, examinedIds: ['b'] });
});
