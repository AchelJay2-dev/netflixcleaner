// Profil actif : réponse du script de contenu et ouverture de l'historique depuis le popup.
// Données synthétiques uniquement ; faux DOM et faux browser minimaux.
const test = require('node:test');
const assert = require('node:assert');

const PROFILE = 'PROFILA0000000000000000000';
const OTHER = 'PROFILB0000000000000000000';
const EXT_ID = 'neflixban@local';
const REQUEST = 'netflixcleaner:get-active-profile';

const selectors = require('../../src/dom/selectors.js');
const queue = require('../../src/lib/queue.js');

// Faux document : menu de profil optionnel, localStorage optionnel.
function fakeDoc({ menuId = null, stored = null } = {}) {
  const link = menuId ? { getAttribute: () => `/account/profile/transfer/${menuId}` } : null;
  return {
    querySelector: (sel) => (sel.includes('transfer-profile') ? link : null),
    defaultView: {
      localStorage: { getItem: (k) => (k === 'MDX_PROFILEID' ? stored : null) },
    },
  };
}

// Faux élément DOM : enfants, écouteurs et attributs gardés en mémoire.
function fakeElement(tag) {
  return {
    tag,
    children: [],
    listeners: {},
    attrs: {},
    value: '',
    textContent: '',
    type: '',
    append(...nodes) {
      this.children.push(...nodes);
    },
    addEventListener(ev, fn) {
      this.listeners[ev] = fn;
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
}

// Faux document du popup : éléments par id, insertion avant la liste des profils.
function fakePopupDoc() {
  const els = {
    message: fakeElement('p'),
    profiles: fakeElement('div'),
  };
  els.profiles.before = (node) => {
    els.profiles.inserted = node;
  };
  return {
    els,
    getElementById: (id) => els[id] ?? null,
    createElement: (tag) => fakeElement(tag),
  };
}

// Faux browser : runtime (id, onMessage) et tabs (query, sendMessage, create).
function installBrowser({ reply, sendError = null, hang = false, created = [] } = {}) {
  const calls = { sendMessage: [], listeners: [] };
  globalThis.browser = {
    runtime: {
      id: EXT_ID,
      onMessage: { addListener: (fn) => calls.listeners.push(fn) },
    },
    tabs: {
      query: async () => [{ id: 7 }],
      sendMessage: async (...args) => {
        calls.sendMessage.push(args);
        if (sendError) throw sendError;
        if (hang) return new Promise(() => {});
        return reply;
      },
      create: async (opts) => {
        created.push(opts);
      },
    },
  };
  return calls;
}

// Charge le popup avec un stockage factice (file vide ou profils donnés).
function loadPopup(entries = []) {
  globalThis.NB = {
    queue,
    selectors,
    storage: { loadQueue: async () => ({ version: 1, entries }) },
  };
  delete require.cache[require.resolve('../../popup/popup.js')];
  return require('../../popup/popup.js');
}

const entry = (profileId) => ({
  profileId,
  profileName: 'Profil A',
  netflixId: '80000001',
  title: 'Titre synthétique',
  status: 'pending',
  addedAt: '2026-11-28T00:00:00.000Z',
});

// Attend la fin des promesses en attente (openActiveHistory enchaîne plusieurs await).
const flush = () => new Promise((r) => setImmediate(r));

test('selectors : identifiant crédible depuis la page de réglages ou le menu, jamais localStorage', () => {
  const loc = { pathname: `/settings/rated/${PROFILE}` };
  assert.equal(selectors.readCredibleProfileId(fakeDoc(), loc), PROFILE);
  assert.equal(selectors.readCredibleProfileId(fakeDoc({ menuId: OTHER }), { pathname: '/browse' }), OTHER);
  const weak = selectors.readCredibleProfileId(fakeDoc({ stored: JSON.stringify({ id: PROFILE }) }), { pathname: '/browse' });
  assert.equal(weak, null);
});

test('contenu : répond à un type connu venant de l’extension avec un id crédible', async () => {
  const main = require('../../src/content/main.js');
  const calls = installBrowser();
  main.installProfileResponder(fakeDoc(), { pathname: `/settings/rated/${PROFILE}` });
  const [listener] = calls.listeners;
  const reply = listener({ type: REQUEST }, { id: EXT_ID });
  assert.ok(reply instanceof Promise, 'réponse attendue sous forme de Promise (Firefox ignore une valeur brute)');
  assert.deepEqual(await reply, { id: PROFILE });
});

test('contenu : ignore un émetteur étranger ou un type inconnu', () => {
  const main = require('../../src/content/main.js');
  const calls = installBrowser();
  main.installProfileResponder(fakeDoc(), { pathname: `/settings/rated/${PROFILE}` });
  const [listener] = calls.listeners;
  assert.equal(listener({ type: REQUEST }, { id: 'autre-extension' }), undefined);
  assert.equal(listener({ type: 'autre' }, { id: EXT_ID }), undefined);
});

test('contenu : source faible (localStorage seul) répond sans identifiant', async () => {
  const main = require('../../src/content/main.js');
  const calls = installBrowser();
  const doc = fakeDoc({ stored: JSON.stringify({ id: PROFILE }) });
  main.installProfileResponder(doc, { pathname: '/browse' });
  const [listener] = calls.listeners;
  assert.deepEqual(await listener({ type: REQUEST }, { id: EXT_ID }), { id: null });
});

test('popup : profil crédible ouvre l’historique via route HTTPS construite', async () => {
  const created = [];
  const calls = installBrowser({ reply: { id: PROFILE }, created });
  const popup = loadPopup();
  const doc = fakePopupDoc();
  popup.openActiveHistory(doc);
  await flush();
  assert.deepEqual(calls.sendMessage[0], [7, { type: REQUEST }, { frameId: 0 }]);
  assert.deepEqual(created, [{ url: `https://www.netflix.com/settings/rated/${PROFILE}` }]);
});

test('popup : réponse invalide ou absente propose un choix parmi les profils connus, sans ouvrir', async () => {
  const created = [];
  installBrowser({ reply: { id: 'x; <script>' }, created });
  const popup = loadPopup([entry(PROFILE)]);
  const doc = fakePopupDoc();
  popup.openActiveHistory(doc);
  await flush();
  assert.deepEqual(created, []);
  assert.ok(doc.els.profiles.inserted, 'choix inséré');
  assert.equal(doc.els.profiles.inserted.children[0].tag, 'select');
  assert.equal(doc.els.profiles.inserted.children[0].children[1].value, PROFILE);
});

test('popup : délai dépassé propose le choix explicite', async () => {
  const created = [];
  installBrowser({ hang: true, created });
  const popup = loadPopup([entry(PROFILE)]);
  const doc = fakePopupDoc();
  popup.openActiveHistory(doc);
  await new Promise((r) => setTimeout(r, 1600));
  assert.deepEqual(created, []);
  assert.ok(doc.els.profiles.inserted, 'choix inséré');
});

test('popup : erreur de messagerie sans profil connu invite à ouvrir Netflix', async () => {
  const created = [];
  installBrowser({ sendError: new Error('Receiving end does not exist'), created });
  const popup = loadPopup([]);
  const doc = fakePopupDoc();
  popup.openActiveHistory(doc);
  await flush();
  assert.deepEqual(created, []);
  assert.match(doc.els.message.textContent, /Ouvre Netflix/);
});

test('popup : deux appels simultanés n’ouvrent qu’un seul onglet', async () => {
  const created = [];
  installBrowser({ reply: { id: PROFILE }, created });
  const popup = loadPopup();
  const doc = fakePopupDoc();
  popup.openActiveHistory(doc);
  popup.openActiveHistory(doc);
  await flush();
  assert.equal(created.length, 1);
});

test('popup : drapeau relâché après l’appel, un nouvel appel ouvre à nouveau', async () => {
  const created = [];
  installBrowser({ reply: { id: PROFILE }, created });
  const popup = loadPopup();
  const doc = fakePopupDoc();
  popup.openActiveHistory(doc);
  await flush();
  popup.openActiveHistory(doc);
  await flush();
  assert.equal(created.length, 2);
});

test('popup : délai annulé dès que la réponse arrive', async (t) => {
  const clear = t.mock.method(globalThis, 'clearTimeout');
  installBrowser({ reply: { id: PROFILE } });
  const popup = loadPopup();
  popup.openActiveHistory(fakePopupDoc());
  await flush();
  assert.equal(clear.mock.callCount(), 1);
});

test('popup : choix explicite commence par une option vide « Choisis un profil »', async () => {
  installBrowser({ reply: null });
  const popup = loadPopup([entry(PROFILE)]);
  const doc = fakePopupDoc();
  await popup.openActiveHistory(doc);
  const options = doc.els.profiles.inserted.children[0].children;
  assert.equal(options[0].value, '');
  assert.equal(options[0].textContent, 'Choisis un profil');
  assert.equal(options[1].value, PROFILE);
});

test('popup : clic sur le choix ouvre les réglages du profil sélectionné', async () => {
  const created = [];
  installBrowser({ reply: null, created });
  const popup = loadPopup([entry(PROFILE), entry(OTHER)]);
  const doc = fakePopupDoc();
  await popup.openActiveHistory(doc);
  const box = doc.els.profiles.inserted;
  box.children[0].value = OTHER;
  box.children[2].listeners.click({ isTrusted: true });
  await flush();
  assert.deepEqual(created, [{ url: `https://www.netflix.com/settings/rated/${OTHER}` }]);
});

test('popup : clic avec valeur vide ou invalide n’ouvre rien', async () => {
  const created = [];
  installBrowser({ reply: null, created });
  const popup = loadPopup([entry(PROFILE)]);
  const doc = fakePopupDoc();
  await popup.openActiveHistory(doc);
  const box = doc.els.profiles.inserted;
  box.children[0].value = '';
  box.children[2].listeners.click({ isTrusted: true });
  assert.equal(doc.els.message.textContent, 'Choisis un profil dans la liste.');
  box.children[0].value = 'x; <script>';
  box.children[2].listeners.click({ isTrusted: true });
  await flush();
  assert.deepEqual(created, []);
});

test('popup : clic non fiable (isTrusted false) sur le choix ne fait rien', async () => {
  const created = [];
  installBrowser({ reply: null, created });
  const popup = loadPopup([entry(PROFILE)]);
  const doc = fakePopupDoc();
  await popup.openActiveHistory(doc);
  const box = doc.els.profiles.inserted;
  box.children[0].value = PROFILE;
  box.children[2].listeners.click({ isTrusted: false });
  await flush();
  assert.deepEqual(created, []);
});
