// Boucle de préparation, bilan et réconciliation des titres avec les restrictions de Netflix.
// Le pilote (driver) isole tout accès au DOM : cette logique reste testable sous Node.
(() => {
  'use strict';

  const normalizer = typeof require === 'function' ? require('./normalize.js') : globalThis.NB.normalize;
  const matcher = typeof require === 'function' ? require('./match.js') : globalThis.NB.match;

  const { normalizeTitle } = normalizer;
  // Série de réponses vides confirmées de l'ancien stock qui déclenche l'arrêt.
  const EMPTY_STOP = 5;

  // Propositions : chaînes (titres seuls) ou {title, netflixId}. Un netflixId identique et unique
  // l'emporte sur les homonymes ; sinon rapprochement par titre.
  function matchEntry(entry, proposals) {
    const sameId = [];
    proposals.forEach((p, index) => {
      if (typeof p === 'object' && p !== null && typeof p.netflixId === 'string' && p.netflixId === entry.netflixId) {
        sameId.push(index);
      }
    });
    if (sameId.length === 1) return { kind: 'unique', index: sameId[0] };
    return matcher.matchProposal(entry.title, proposals.map((p) => (typeof p === 'string' ? p : p?.title)));
  }

  // Titres traités séquentiellement. Le pilote signale :
  // - clear() renvoie false si la liste n'a pas été vidée : « stale » (propositions non prouvées liées à la requête) ;
  // - waitProposals() renvoie ready autre que true (absent compris) si le champ a été remplacé ou la liste absente : « error » ;
  // - value différente de la requête : « stale », rien n'est cliqué.
  // Liste vide au terme de l'attente, champ fiable : absence confirmée (not_found, compte pour la pause).
  // Ancien stock (source autre que « capture ») : EMPTY_STOP absences confirmées de suite arrêtent la boucle.
  // Renvoie { results, stopped }. Une erreur fatale (champ absent) est relancée avec err.results : issues déjà obtenues.
  async function runPreparation(entries, existingTitles, driver) {
    const results = [];
    let emptyRun = 0;
    let stopped = false;
    for (const entry of entries) {
      const base = { netflixId: entry.netflixId, title: entry.title };
      let outcome;
      let confirmedEmpty = false;
      try {
        // Existants {title, netflixId} : même rapprochement que reconcileApplied (sameTitle).
        if (existingTitles.some((r) => sameTitle(entry, r))) {
          outcome = 'already';
        } else {
          const cleared = await driver.clear();
          if (cleared === false) {
            outcome = 'stale';
          } else {
            await driver.type(entry.title);
            const { value, proposals, ready } = await driver.waitProposals();
            if (ready !== true) throw new Error('champ ou liste remplacés');
            if (titleKey(value) !== titleKey(entry.title)) {
              outcome = 'stale';
            } else {
              const match = matchEntry(entry, proposals);
              if (match.kind === 'unique') {
                await driver.pick(match.index);
                outcome = 'prepared';
              } else if (match.kind === 'ambiguous') {
                outcome = 'ambiguous';
              } else {
                outcome = 'not_found';
                confirmedEmpty = proposals.length === 0;
              }
            }
          }
        }
      } catch (err) {
        // Erreur fatale (champ absent) : les issues déjà obtenues sont portées par l'erreur, puis relancée.
        if (err?.fatal) {
          err.results = results;
          throw err;
        }
        outcome = 'error';
      }
      results.push({ ...base, outcome });
      // Seul l'ancien stock compte ; « already » n'a pas fait de recherche et reste neutre.
      if (entry.source !== 'capture' && outcome !== 'already') {
        emptyRun = outcome === 'not_found' && confirmedEmpty ? emptyRun + 1 : 0;
        if (emptyRun >= EMPTY_STOP) {
          stopped = true;
          break;
        }
      }
    }
    return { results, stopped };
  }

  function buildReport(results) {
    const pick = (outcome) => results.filter((r) => r.outcome === outcome);
    return {
      prepared: pick('prepared'),
      already: pick('already'),
      notFound: pick('not_found'),
      ambiguous: pick('ambiguous'),
      error: pick('error'),
      stale: pick('stale'),
    };
  }

  // « prepared » et « already » restent pending : seule la réconciliation passe à applied.
  // « error » et « stale » n'ont pas de statut : l'entrée garde le sien et reste reprenable.
  const STATUS_BY_OUTCOME = { prepared: 'pending', already: 'pending', not_found: 'not_found', ambiguous: 'ambiguous' };

  function applyOutcomes(queue, profileId, results) {
    const byId = new Map(results.map((r) => [r.netflixId, r.outcome]));
    const entries = queue.entries.map((e) => {
      const outcome = byId.get(e.netflixId);
      if (e.profileId !== profileId || STATUS_BY_OUTCOME[outcome] === undefined || e.status === 'applied') return e;
      return { ...e, status: STATUS_BY_OUTCOME[outcome] };
    });
    return { ...queue, entries };
  }

  // Clé de comparaison d'un titre ; null si le titre est absent ou non textuel.
  const titleKey = (title) => (typeof title === 'string' ? normalizeTitle(title) : null);

  // Rapprochement par netflixId identique, sinon par titre normalisé (ids différents ou absents).
  // Voulu : sur Netflix, la note et la restriction d'une même œuvre portent des netflixId différents.
  function sameTitle(entry, restricted) {
    const id = typeof restricted.netflixId === 'string' ? restricted.netflixId.trim() : '';
    if (id !== '' && id === entry.netflixId) return true;
    const key = titleKey(restricted.title);
    return key !== null && key === titleKey(entry.title);
  }

  // Un titre présent dans la liste restreinte prouve la restriction : réconciliation sans exiger une liste complète.
  // Aucune absence n'est jamais conclue. L'option { complete } est acceptée pour la signature, mais ignorée.
  function reconcileApplied(queue, profileId, restricted, nowIso, _options = {}) {
    let applied = 0;
    const entries = queue.entries.map((e) => {
      if (e.profileId !== profileId || e.status === 'applied') return e;
      if (!restricted.some((r) => sameTitle(e, r))) return e;
      applied += 1;
      return { ...e, status: 'applied', appliedAt: nowIso };
    });
    return { queue: { ...queue, entries }, applied };
  }

  // Adoption des restrictions déjà posées sur Netflix, sans exiger une liste complète (un titre présent suffit).
  // Une entrée par netflixId absent de la file pour ce profil (tous statuts) ; elle entre déjà en « applied ».
  // L'option { complete } est acceptée pour la signature, mais ignorée.
  function adoptRestricted(queue, profile, restricted, nowIso, _options = {}) {
    let entries = queue.entries;
    let adopted = 0;
    // Nom repris d'une entrée existante du même profil (première chaîne non vide), sinon nom du profil courant.
    const known = entries.find((e) => e.profileId === profile.id && typeof e.profileName === 'string' && e.profileName !== '');
    const name = known ? known.profileName : profile.name;
    const profileName = typeof name === 'string' ? name.slice(0, 300) : name;
    for (const r of restricted) {
      const netflixId = typeof r.netflixId === 'string' ? r.netflixId.trim() : '';
      if (netflixId === '') continue;
      const title = typeof r.title === 'string' ? r.title.slice(0, 300) : '';
      if (title.trim() === '') continue;
      // Même titre normalisé qu'une entrée déjà en file (id différent) : pas de doublon.
      const key = titleKey(r.title);
      if (entries.some((e) => e.profileId === profile.id && (e.netflixId === netflixId || (key !== '' && titleKey(e.title) === key)))) continue;
      entries = [
        ...entries,
        { netflixId, title, profileId: profile.id, profileName, ratedAt: nowIso, source: 'restrictions', status: 'applied', appliedAt: nowIso },
      ];
      adopted += 1;
    }
    return { queue: adopted ? { ...queue, entries } : queue, adopted };
  }

  // Une seule boucle par clé (profil) à la fois : la demande concurrente reçoit la promesse en cours.
  function createSingleFlight() {
    const inFlight = new Map();
    return {
      run(key, task) {
        if (inFlight.has(key)) return inFlight.get(key);
        const pending = Promise.resolve().then(task).finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
        return pending;
      },
    };
  }

  const api = { runPreparation, buildReport, applyOutcomes, reconcileApplied, adoptRestricted, createSingleFlight };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else (globalThis.NB ??= {}).preparation = api;
})();
