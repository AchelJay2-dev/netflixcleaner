# NetflixCleaner : plan d’implémentation

> Plan documentaire uniquement. Aucun changement de code n’est inclus dans ce mandat. Chaque lot commence par des tests qui échouent, reçoit une correction minimale, puis passe les validations locales indiquées avant le lot suivant.

**But :** faire évoluer NeflixBan vers NetflixCleaner, avec import historique ordonné, reprise contrôlée de la préparation, réconciliation fiable et identité visuelle cohérente.

**Spécification :** `docs/superpowers/specs/2026-11-28-netflix-cleaner-design.md`

## Contraintes communes

- Seuls les fichiers listés dans chaque lot peuvent être modifiés.
- Conserver le Gecko ID `neflixban@local`, le dossier projet, la clé `nbQueue` et la compatibilité des entrées version 1. Aucune perte ni réinitialisation des données.
- Ne pas ajouter de permission WebExtension. Utiliser uniquement la messagerie entre popup et script de contenu déjà disponible.
- Aucun accès réseau, aucune installation de dépendance, aucune commande Git, aucune sauvegarde ni affichage public.
- Ne pas lire les fixtures privées. Tests e2e sur pages fictives séparées, sans donnée personnelle.
- Aucun accès au mot de passe, aucun clic sur Enregistrer, aucune sélection automatique ambiguë.
- Pour chaque lot : ajouter ou modifier les tests d’abord, constater leur échec, corriger, puis relancer tests unitaires et e2e pertinents. Terminer par les deux suites locales.
- Avant l’implémentation, recommander un point de sauvegarde local à l’utilisateur sans le déclencher.

## Décisions à arrêter avant le code

1. Définir la règle exacte de progression : le curseur avance après une réponse exploitable ; une erreur technique laisse le titre reprenable et ne compte pas parmi les cinq réponses vides confirmées.
2. Définir un identifiant de requête ou une comparaison équivalente afin de rejeter les propositions périmées.
3. Identifier un indicateur vérifiable de fin de pagination des restrictions. En son absence, la liste est incomplète et aucune absence ne peut être conclue.
4. Définir le contrat du message popup → contenu : action autorisée, onglet Netflix admissible, profil vérifié et réponse d’erreur. L’identifiant non vérifié ou source faible ne déclenche aucune ouverture par défaut.
5. Fixer les tailles d’icônes Firefox après lecture du manifeste, sans modifier le Gecko ID.
6. Le stockage de la pause et du curseur est figé dans la clé séparée `nbBacklog`. Tester compatibilité avec `nbQueue` v1 sans effacement ni remplacement.

## Lot 1 : identité publique et icônes

**Fichiers autorisés :** `manifest.json`, `popup/**`, `icons/**`, tests statiques associés.

- Test d’abord : nom public `NetflixCleaner`, présence des fichiers SVG attendus, absence de ressources distantes, maintien du Gecko ID et des permissions.
- Créer le logo SVG écran/clapet, bleu nuit/cuivre ; décliner les tailles requises par Firefox et le popup, sans duplication inutile si un SVG unique suffit.
- Mettre à jour nom, titres accessibles et références aux icônes dans le manifeste et le popup.
- Valider statiquement les tailles/références, puis lancer les tests unitaires statiques.

## Lot 2 : stockage compatible, pause et reprise

**Fichiers autorisés :** `src/lib/storage.js`, `src/lib/queue.js`, module minimal de préparation si nécessaire, tests unitaires correspondants.

- Test d’abord : lecture de `nbQueue` v1 préexistante inchangée, état de pause absent traité comme actif, stockage dans `nbBacklog` sans écraser la file, reprise après cinq réponses vides confirmées.
- Persister pause et curseur dans la clé séparée `nbBacklog`, sans mutation destructive de `nbQueue`. Dédupliquer par `(profileId, netflixId)`.
- Couvrir les états absent, valide et mal formé ; erreur de stockage ne doit ni effacer la file ni masquer une entrée.
- Ajouter un test de réentrance de préparation : deux demandes simultanées ne lancent pas deux boucles pour le même profil.
- Validation : tests unitaires storage, queue et préparation.

## Lot 3 : boucle de recherche, résultats périmés et pagination

