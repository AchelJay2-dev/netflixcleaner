// Accès à la file et à l’état de reprise dans browser.storage.local.
// Les écritures sont sérialisées dans ce contexte pour éviter les pertes de mise à jour.
(() => {
  'use strict';

  const queueLib = typeof require === 'function' ? require('./queue.js') : globalThis.NB.queue;
  const QUEUE_KEY = 'nbQueue';
  const BACKLOG_KEY = 'nbBacklog';
  let chain = Promise.resolve();

  // Format inconnu : on refuse plutôt que d'écraser des données qu'on ne comprend pas.
  function checkQueue(value) {
    if (!value || typeof value !== 'object' || value.version !== 1 || !Array.isArray(value.entries)) {
      throw new Error('Format de la file inconnu');
    }
    const isValid = (e) => e && typeof e === 'object' && [e.netflixId, e.title, e.profileId].every((v) => typeof v === 'string');
    const entries = value.entries.filter(isValid);
    const dropped = value.entries.length - entries.length;
    if (dropped > 0) console.warn(`[NetflixCleaner] storage : ${dropped} entrées invalides écartées`);
    return { ...value, entries };
  }

  async function loadQueue(area = browser.storage.local) {
    const stored = await area.get(QUEUE_KEY);
    const value = stored[QUEUE_KEY];
    if (value === undefined || value === null) return queueLib.emptyQueue();
    return checkQueue(value);
  }

  function updateQueue(mutator, area = browser.storage.local) {
    const run = async () => {
      const current = await loadQueue(area);
      const next = checkQueue(mutator(current));
      await area.set({ [QUEUE_KEY]: next });
      return next;
    };
    const result = chain.then(run);
    chain = result.catch(() => {});
    return result;
  }

  function validateProfileId(profileId) {
    if (typeof profileId !== 'string' || profileId.length === 0) throw new TypeError('profileId must be a non-empty string');
  }

  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state) || Object.keys(state).some((key) => key !== 'paused' && key !== 'examinedIds')) {
      throw new TypeError('Invalid profile state');
    }
    if ('paused' in state && typeof state.paused !== 'boolean') throw new TypeError('paused must be boolean');
    if ('examinedIds' in state && (!Array.isArray(state.examinedIds) || state.examinedIds.some((id) => typeof id !== 'string' || !id))) {
      throw new TypeError('examinedIds must contain non-empty strings');
    }
  }

  function checkBacklog(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || value.version !== 1 || !value.profiles || typeof value.profiles !== 'object' || Array.isArray(value.profiles)) {
      throw new Error('Format de nbBacklog inconnu');
    }
    for (const state of Object.values(value.profiles)) {
      if (!state || typeof state !== 'object' || Array.isArray(state) || typeof state.paused !== 'boolean' || !Array.isArray(state.examinedIds) || state.examinedIds.some((id) => typeof id !== 'string' || !id)) {
        throw new Error('Profil nbBacklog mal formé');
      }
    }
    return value;
  }

  function createStorage(area = browser.storage.local) {
    async function readDocument() {
      const stored = await area.get(BACKLOG_KEY);
      const value = stored[BACKLOG_KEY];
      return value === undefined || value === null ? { version: 1, profiles: {} } : checkBacklog(value);
    }
    return {
      async readProfile(profileId) {
        validateProfileId(profileId);
        const doc = await readDocument();
        const state = Object.hasOwn(doc.profiles, profileId) ? doc.profiles[profileId] : undefined;
        return state ? { paused: state.paused, examinedIds: [...state.examinedIds] } : { paused: false, examinedIds: [] };
      },
      updateProfile(profileId, update) {
        const run = async () => {
          validateProfileId(profileId);
          validateState(update);
          const doc = await readDocument();
          const current = Object.hasOwn(doc.profiles, profileId) ? doc.profiles[profileId] : { paused: false, examinedIds: [] };
          const next = {
            paused: 'paused' in update ? update.paused : current.paused,
            examinedIds: 'examinedIds' in update ? [...new Set(update.examinedIds)] : [...current.examinedIds]
          };
          await area.set({ [BACKLOG_KEY]: { version: 1, profiles: { ...doc.profiles, [profileId]: next } } });
          return { paused: next.paused, examinedIds: [...next.examinedIds] };
        };
        const result = chain.then(run);
        chain = result.catch(() => {});
        return result;
      }
    };
  }

  const api = { QUEUE_KEY, loadQueue, updateQueue, createStorage };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).storage = api;
})();
