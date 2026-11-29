# NetflixBanner : plan d'implémentation

> **Pour les agents d'exécution :** sous-skill requise : superpowers:subagent-driven-development (recommandé) ou superpowers:executing-plans, tâche par tâche. Les étapes utilisent des cases à cocher (`- [ ]`) pour le suivi.

**But :** une extension Firefox qui garde en file locale les titres notés d'un pouce vers le bas, profil par profil, puis prépare leur ajout aux restrictions de programmes de Netflix. L'utilisateur enregistre lui-même.

**Architecture :** la logique pure (normalisation, rapprochement, file, boucle de préparation, bilan, réconciliation) vit dans `src/lib/`. On la teste sous Node avec un faux pilote. Tout accès au DOM de Netflix passe par `src/dom/selectors.js`, un module unique. Les scripts de contenu (`src/content/`) relient les deux. Chaque fichier de `src/lib/` et `src/dom/` s'exporte à la fois en CommonJS (pour Node) et dans `globalThis.NB.<nom>` (pour Firefox), parce que les scripts de contenu MV3 ne se chargent pas comme modules ES.

**Pile technique :** WebExtension Manifest V3 pour Firefox, JavaScript sans dépendance, `node --test` (node:test et node:assert) avec Node v24. Playwright (Chromium) sert aux tests de sélecteurs sur des pages enregistrées, s'il est déjà présent sur la machine.

**Spec :** `docs/superpowers/specs/2026-11-28-netflix-banner-design.md`

## Contraintes globales

- Manifest V3, `name` = `NeflixBan`, `browser_specific_settings.gecko.id` = `neflixban@local`, `strict_min_version` = `128.0` (choix du constructeur).
- Permissions : `"permissions": ["storage"]` et `"host_permissions": ["*://*.netflix.com/*"]`, rien d'autre.
- Installation temporaire via `about:debugging`.
- Aucune dépendance externe, aucun `npm install`, aucun accès réseau. Tests : `node --test` uniquement.
- Commentaires en français, identifiants en anglais.
- Le code ne lit jamais le champ mot de passe et ne le cherche pas. Il ne clique jamais sur le bouton d'enregistrement de Netflix. Il ne fait aucun `fetch`, `XMLHttpRequest` ni `sendBeacon`.
- L'extension n'écrase ni ne retire aucune restriction existante. Elle ne choisit jamais au hasard entre plusieurs propositions.
- Tous les sélecteurs DOM se trouvent dans `src/dom/selectors.js`. On ne les écrit qu'après la tâche 0.
- Pas de dépôt git, pas de commit. Chaque tâche se termine par un point de contrôle : lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.
- Sauvegarde : l'utilisateur gère son script local. Je recommande un point de sauvegarde local à la fin de la tâche 5, avant le travail sur le DOM. Ne jamais le déclencher.
- Format de la file dans `browser.storage.local`, clé `nbQueue` : `{ version: 1, entries: Entry[] }`, avec `Entry = { netflixId: string, title: string, profileId: string, profileName: string, ratedAt: string (ISO), source: "capture" | "import", status: "pending" | "not_found" | "ambiguous" | "applied", appliedAt?: string }`. La clé de dédoublonnage est le couple `(profileId, netflixId)`.

## Points d'attention pour la relecture

- Propositions périmées : la liste affichée peut encore être celle du titre précédent. Rien ne doit être cliqué si aucune proposition n'égale exactement le titre en cours, et le titre passe alors en `not_found`. Test : tâche 4.
- Deuxième « Préparer les ajouts » dans la même visite : les titres déjà ajoutés dans le formulaire mais non enregistrés sortent en `already`. Ils ne sont pas recliqués et restent `pending` (jamais `applied`). La réconciliation ne tourne qu'au chargement de la page. Tests : tâches 4 et 9.
- Profil actif illisible (`null`) : aucune entrée créée. Une entrée sans `profileId` est refusée. Test : tâche 3.
- Netflix lent ou muet (délai dépassé, erreur du pilote sur un titre) : ce titre passe en `not_found` et la boucle continue. Si le champ est introuvable, rien n'est fait, la file reste intacte et un message s'affiche. Tests : tâches 4 et 9.
- Variantes typographiques (apostrophe `’`, espace insécable, casse, espaces doubles) : elles correspondent. « Lupin » ne correspond pas à « Lupin III ». Test : tâche 2.