**Fichiers autorisés :** module de préparation, `src/dom/selectors.js`, script de restrictions et tests unitaires/e2e concernés.

- Test d’abord : cinq réponses vides confirmées consécutives de l’ancien stock arrêtent la boucle, activent la pause et gardent un curseur après le dernier titre examiné ; reprise ne retraite pas les mêmes titres. Les nouvelles captures restent traitées même en pause.
- Tester qu’une erreur technique, un timeout non qualifié ou une liste incomplète ne comptent pas comme absence et ne déclenchent pas la pause ni `not_found`. Si Netflix ne fournit pas de signal fiable de réponse vide, réserver cette distinction au test Firefox et ne pas déduire une pause de l’erreur.
- Tester qu’une proposition appartenant à une requête antérieure est ignorée, même si elle correspond au titre précédent.
- Tester réconciliation positive sur liste complète uniquement ; liste incomplète conserve les entrées comme non confirmées.
- Implémenter un état explicite complet/incomplet issu d’un indicateur DOM vérifié. Si aucun indicateur fiable n’existe, laisser la pagination indéterminée et bloquer les conclusions d’absence.
- Aucun dialogue de confirmation par titre : exiger une correspondance exacte et unique, avec identifiant Netflix prioritaire selon le contrat existant ; l’utilisateur garde la validation globale Enregistrer.
- Validation : tests unitaires de boucle et e2e locaux sur pages fictives.

## Lot 4 : import manuel et ordre historique

**Fichiers autorisés :** `src/content/import.js`, `src/lib/queue.js`, `src/dom/selectors.js`, tests associés.

- Test d’abord : clic manuel sur le bouton d’import dans l’historique déjà ouvert ; titres traités du plus récent au plus ancien ; déduplication par profil et identifiant ; ordre vérifié sur données fictives. Ce geste reste distinct du bouton popup qui ouvre la page du profil.
- L’ordre de traitement ne doit pas être présenté comme ordre confirmé du DOM réel. Aucune lecture de fixture privée ; une vérification ultérieure sur Netflix réel reste manuelle.
- Si profil actif identifié par une source faible ou discordante, interrompre l’import sans ouvrir de page et sans écrire. Si identité inconnue, demander un choix explicite ; annulation ne modifie rien.
- Maintenir les notes capturées en parallèle de l’import ; les doublons existants ne sont pas remplacés.
- Validation : tests unitaires de tri et déduplication, tests e2e avec page synthétique et profils fictifs.

## Lot 5 : messagerie popup vers contenu

**Fichiers autorisés :** popup, script de contenu / routeur, manifest seulement si les tests démontrent que les permissions restent identiques, tests associés.

- Test d’abord : commande connue transmise au seul onglet admissible ; profil vérifié ; erreur ou source faible n’ouvre aucune page par défaut.
- Implémenter un message d’extension minimal, typé par action, avec validation du contexte et réponse explicite. Ne pas créer un second éditeur d’état de pause dans le popup.
- Vérifier que `permissions` et `host_permissions` n’augmentent pas.
- Ajouter tests de message inconnu, réponse absente, profil non vérifié et double demande. Le bouton popup ouvre la page du profil vérifié ; l’import ne démarre qu’au clic distinct dans l’historique déjà ouvert.
- Validation : tests unitaires de routeur et e2e popup/contenu sur pages locales.

## Lot 6 : intégration et vérification finale

**Fichiers autorisés :** fichiers des lots précédents uniquement, tests associés et documentation projet si mandat séparé.

- Exécuter toutes les suites unitaires Node et e2e Playwright/Chromium locales, sans installer de dépendance ni lancer de service distant.
- Vérifier Gecko ID, clé `nbQueue` v1, permissions, absence de code de mot de passe et d’action Enregistrer.
- Confirmer que la capture fonctionne pendant la pause et qu’une double action popup/onglet ne crée pas de doublon.
- Consigner les limites : suites e2e fictives ne prouvent pas le fonctionnement sur Netflix réel ; ordre réel de l’historique, pagination complète, sélecteurs et rendu des icônes restent à vérifier manuellement.
- Signaler toute validation non réalisable hors ligne. Ne pas produire ni afficher publiquement d’archive dans le cadre du présent plan.
