# NetflixBanner : conception

## Intention

Sur Netflix, dans Firefox, un pouce vers le bas n'empêche pas le titre de revenir dans le catalogue. Pour qu'il disparaisse vraiment du profil, y compris sur la télévision, l'utilisateur doit relever ses pouces vers le bas dans l'historique d'évaluations puis les recopier un à un dans les restrictions de programmes du contrôle parental. L'extension NetflixBanner supprime cette recopie manuelle.

## Objectifs

- Mémoriser chaque titre noté d'un pouce vers le bas dans l'interface de Netflix, sans doublon.
- Importer les pouces vers le bas donnés avant l'installation, depuis l'historique d'évaluations du profil.
- Ajouter en une fois tous les titres en attente aux restrictions de programmes du profil, l'utilisateur gardant la validation finale.

## Hors objectifs

- Masquer des vignettes dans Firefox : le blocage passe par le contrôle parental de Netflix.
- Appliquer des restrictions à un profil autre que celui sur lequel le pouce vers le bas a été donné.
- Fonctionner dans Chrome ou sur mobile.

## Écueils à éviter

- Lire, stocker ou transmettre le mot de passe Netflix. Sa saisie reste sur la page de Netflix.
- Écraser ou retirer une restriction existante.
- Enregistrer le formulaire à la place de l'utilisateur.
- Choisir au hasard entre plusieurs résultats quand un titre est ambigu.
- Envoyer des données à un service tiers : tout reste dans le stockage local de Firefox.

## Contraintes

- Extension WebExtension pour Firefox (Manifest V3), installée d'abord comme module temporaire via `about:debugging`.
- Code sans dépendance externe, commentaires en français, identifiants en anglais.
- L'interface de Netflix change sans préavis : les sélecteurs DOM sont regroupés dans un seul module pour être corrigés facilement.
- Développement et tests hors ligne sur des pages Netflix enregistrées par l'utilisateur ; aucun accès automatisé au compte réel.

## Approches envisagées

1. Masquage local dans Firefox : simple et sans mot de passe, mais le titre reste visible sur la télévision. Écartée par l'utilisateur.
2. Ajout entièrement automatique aux restrictions : impossible sans contourner la confirmation du mot de passe exigée par Netflix. Écartée.
3. File d'attente locale puis ajout préparé sur la page des restrictions, enregistré par l'utilisateur. Retenue : l'utilisateur la valide le 28-11-2026.

## Fonctionnement retenu

### Capture dans le catalogue

Un script de contenu actif sur `netflix.com` détecte le clic sur le pouce vers le bas d'un titre, dans la fiche détaillée ou au survol d'une vignette, puis ajoute à la file son identifiant Netflix, son titre affiché et la date. Retirer le pouce vers le bas retire le titre de la file tant qu'il n'a pas été appliqué. Un pouce vers le haut ou deux pouces vers le haut retirent aussi le titre de la file. Pour l'import, la date enregistrée est celle de l'import.

### Profil ciblé

Le compte compte plusieurs profils. Lors de la capture et de l'import, l'extension relève le profil actif (nom et identifiant Netflix) et l'associe à chaque titre de la file. Le menu ouvre la page des restrictions de ce profil. Sur cette page, « Préparer les ajouts » ne traite que les titres de ce profil et n'agit que sur sa section, sans toucher aux autres profils.

### Import des évaluations passées

Sur la page d'historique d'évaluations du profil (Compte, profil, Activité de visionnage, Évaluations), l'extension affiche un bouton « Importer mes pouces vers le bas ». Il charge si nécessaire toute la liste, puis ajoute à la file les titres notés d'un pouce vers le bas qui n'y figurent pas.

### Application aux restrictions

Le menu de l'extension indique le nombre de titres en attente et ouvre la page des restrictions du profil. Si Netflix demande le mot de passe, l'utilisateur le saisit sur Netflix. Sur la page des restrictions, un bouton « Préparer les ajouts » recherche chaque titre dans le champ de restriction de Netflix et le sélectionne quand un seul résultat correspond exactement. L'extension affiche ensuite le bilan : titres préparés, déjà présents, introuvables ou ambigus. L'utilisateur vérifie puis clique sur le bouton d'enregistrement de Netflix.

### État de la file

Un titre passe à l'état « appliqué » quand il apparaît dans la liste des restrictions enregistrées, constaté au chargement suivant de la page. Jusque-là, il reste en attente. Les titres introuvables ou ambigus restent visibles dans le menu avec leur motif et peuvent être retirés de la file à la main.

Quitter la page des restrictions sans enregistrer ne change rien : les titres restent en attente et sont proposés de nouveau à la visite suivante, car « Préparer les ajouts » repart toujours de la file.

## Points à vérifier dans Firefox

- Saisie dans Netflix, confirmée par l'utilisateur : un titre à la fois, tapé dans le champ de recherche de programmes, puis clic sur la proposition identique. L'extension reproduit cette boucle pour chaque titre : saisie, attente des propositions, clic sur la proposition dont le titre correspond exactement, passage au suivant.
- Confirmé par l'utilisateur : le formulaire accepte plusieurs ajouts avant un seul enregistrement (champ vidé puis titre suivant). L'extension vide donc le champ entre deux titres et l'utilisateur n'enregistre qu'une fois.
- Les éléments DOM du bouton pouce vers le bas, de l'historique d'évaluations et du champ de restriction, relevés sur des pages enregistrées par l'utilisateur.
- Le développement commence par l'enregistrement de ces pages depuis le Firefox de l'utilisateur ; aucun sélecteur n'est écrit avant.

## Laissé au constructeur

Structure des fichiers, format exact de la file dans `browser.storage.local`, présentation du menu et du bilan, stratégie de tests sur les pages enregistrées.