---

### Tâche 0 : pages Netflix enregistrées (bloquante pour les tâches 6 à 10)

Tâche manuelle de l'utilisateur. Les tâches 1 à 5 n'en dépendent pas.

**Fichiers :**
- Créer : `fixtures/catalog-hover.html`, `fixtures/catalog-hover-down.html`, `fixtures/title-detail.html`, `fixtures/ratings-history.html`, `fixtures/restrictions.html`, `fixtures/restrictions-proposals.html`
- Créer : `fixtures/README.md`

- [ ] **Étape 1 : enregistrer les pages depuis Firefox.** Utiliser Fichier > Enregistrer sous (« page web, HTML uniquement »). Pour les états de survol et de propositions, copier le DOM depuis l'inspecteur (clic droit sur `<html>` > Copier > HTML externe). Pages à enregistrer :
  - vignette survolée avec les boutons d'évaluation visibles, sans note puis avec le pouce vers le bas actif ;
  - fiche détaillée d'un titre ;
  - historique d'évaluations d'un profil, après « Afficher plus » si le bouton existe (garder une version avec le bouton visible) ;
  - restrictions de programmes d'un profil, puis la même page avec un titre saisi et ses propositions affichées.
- [ ] **Étape 2 : masquer les données personnelles.** Remplacer l'adresse e-mail, le nom du titulaire, les quatre derniers chiffres de paiement et les noms de profils (`Profil A`, `Profil B`). Supprimer les balises `<script>` inline qui contiennent `reactContext`, `authURL` ou des jetons. Garder la structure et les attributs. Ces fichiers ne quittent pas la machine.
- [ ] **Étape 3 : consigner dans `fixtures/README.md` les valeurs attendues** de chaque page : URL d'origine (forme anonymisée), identifiant et nom du profil masqués, `netflixId` et titre de la vignette, état de la note, nombre d'évaluations et nombre de pouces vers le bas, titres déjà restreints, texte de la saisie et liste des propositions affichées. Noter aussi la forme de l'URL des restrictions d'un profil.
- [ ] **Point de contrôle :** les six fichiers et le README existent. Une recherche de `@` et du vrai nom de compte dans `fixtures/` ne renvoie rien.

### Tâche 1 : squelette de l'extension et garde-fous statiques

**Fichiers :**
- Créer : `manifest.json`, `popup/popup.html` (coquille vide)
- Test : `tests/unit/static.test.js`

**Interfaces :**
- Produit : la liste ordonnée `content_scripts[0].js` = `src/lib/normalize.js`, `src/lib/match.js`, `src/lib/queue.js`, `src/lib/preparation.js`, `src/lib/storage.js`, `src/dom/selectors.js`, `src/content/capture.js`, `src/content/import.js`, `src/content/restrictions.js`, `src/content/main.js` ; `matches` = `["*://*.netflix.com/*"]`, `run_at` = `document_idle`. Les tâches suivantes créent ces fichiers.

- [ ] **Étape 1 : écrire les tests qui échouent**

```js
test('manifest : MV3, id gecko, permissions minimales', () => {
  const m = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
  assert.equal(m.manifest_version, 3);
  assert.equal(m.browser_specific_settings.gecko.id, 'neflixban@local');
  assert.deepEqual(m.permissions, ['storage']);
  assert.deepEqual(m.host_permissions, ['*://*.netflix.com/*']);
  assert.equal(m.action.default_popup, 'popup/popup.html');
});
test('sources : ni mot de passe, ni réseau', () => {
  for (const f of listJsFiles(['src', 'popup'])) {
    const s = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /password/i, f);
    assert.doesNotMatch(s, /\bfetch\(|XMLHttpRequest|sendBeacon/, f);
  }
});
```

