// Routage des scripts de contenu : createRouter avec un faux loc et des espions.
const test = require('node:test');
const assert = require('node:assert');
const { createRouter } = require('../../src/content/main.js');

const RATED = '/settings/rated/PROFILA0000000000000000000';
const RESTRICTIONS = '/settings/restrictions/PROFILA0000000000000000000';

// Espion : compte les appels et renvoie la valeur donnée.
const spy = (impl = () => {}) => {
  const fn = (...args) => {
    fn.calls += 1;
    fn.args = args;
    return impl(...args);
  };
  fn.calls = 0;
  return fn;
};

// Remplace console.warn le temps de fn, et renvoie les messages reçus.
async function captureWarnings(fn) {
  const original = console.warn;
  const messages = [];
  console.warn = (msg) => messages.push(msg);
  try {
    await fn();
  } finally {
    console.warn = original;
  }
  return messages;
}

test('router : initCapture appelée une seule fois par document', () => {
  const capture = spy();
  const loc = { pathname: '/browse' };
  const route = createRouter({}, loc, { capture });
  route();
  route();
  loc.pathname = '/settings/rated/PROFILA0000000000000000000';
  route();
  assert.equal(capture.calls, 1);
});

// Laisse passer les promesses en attente (résolutions des initialisations de page).
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('router : init appelée une fois par changement de pathname', async () => {
  const importPage = spy(() => true);
  const loc = { pathname: '/browse' };
  const route = createRouter({}, loc, { capture: spy(), importPage });
  route();
  loc.pathname = RATED;
  route();
  route();
  await flush();
  assert.equal(importPage.calls, 1);
  loc.pathname = '/browse';
  route();
  loc.pathname = RATED;
  route();
  assert.equal(importPage.calls, 2);
});

test('router : init résolue à false rappelée au tick suivant', async () => {
  const importPage = spy(() => false);
  const loc = { pathname: RATED };
  const route = createRouter({}, loc, { capture: spy(), importPage });
  route();
  await flush();
  route();
  await flush();
  assert.equal(importPage.calls, 2);
});

test('router : init en cours non doublée, init montée non relancée', async () => {
  let resolveInit;
  const importPage = spy(() => new Promise((resolve) => (resolveInit = resolve)));
  const loc = { pathname: RATED };
  const route = createRouter({}, loc, { capture: spy(), importPage });
  route();
  route();
  route();
  assert.equal(importPage.calls, 1);
  resolveInit(true);
  await flush();
  route();
  assert.equal(importPage.calls, 1);
});

test('router : init restrictions sur sa page seulement', () => {
  const restrictionsPage = spy();
  const loc = { pathname: RESTRICTIONS };
  const route = createRouter({}, loc, { capture: spy(), restrictionsPage });
  route();
  route();
  assert.equal(restrictionsPage.calls, 1);
  assert.deepEqual(restrictionsPage.args[1], loc);
});

test('router : initialisations absentes, aucune erreur', () => {
  const loc = { pathname: RATED };
  const route = createRouter({}, loc, { capture: spy() });
  assert.doesNotThrow(() => route());
});

test('router : init qui lève ou rejette, sans exception non gérée', async () => {
  const doc = {};
  const loc = { pathname: RATED };
  const messages = await captureWarnings(async () => {
    const route = createRouter(doc, loc, {
      capture: spy(() => {
        throw new Error('capture cassée');
      }),
      importPage: spy(() => Promise.reject(new Error('import rejeté'))),
      restrictionsPage: spy(),
    });
    assert.doesNotThrow(() => route());
    // Laisse passer le catch asynchrone des rejets.
    await new Promise((resolve) => setImmediate(resolve));
  });
  assert.ok(messages.some((m) => m.includes('capture cassée')));
  assert.ok(messages.some((m) => m.includes('import rejeté')));
});

test('router : init relancée si le chemin a changé pendant sa résolution', async () => {
  const RATED_OTHER = '/settings/rated/PROFILB0000000000000000000';
  let resolveInit;
  const importPage = spy(() => new Promise((resolve) => (resolveInit = resolve)));
  const loc = { pathname: RATED };
  const route = createRouter({}, loc, { capture: spy(), importPage });
  route();
  loc.pathname = RATED_OTHER;
  route();
  resolveInit(true);
  await flush();
  route();
  assert.equal(importPage.calls, 2);
});
