// File d'attente pure : titres notés d'un pouce vers le bas, par profil.
// Fonctions sans effet de bord : l'entrée n'est jamais mutée, on renvoie une nouvelle file.
(() => {
  'use strict';

  const isNonEmptyString = (value) => typeof value === 'string' && value.trim() !== '';
  // Longueur maximale d'un titre stocké : au-delà, troncature.
  const MAX_TITLE_LENGTH = 300;

  function emptyQueue() {
    return { version: 1, entries: [] };
  }

  // Clé de dédoublonnage : le couple (profileId, netflixId).
  function findIndex(queue, profileId, netflixId) {
    return queue.entries.findIndex((e) => e.profileId === profileId && e.netflixId === netflixId);
  }

  function addEntry(queue, item, source, nowIso) {
    if (!isNonEmptyString(item.profileId) || !isNonEmptyString(item.netflixId) || !isNonEmptyString(item.title)) {
      return { queue, added: false };
    }
    if (findIndex(queue, item.profileId, item.netflixId) !== -1) {
      return { queue, added: false };
    }
    const entry = {
      netflixId: item.netflixId,
      title: item.title.slice(0, MAX_TITLE_LENGTH),
      profileId: item.profileId,
      profileName: typeof item.profileName === 'string' ? item.profileName.slice(0, MAX_TITLE_LENGTH) : item.profileName,
      ratedAt: nowIso,
      source,
      status: 'pending',
    };
    return { queue: { ...queue, entries: [...queue.entries, entry] }, added: true };
  }

  // Une entrée déjà appliquée reste dans la file : elle ne peut plus être retirée.
  function removeEntry(queue, profileId, netflixId) {
    const index = findIndex(queue, profileId, netflixId);
    if (index === -1 || queue.entries[index].status === 'applied') {
      return { queue, removed: false };
    }
    const entries = queue.entries.filter((_, i) => i !== index);
    return { queue: { ...queue, entries }, removed: true };
  }

  // Du plus récent au plus ancien : tri par ratedAt décroissant seulement si chaque note a une date valide.
  // Sinon ordre fourni (ordre DOM, supposé récent vers ancien, non vérifié sur Netflix réel).
  function recentFirst(ratings) {
    const times = ratings.map((r) => Date.parse(r.ratedAt));
    if (times.some(Number.isNaN)) return ratings;
    return ratings
      .map((r, i) => ({ r, t: times[i] }))
      .sort((a, b) => b.t - a.t)
      .map(({ r }) => r);
  }

  // Compte comme « skipped » toute note non ajoutée : autre que « down », sans netflixId, ou déjà en file.
  function importDownRatings(queue, ratings, profile, nowIso) {
    let current = queue;
    let added = 0;
    let skipped = 0;
    for (const rating of recentFirst(ratings)) {
      if (rating.rating !== 'down') {
        skipped += 1;
        continue;
      }
      const r = addEntry(
        current,
        { netflixId: rating.netflixId, title: rating.title, profileId: profile?.id, profileName: profile?.name },
        'import',
        nowIso,
      );
      current = r.queue;
      if (r.added) added += 1;
      else skipped += 1;
    }
    return { queue: current, added, skipped };
  }

  function entriesToApply(queue, profileId) {
    return queue.entries.filter((e) => e.profileId === profileId && e.status !== 'applied');
  }

  function summarize(queue) {
    const byProfile = new Map();
    for (const e of queue.entries) {
      if (!byProfile.has(e.profileId)) {
        byProfile.set(e.profileId, {
          profileId: e.profileId,
          profileName: e.profileName,
          pending: 0,
          notFound: 0,
          ambiguous: 0,
          applied: 0,
        });
      }
      const s = byProfile.get(e.profileId);
      if (e.status === 'pending') s.pending += 1;
      else if (e.status === 'not_found') s.notFound += 1;
      else if (e.status === 'ambiguous') s.ambiguous += 1;
      else if (e.status === 'applied') s.applied += 1;
    }
    return [...byProfile.values()];
  }

  const api = { emptyQueue, addEntry, removeEntry, importDownRatings, entriesToApply, summarize };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).queue = api;
})();