- [ ] **Étape 2 : lancer `node --test "tests/unit/**/*.test.js"`.** Résultat attendu : échec, `manifest.json` absent.
- [ ] **Étape 3 : écrire `manifest.json`** (nom `NetflixBanner`, version `0.1.0`, valeurs ci-dessus) et `listJsFiles(dirs: string[]): string[]` dans le test. Les fichiers de la liste qui n'existent pas encore se créent vides.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 2 : normalisation et rapprochement exact

**Fichiers :**
- Créer : `src/lib/normalize.js`, `src/lib/match.js`
- Test : `tests/unit/match.test.js`

**Interfaces :**
- Produit : `normalizeTitle(raw: string): string` ; `matchProposal(title: string, proposals: string[]): { kind: 'unique', index: number } | { kind: 'none' } | { kind: 'ambiguous', count: number }`
- Motif d'export, commun à toutes les tâches suivantes : `if (typeof module === 'object' && module.exports) module.exports = api; else (globalThis.NB ??= {}).match = api;`. Pour les dépendances : `typeof require === 'function' ? require('./normalize.js') : globalThis.NB.normalize`.

- [ ] **Étape 1 : écrire les tests qui échouent**

```js
assert.equal(normalizeTitle('  L’Arme  fatale '), "l'arme fatale");
assert.equal(normalizeTitle('Lupin\u00A0III'), 'lupin iii');
assert.equal(normalizeTitle('«Élite» – Saison'), '"élite" - saison'); // accents conservés
assert.deepEqual(matchProposal('Lupin', ['Lupin III', 'Lupin']), { kind: 'unique', index: 1 });
assert.deepEqual(matchProposal('Lupin', ['Lupin III']), { kind: 'none' });
assert.deepEqual(matchProposal('Dark', ['Dark', 'DARK']), { kind: 'ambiguous', count: 2 });
assert.deepEqual(matchProposal('Dark', []), { kind: 'none' });
```

- [ ] **Étape 2 : lancer.** Résultat attendu : échec, module introuvable.
- [ ] **Étape 3 : implémenter.** `normalizeTitle` applique dans l'ordre : NFKC, `’‘ʼ\`` vers `'`, `“”«»` vers `"`, `–—` vers `-`, blancs fusionnés en une espace, `trim`, `toLocaleLowerCase('fr')`. Les accents restent. `matchProposal` compare les formes normalisées par égalité stricte.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 3 : file d'attente pure

**Fichiers :**
- Créer : `src/lib/queue.js`
- Test : `tests/unit/queue.test.js`

