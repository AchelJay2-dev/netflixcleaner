# NetflixCleaner

Vous souhaitez ne plus voir sur Netflix ce que vous n’aimez pas ? Il suffit de le filtrer avec le pouce vers le bas, puis de lancer le bannissement automatique de ces titres. Si vous avez déjà mis des pouces vers le bas sur votre profil, l’extension en récupère la liste et vous permet de les bannir définitivement. Un profil Netflix débarrassé de tout ce que vous n’aimez pas !

Techniquement, NetflixCleaner est une extension Firefox qui met en file locale les titres notés d’un pouce vers le bas, séparément pour chaque profil Netflix, puis les ajoute aux restrictions de programmes du profil. Le mot de passe demandé par Netflix reste saisi par l’utilisateur.

## Origine du projet

Ce projet m’a servi de terrain d’essai pour le vibecoding : le code a été écrit par des agents d’IA sous ma direction. Il m’a permis de m’entraîner à les piloter et d’affiner mon propre système d’orchestration, qui répartit le travail entre plusieurs modèles et soumet chaque modification à des tests automatisés et à une relecture indépendante.

## Utilisation

Dans Netflix, un clic sur le pouce vers le bas ajoute le titre à la file du profil actif. Le retrait de cette note ou son remplacement par un ou deux pouces vers le haut retire le titre de la file s’il n’est pas encore appliqué. Pour récupérer les notes antérieures, ouvrez l’historique d’évaluations du profil et cliquez sur "*Importer mes pouces vers le bas*" : l’import s’arrête aux titres déjà importés, tandis que "*Import complet*" relit tout l’historique. Si l’identifiant du profil ne peut pas être lu dans l’URL, l’extension demande de le choisir parmi ceux déjà présents dans la file. Si le profil de l’URL et celui du menu ne concordent pas, l’import s’arrête sans rien écrire.

Ouvrez les restrictions du profil depuis le menu de l’extension et saisissez votre mot de passe si Netflix le demande. L’extension ouvre l’onglet "*Restrictions en matière de programmes*". Cliquez sur "*Préparer*" : l’extension recherche chaque titre et clique sur la proposition correspondante, et Netflix enregistre la restriction à chaque clic. À la fin, l’extension relit la liste des restrictions et range les titres trouvés dans "*Déjà bannis*" ; un titre introuvable y est rangé aussi, car Netflix ne propose plus un titre déjà restreint ou retiré du catalogue. Après 5 recherches sans résultat de suite sur l’ancien stock (titres importés ou issus d’une source autre que la capture), la préparation met cet ancien stock en pause pour le profil ; la reprise se fait depuis le bandeau des restrictions.

L’extension ne lit ni ne saisit le mot de passe et ne clique jamais sur un bouton de retrait. Faites les opérations l’une après l’autre : les écritures sont sérialisées au sein d’un même contexte, mais deux opérations simultanées, par exemple dans un onglet et dans le menu, peuvent lire la même version de la file et l’une peut écraser la modification de l’autre.

## Installation temporaire

Pour produire l’archive XPI, lancez cette commande avec Node.js, sans dépendance à installer :

```sh
node tools/build-xpi.js
```

Le fichier produit est `dist/netflixcleaner.xpi`. Pour un essai dans Firefox 128 ou plus récent, ouvrez `about:debugging#/runtime/this-firefox` et choisissez "*Charger un module complémentaire temporaire…*". Sélectionnez l’archive ou chargez directement `manifest.json` à la racine du projet, sans construire l’archive.

Firefox accepte les extensions temporaires non signées dans ce mode de développement. Une installation permanente exige une signature Mozilla ; l’archive produite par cette commande n’est pas signée.

## Conservation des données

La file est stockée dans `browser.storage.local`, sous la clé `nbQueue`. Chaque entrée conserve le titre et son identifiant Netflix, l’identifiant du profil et son nom s’il est connu, la date de capture ou d’import, la source et le statut. Quand l’extension retrouve le titre dans les restrictions du profil, elle le marque comme appliqué et enregistre la date de ce constat. Les entrées appliquées restent dans le stockage local, sans expiration ni bouton de purge. L’extension n’envoie pas la file de stockage à un service tiers.

L’identifiant interne `neflixban@local` est conservé : il rattache le stockage local de l’extension, et le changer effacerait la file déjà enregistrée.

Les tests e2e utilisent des fixtures locales. Elles peuvent contenir des données privées et ne doivent pas être publiées. Les tests ne valident pas le comportement sur une session Netflix réelle ; l’interface peut changer et faire échouer les sélecteurs ou la correspondance des titres.

## Tests

Tests unitaires avec Node.js :

```sh
node --test "tests/unit/*.test.js"
```

Les tests de bout en bout utilisent des installations locales de Playwright et de Chromium. `NB_PLAYWRIGHT` désigne le répertoire du paquet Playwright et `NB_CHROMIUM` l’exécutable Chromium. Une fois ces variables définies, la commande est `node --test "tests/e2e/*.e2e.js"`.
