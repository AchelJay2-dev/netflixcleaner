# CLAUDE.md

Extension Firefox MV3 NetflixCleaner (ex-NeflixBan) : capture des pouces vers le bas, import de l'historique d'évaluations, préparation des "Restrictions en matière de programmes". L'utilisateur saisit lui-même le mot de passe et clique lui-même sur Enregistrer. Dépôt public GitHub, licence MIT ; seul l'utilisateur pousse.

## Commandes

- Unitaires : `node --test "tests/unit/*.test.js"`
- E2E (Chromium) : `NB_PLAYWRIGHT=... NB_CHROMIUM=... node --test "tests/e2e/*.e2e.js"` ; chemins dans la mémoire `neflixban-tests`. Passer le dossier seul échoue sous Node 24.
- XPI : `node tools/build-xpi.js` produit `dist/netflixcleaner.xpi` (liste blanche de fichiers).
- Graphe : `graphify-out/` ; mise à jour sans LLM par `C:/Users/Administrateur/AppData/Roaming/uv/tools/graphifyy/Scripts/python.exe -m graphify update .` puis `cluster-only . --no-label --no-viz`. Exclusions dans `.graphifyignore`.
- Aucun `npm install`, aucun accès réseau.

## Invariants

- Gecko ID `neflixban@local` et clé `nbQueue` v1 inchangés : l'ID rattache `storage.local`, le changer effacerait la file.
- `nbQueue` : `{version:1, entries:[{netflixId,title,profileId,profileName,ratedAt,source,status,appliedAt?}]}` ; `nbBacklog` : `{version:1, profiles:{[id]:{paused,examinedIds}}}`. Une version inconnue est rejetée, jamais écrasée.
- Permissions limitées à `storage` et `https://www.netflix.com/*` ; n'en ajouter aucune.

## Règles de code

- Chaque fichier de `src/` dans une IIFE `'use strict'`, export par `module.exports`, sinon `globalThis.NB.<nom>`.
- Aucun `innerHTML` ; écouteurs d'interface gardés par `event.isTrusted`.
- `runtime.onMessage` renvoie une Promise (Firefox ignore un objet brut) et vérifie `sender.id === browser.runtime.id`.
- Le code ne clique jamais sur Enregistrer ni sur un bouton de retrait et ne touche jamais au champ du mot de passe.
- Modifier un module existant en greffant : ne retirer ni API ni test.

## Confidentialité

`fixtures/` et `_sauvegardes/` contiennent des données personnelles : hors git, hors graphe, ne quittent pas la machine. Aucun titre ni identifiant réel dans `tests/`.

## Suivi

Registre des lots et décisions : `.superpowers/sdd/progress.md`. Plan et spécification : `docs/superpowers/`.