**Interfaces :**
- Produit (fonctions pures, sans mutation de l'entrée) :
  - `emptyQueue(): Queue`
  - `addEntry(queue, item: {netflixId, title, profileId, profileName}, source: 'capture'|'import', nowIso: string): { queue, added: boolean }`
  - `removeEntry(queue, profileId, netflixId): { queue, removed: boolean }`, sans effet sur une entrée `applied`
  - `importDownRatings(queue, ratings: {netflixId, title, rating: 'down'|'up'|'love'}[], profile: {id, name}, nowIso): { queue, added: number, skipped: number }`
  - `entriesToApply(queue, profileId): Entry[]` (statut différent de `applied`)
  - `summarize(queue): { profileId, profileName, pending, notFound, ambiguous, applied }[]`

- [ ] **Étape 1 : écrire les tests qui échouent**
  - `addEntry` deux fois sur le même `(profileId, netflixId)` : `added` vaut `false` la seconde fois et il reste une seule entrée. Le même `netflixId` sur un autre profil crée une deuxième entrée.
  - `addEntry` avec un `profileId` vide ou un `netflixId` vide : `added` vaut `false` et la file est inchangée.
  - Nouvelle entrée : `status` vaut `'pending'`, `ratedAt` vaut `nowIso`.
  - `removeEntry` sur une entrée `pending` donne `removed: true`. Sur une entrée `applied`, `removed: false` et l'entrée reste.
  - `importDownRatings` avec 3 notes (`down`, `up`, `down` déjà en file) donne `added: 1`. Une note sans `netflixId` compte dans `skipped`.
  - `entriesToApply('A')` exclut les entrées `applied` et celles du profil B.
  - `summarize` compte par statut et par profil.
- [ ] **Étape 2 : lancer.** Résultat attendu : échec.
- [ ] **Étape 3 : implémenter `src/lib/queue.js`.**
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 4 : boucle de préparation, bilan, réconciliation

**Fichiers :**
- Créer : `src/lib/preparation.js`
- Test : `tests/unit/preparation.test.js`

**Interfaces :**
- Consomme : `matchProposal`, `normalizeTitle` (tâche 2) ; `Entry` (tâche 3)
- Produit :
  - `Driver = { clear(): Promise<void>, type(title: string): Promise<void>, waitProposals(): Promise<string[]>, pick(index: number): Promise<void> }`
  - `runPreparation(entries: Entry[], existingTitles: {title, netflixId?}[], driver: Driver): Promise<{ results: Result[], stopped: boolean }>`, avec `Result = { netflixId, title, outcome: 'prepared'|'already'|'not_found'|'ambiguous'|'error'|'stale' }`. `stopped` vaut true après cinq absences confirmées consécutives de l'ancien stock.
  - `buildReport(results): { prepared: Result[], already: Result[], notFound: Result[], ambiguous: Result[] }`
  - `applyOutcomes(queue, profileId, results): Queue`. `not_found` et `ambiguous` deviennent les statuts du même nom, `prepared` et `already` donnent `pending`. Jamais `applied`.
  - `reconcileApplied(queue, profileId, restricted: {title, netflixId?}[], nowIso): { queue, applied: number }`. Rapprochement par `netflixId` quand les deux côtés l'ont, sinon par `normalizeTitle`.

- [ ] **Étape 1 : écrire les tests qui échouent**, avec un faux pilote qui journalise ses appels.
  - Proposition unique : appels `clear, type('Dark'), waitProposals, pick(0)`, puis `outcome: 'prepared'`.
  - Titre présent dans `existingTitles` (casse différente) : `'already'`, ni `type` ni `pick`.
  - Propositions du titre précédent (`['Lupin']` pour « Dark ») : `'not_found'`, pas de `pick`.
  - Deux propositions identiques : `'ambiguous'`, pas de `pick`.
  - `waitProposals` qui renvoie `[]` ou `type` qui rejette sur le titre 1 : titre 1 en `'not_found'`, titre 2 traité quand même.
  - Les titres sont traités dans l'ordre, un `clear` avant chaque saisie.
  - `applyOutcomes` : `'already'` laisse `pending`, `'ambiguous'` donne `ambiguous`.
  - `reconcileApplied` : un `pending` du profil A présent dans `restricted` passe à `applied` avec `appliedAt`. Le même titre dans le profil B ne change pas.
- [ ] **Étape 2 : lancer.** Résultat attendu : échec.
- [ ] **Étape 3 : implémenter.** Boucle séquentielle (`for … of` avec `await`), `try/catch` par titre. Les délais bornés appartiennent au pilote réel (tâche 9), pas à cette boucle.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 5 : accès au stockage

**Fichiers :**
- Créer : `src/lib/storage.js`
- Test : `tests/unit/storage.test.js`

**Interfaces :**
- Consomme : `emptyQueue` (tâche 3)
- Produit : `QUEUE_KEY = 'nbQueue'` ; `loadQueue(area = browser.storage.local): Promise<Queue>` ; `updateQueue(mutator: (Queue) => Queue, area = browser.storage.local): Promise<Queue>`

- [ ] **Étape 1 : écrire les tests qui échouent**, avec une fausse zone `{ get(key), set(obj) }` en mémoire.
  - Zone vide : `loadQueue` renvoie `emptyQueue()`.
  - Deux `updateQueue` lancés sans `await` intermédiaire : les deux ajouts sont présents à la fin (sérialisation par chaîne de promesses).
  - Valeur stockée de `version` ≠ 1 ou sans tableau `entries` : `updateQueue` rejette et `set` n'est jamais appelé (pas d'écrasement).
- [ ] **Étape 2 : lancer.** Résultat attendu : échec.
- [ ] **Étape 3 : implémenter.** Lecture, mutation, écriture dans une chaîne de promesses propre au module.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat. Point de sauvegarde local recommandé, à déclencher par l'utilisateur.

### Tâche 6 : module de sélecteurs et banc Playwright (après la tâche 0)

**Fichiers :**
- Créer : `src/dom/selectors.js`
- Créer : `tests/e2e/browser-shim.js`, `tests/e2e/harness.js`
- Test : `tests/e2e/selectors.e2e.js`

**Interfaces :**
- Produit (seul module qui touche au DOM de Netflix) :
  - `readActiveProfile(doc, loc): { id, name } | null`
  - `findRatingButton(target: Element): { kind: 'down'|'up'|'love', container: Element } | null`
  - `readRatingState(container): 'down'|'up'|'love'|'none'|null` (`null` = illisible)
  - `readTitleInfo(container): { netflixId, title } | null`
  - `isRatingsPage(loc)`, `isRestrictionsPage(loc): boolean` ; `restrictionsUrl(profileId): string`
  - `findLoadMoreButton(doc): Element|null` ; `readRatings(doc): { netflixId, title, rating }[]` ; `findRatingsAnchor(doc): Element|null`
  - `findRestrictionInput(doc, profileId): HTMLInputElement|null` ; `readProposals(doc): { title, element }[]` ; `readRestrictedTitles(doc, profileId): { title, netflixId? }[]` ; `findRestrictionsAnchor(doc, profileId): Element|null`
  - `setInputValue(input, value): void`. Utilise le setter natif `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set`, puis `dispatchEvent(new Event('input', { bubbles: true }))`.
- Le module n'expose aucun sélecteur de bouton d'enregistrement ni de champ mot de passe.
- `browser-shim.js` définit `globalThis.browser.storage.local` en mémoire, pré-rempli depuis `window.__nbSeed`. `harness.js` exporte `openFixture(page, fixtureName, url)` : `page.route('**/*')` sert le fichier de `fixtures/` pour l'URL netflix.com demandée et abandonne toute autre requête. Il injecte ensuite le shim puis les scripts de la liste du manifeste via `addScriptTag`.

- [ ] **Étape 1 : vérifier que Playwright est disponible** avec `node -e "require.resolve('playwright')"`. S'il manque, ne rien installer. Noter « contrôle Playwright indisponible » et passer à l'étape 3, en ne validant que la tâche 1 sur ce module.
- [ ] **Étape 2 : écrire `selectors.e2e.js`.** Une assertion par valeur de `fixtures/README.md` : profil lu, `findRatingButton` et `readRatingState` (`'none'` puis `'down'`), `readTitleInfo`, nombre d'éléments de `readRatings` et nombre de `down`, présence de `findLoadMoreButton`, champ trouvé, `readProposals` égal à la liste consignée, `readRestrictedTitles` égal aux titres consignés. Lancer `node --test tests/e2e/selectors.e2e.js`. Résultat attendu : échec.
- [ ] **Étape 3 : écrire les sélecteurs** à partir des pages enregistrées. Préférer `data-uia`, `aria-*` et les liens `/title/<id>` aux classes générées. Un commentaire en français par sélecteur indique la page d'origine.
- [ ] **Étape 4 : relancer l'e2e.** Résultat attendu : PASS. Relancer aussi les tests unitaires (garde-fou `password`).
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` (et l'e2e si disponible) et noter le résultat.

### Tâche 7 : capture du pouce vers le bas

**Fichiers :**
- Créer : `src/content/capture.js`, `src/content/main.js`
- Test : `tests/e2e/capture.e2e.js`

**Interfaces :**
- Consomme : `findRatingButton`, `readRatingState`, `readTitleInfo`, `readActiveProfile` (tâche 6) ; `addEntry`, `removeEntry` (tâche 3) ; `updateQueue` (tâche 5)
- Produit : `initCapture(doc, loc)`. `main.js` appelle `initCapture` sur toute page netflix.com, `initImport` si `isRatingsPage`, `initRestrictions` si `isRestrictionsPage`. Il réévalue la route à chaque changement d'URL (Netflix est une application monopage), avec au plus une initialisation par page.

- [ ] **Étape 1 : écrire le test e2e.** Sur `catalog-hover-down.html`, un clic simulé sur le bouton « down » donne une entrée `pending` dans le shim, avec le profil et le `netflixId` consignés. Sur `catalog-hover.html`, un clic sur « up » ne crée rien. Si `readActiveProfile` est forcé à `null` (fixture sans profil), rien n'est créé.
- [ ] **Étape 2 : lancer.** Résultat attendu : échec.
- [ ] **Étape 3 : implémenter.** Écouteur `click` en phase de capture sur `document`. Si `findRatingButton` répond, attendre 400 ms puis lire `readRatingState(container)` : `'down'` déclenche `addEntry(… 'capture')`, `'up'`, `'love'` ou `'none'` déclenchent `removeEntry`, et `null` ne change rien. Comme la page enregistrée ne réagit pas au clic, le test lit l'état figé de la fixture.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 8 : import de l'historique d'évaluations

**Fichiers :**
- Créer : `src/content/import.js`
- Test : `tests/e2e/import.e2e.js`

**Interfaces :**
- Consomme : `findRatingsAnchor`, `findLoadMoreButton`, `readRatings`, `readActiveProfile` ; `importDownRatings` ; `updateQueue`
- Produit : `initImport(doc, loc)`

- [ ] **Étape 1 : écrire le test e2e.** Sur `ratings-history.html`, le bouton « Importer mes pouces vers le bas » apparaît une seule fois. Après un clic, le shim contient autant d'entrées `source: 'import'` que de `down` consignés. Un second clic n'ajoute rien et le message affiche « 0 titre ajouté ».
- [ ] **Étape 2 : lancer.** Résultat attendu : échec.
- [ ] **Étape 3 : implémenter.** Cliquer `findLoadMoreButton` tant qu'il existe, avec 1 s d'attente entre deux clics et au plus 200 itérations. Puis lire, importer et afficher à côté du bouton « N titres ajoutés, M ignorés ». Bouton désactivé pendant le traitement.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 9 : page des restrictions

**Fichiers :**
- Créer : `src/content/restrictions.js`
- Test : `tests/e2e/restrictions.e2e.js`

**Interfaces :**
- Consomme : `findRestrictionInput`, `readProposals`, `readRestrictedTitles`, `findRestrictionsAnchor`, `setInputValue`, `readActiveProfile` ; `entriesToApply` ; `runPreparation`, `buildReport`, `applyOutcomes`, `reconcileApplied` ; `updateQueue`
- Produit : `initRestrictions(doc, loc)` ; `createDomDriver(doc, input): Driver`

- [ ] **Étape 1 : écrire le test e2e.**
  - Chargement de `restrictions.html` avec un `pending` dont le titre figure dans la liste restreinte : l'entrée passe à `applied`.
  - Sur `restrictions-proposals.html`, avec un faux pilote branché à la place de `createDomDriver` : le bilan affiche quatre rubriques (préparés, déjà présents, introuvables, ambigus) avec les bons titres, et aucun clic n'atteint un bouton de type `submit` (compteur posé par le test).
  - Fixture sans champ (champ retiré par le test) : message d'erreur, file inchangée.
  - Une deuxième préparation n'appelle pas `reconcileApplied`.
- [ ] **Étape 2 : lancer.** Résultat attendu : échec.
- [ ] **Étape 3 : implémenter.**
  - Au chargement : `reconcileApplied` une seule fois.
  - Bouton « Préparer les ajouts » : `entriesToApply(profileId)`, `runPreparation(entries, [...readRestrictedTitles(...), ...addedThisVisit], createDomDriver(...))`, qui renvoie `{ results, stopped }`, `applyOutcomes`, puis affichage du bilan et d'un rappel « Vérifie puis clique sur Enregistrer ».
  - `createDomDriver` : `clear` appelle `setInputValue(input, '')` puis attend au plus 1 500 ms que `readProposals` soit vide ; `type` appelle `input.focus()` puis `setInputValue` ; `waitProposals` interroge toutes les 100 ms, au plus 4 000 ms, et renvoie les titres ; `pick(i)` clique `readProposals(doc)[i].element`.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 10 : menu de l'extension

**Fichiers :**
- Créer : `popup/popup.html`, `popup/popup.js`, `popup/popup.css`
- Test : `tests/e2e/popup.e2e.js`

**Interfaces :**
- Consomme : `summarize`, `removeEntry` ; `loadQueue`, `updateQueue` ; `restrictionsUrl` (tâche 6, chargé par `<script>` dans le même ordre que le manifeste, sans `selectors.js` complet si inutile)
- Produit : `renderPopup(doc, queue): void`

- [ ] **Étape 1 : écrire le test e2e** (`popup.html` en `file://` avec le shim et deux profils pré-remplis). Une section par profil affiche le nombre en attente. Les titres `not_found` et `ambiguous` sont listés avec le motif « introuvable » ou « ambigu ». Un clic sur « Retirer » supprime l'entrée du shim. Le bouton « Ouvrir les restrictions » pointe vers `restrictionsUrl(profileId)`.
- [ ] **Étape 2 : lancer.** Résultat attendu : échec.
- [ ] **Étape 3 : implémenter.** Ouverture par `browser.tabs.create({ url })`, sans permission `tabs`. Construction par `textContent`, jamais par `innerHTML`, puisque les titres viennent de Netflix.
- [ ] **Étape 4 : relancer.** Résultat attendu : PASS.
- [ ] **Point de contrôle :** lancer `node --test "tests/unit/**/*.test.js"` et noter le résultat.

### Tâche 11 : vérification manuelle dans Firefox

Tâche faite par l'utilisateur sur son compte. L'agent ne fait aucun accès automatisé.

- [ ] **Étape 1 :** `about:debugging` > Ce Firefox > Charger un module temporaire > `manifest.json`. Dans `about:addons`, vérifier que l'accès à netflix.com est accordé (en MV3, Firefox peut le laisser optionnel).
- [ ] **Étape 2 :** pouce vers le bas sur une vignette, puis sur une fiche : le compteur du menu augmente. Retirer le pouce : il diminue. Pouce vers le haut : rien.
- [ ] **Étape 3 :** import depuis l'historique d'évaluations, puis un second import qui n'ajoute rien.
- [ ] **Étape 4 :** ouvrir les restrictions depuis le menu et saisir le mot de passe sur Netflix. Lancer « Préparer les ajouts » et contrôler que chaque proposition cliquée est la bonne et que les restrictions existantes restent. Enregistrer soi-même, recharger la page : les titres passent à « appliqué ».
- [ ] **Étape 5 :** quitter sans enregistrer : les titres restent en attente à la visite suivante.
- [ ] **Point de contrôle :** noter les écarts. Toute correction de sélecteur se fait dans `src/dom/selectors.js` et la fixture concernée est réenregistrée.

---

## Auto-revue

- **Couverture de la spec :**
  - capture et retrait du pouce : tâche 7 ;
  - profil ciblé : tâches 3, 7, 9 et 10 ;
  - import : tâche 8 ;
  - préparation et bilan : tâches 4 et 9 ;
  - état « appliqué » au chargement suivant : tâches 4 et 9 ;
  - retrait manuel des introuvables et ambigus : tâche 10 ;
  - écueils (mot de passe, réseau, enregistrement, hasard, écrasement) : tâches 1, 4, 6 et 9 ;
  - Firefox MV3 et `about:debugging` : tâches 1 et 11 ;
  - pages enregistrées d'abord : tâche 0.
- **Limites de contrôle :**
  - Les pages enregistrées ne rejouent pas React. La réaction réelle à la saisie et au clic sur le pouce n'est vérifiée qu'à la tâche 11.
  - Les tests Playwright tournent sous Chromium, pas sous Firefox.
  - Si Playwright est absent, seuls les tests Node valident le projet.
  - Deux onglets qui écrivent en même temps peuvent perdre un ajout : la sérialisation ne vaut qu'à l'intérieur d'un contexte. Limite acceptée, à revoir si elle se manifeste.
- **Cohérence des noms :**
  - `entriesToApply`, `runPreparation`, `applyOutcomes`, `reconcileApplied`, `updateQueue` et `restrictionsUrl` portent les mêmes noms dans toutes les tâches.
  - Les statuts sont `pending`, `not_found`, `ambiguous` et `applied`.
  - Les issues de préparation sont `prepared`, `already`, `not_found` et `ambiguous`.
