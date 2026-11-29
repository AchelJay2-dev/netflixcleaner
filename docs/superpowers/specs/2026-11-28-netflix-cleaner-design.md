# NetflixCleaner : conception

## Intention

NetflixCleaner conserve les titres notés d’un pouce vers le bas dans une file locale par profil, puis prépare leur ajout aux restrictions de programmes. La refonte clarifie le nom public, l’import manuel de l’historique et la reprise d’une préparation interrompue. L’utilisateur garde la maîtrise des choix et de l’enregistrement chez Netflix.

## Objectifs

- Publier l’extension sous le nom NetflixCleaner, avec un logo SVG original représentant un écran et un clapet, en bleu nuit et cuivre, dans Firefox et le popup.
- Capturer les nouveaux pouces vers le bas indépendamment de l’état d’import historique et de la pause de préparation.
- Importer manuellement les notes du profil actif, du plus récent au plus ancien, après identification du profil.
- Réconcilier la file avec les restrictions que Netflix présente comme enregistrées.
- Permettre une préparation interrompue après cinq recherches consécutives sans proposition, puis une reprise explicite sans retraiter systématiquement les titres déjà examinés.

## Hors objectifs

- Automatiser la saisie du mot de passe, l’enregistrement des restrictions ou toute action de validation finale.
- Importer un historique sans action explicite de l’utilisateur.
- Déduire un profil à partir d’une source non vérifiée, ouvrir une page à partir de cette seule information ou choisir un résultat ambigu.
- Affirmer que l’ordre observé dans le DOM réel de Netflix est confirmé avant vérification manuelle.

## Invariants et compatibilité

- Le nom public devient `NetflixCleaner`. L’identifiant Gecko reste `neflixban@local` et le dossier projet ne change pas.
- La clé de file existante reste `nbQueue` et son format demeure version 1. La migration ne supprime ni ne réinitialise aucune entrée existante.
- L’état de pause et le curseur de reprise utilisent la clé séparée `nbBacklog`. Elle ne remplace ni ne migre les entrées de `nbQueue`.
- Les nouvelles notes d’un pouce vers le bas restent capturées même si la préparation de l’ancien stock est en pause. La déduplication reste fondée sur le couple `(profileId, netflixId)`.
- Aucune permission WebExtension nouvelle. Le popup communique avec le script de contenu uniquement par le mécanisme de messagerie d’extension déjà disponible.
- Toutes les écritures restent locales. Le code ne lit pas le mot de passe et ne clique jamais sur le bouton Enregistrer de Netflix.

## Fonctionnement retenu

### Identité visuelle

Un SVG original représente un écran et son clapet. La palette associe bleu nuit et cuivre. L’icône doit rester lisible dans les tailles d’icône Firefox et dans le popup ; le SVG ne charge aucune ressource externe. Les variantes requises et leurs dimensions seront fixées dans le plan à partir des usages du manifeste et de l’interface.

### Capture et file

Un nouveau clic sur le pouce vers le bas suit le flux normal de capture, que la préparation de l’ancien stock soit en pause ou non. Le retrait du pouce vers le bas, le changement vers un pouce vers le haut ou vers deux pouces vers le haut retire l’entrée de la file tant qu’elle n’est pas appliquée. Une nouvelle capture dont le couple `(profileId, netflixId)` existe déjà ne crée pas de doublon.

La pause ne concerne que le traitement de l’ancien stock importé ; elle ne bloque pas la capture des nouveaux pouces. Son état est persistant et modifié par une seule interface d’édition, la page des restrictions. Le popup peut communiquer une commande mais ne tient pas une copie éditable de cet état.

### Import manuel de l’historique

L’utilisateur ouvre manuellement son historique puis déclenche l’import depuis le bouton de cette page ; ce geste est distinct de l’ouverture d’une page par le bouton du popup. L’historique est traité du plus récent au plus ancien. Le test unitaire vérifie explicitement cet ordre sur des données fictives. Cet ordre est une exigence de traitement ; l’ordre réel du DOM Netflix reste à vérifier séparément et ne doit pas être présenté comme établi par les fixtures.

L’import cible le profil actif. L’identifiant n’est accepté que si la source est vérifiée par une lecture cohérente de la page. Une source faible ou un identifiant impossible à vérifier n’entraîne aucune ouverture automatique. Si le profil reste inconnu, l’interface demande un choix explicite avant d’écrire ; annulation ou absence de choix n’écrit rien.

Les entrées importées sont dédupliquées par profil et identifiant Netflix, sans remplacement des données de la file déjà présentes. Une nouvelle entrée ne modifie pas l’ordre relatif des autres entrées.

### Préparation, pagination et réconciliation

La préparation avance sur la page des restrictions du profil ciblé. La pagination expose deux états distincts : liste complète et liste incomplète. La réconciliation ne marque une entrée comme appliquée que lorsque Netflix présente explicitement la restriction dans une liste confirmée complète. Une liste incomplète ne permet pas de conclure à l’absence.

La sélection d’une proposition exige une correspondance unique et exacte. L’identifiant Netflix est prioritaire selon le contrat de rapprochement existant ; le titre sert de repli lorsque cet identifiant n’est pas disponible. Aucune confirmation par titre n’est demandée. La validation globale, par le bouton Enregistrer de Netflix, reste manuelle.

Chaque recherche est associée au titre et à la requête courants. Les résultats périmés d’une recherche précédente sont ignorés. Une erreur technique (champ disparu, rejet, expiration, état de page incohérent) n’est ni une réponse vide confirmée ni un `not_found`.

La règle des cinq recherches s’applique uniquement à l’ancien stock importé. Après cinq réponses vides confirmées consécutives, la préparation s’arrête et la pause persistante est activée. Une proposition, une réponse non vide ou une erreur technique rompt la séquence ; une erreur technique ne déclenche jamais la pause. Si Netflix ne fournit pas de signal fiable distinguant une réponse vide confirmée d’un délai d’attente, cette distinction est reportée à un test manuel dans Firefox ; aucune pause n’est déduite d’un timeout. La file conserve le point de reprise afin que la reprise explicite continue après le dernier titre examiné et ne relance pas mécaniquement les mêmes recherches. Une reprise est déclenchée depuis la page des restrictions, qui demeure l’unique éditeur de l’état de pause.

Les restrictions présentes dans une liste confirmée complète sont réconciliées avec la file sans doublon. La préparation ne clique jamais sur Enregistrer ; l’utilisateur vérifie puis valide globalement sur Netflix.

### Messagerie popup et script de contenu

Le bouton d’ouverture du popup demande explicitement au script de contenu, via l’API de messagerie disponible, d’ouvrir la page associée au profil vérifié. Ce flux est distinct du bouton d’import, que l’utilisateur clique dans l’historique déjà ouvert. Aucun nouveau droit n’est ajouté au manifeste. Le contenu valide l’onglet, la page, l’identité du profil et la provenance de l’identifiant avant d’agir. Une source faible ou un identifiant non vérifié n’ouvre aucune page par défaut et ne lance aucun import silencieux.

### Persistance et compatibilité des données

`nbQueue` v1 reste la source de vérité des entrées et conserve toutes les données existantes. L’état de pause et le curseur de reprise sont stockés dans la clé séparée `nbBacklog` ; ils ne remplacent ni ne réinitialisent aucune entrée de `nbQueue`. Des tests couvrent `nbQueue` v1 avec `nbBacklog` absent, valide ou mal formé.

La sérialisation existante ne protège que les opérations exécutées dans un même contexte. Les lectures-modifications-écritures entre onglets et popup peuvent se chevaucher ; les commandes doivent donc rester idempotentes, se dédupliquer par `(profileId, netflixId)` et relire l’état avant toute mise à jour. L’interface conseille d’effectuer les opérations l’une après l’autre.

## Critères d’acceptation

- Nom affiché NetflixCleaner, logo original en bleu nuit et cuivre visible dans Firefox et le popup.
- Identifiant Gecko, dossier et clé `nbQueue` v1 inchangés ; les données préexistantes sont préservées par les tests de migration.
- Capture active pendant la pause, sans doublon par profil et identifiant.
- Import déclenché manuellement, ordre le plus récent au plus ancien vérifié unitairement et profil inconnu soumis à un choix explicite.
- Aucune action d’ouverture ou d’écriture à partir d’un identifiant de profil non vérifié ou d’une source faible.
- Réconciliation positive uniquement sur une liste confirmée complète ; absence de proposition, résultats périmés et erreur technique produisent des résultats distincts.
- Cinquième recherche consécutive sans proposition : arrêt et pause persistante. Reprise explicite depuis les restrictions au prochain titre, sans retraiter systématiquement la même séquence.
- Aucune nouvelle permission ; mot de passe et Enregistrer restent hors du contrôle de l’extension.

## Vérifications réservées

- Confirmer sur une page Netflix réelle, sous contrôle manuel, le sens de pagination et l’ordre effectif des notes dans l’historique. Les fixtures ne constituent pas cette confirmation.
- Vérifier le comportement du formulaire de restrictions lorsqu’une liste est partiellement chargée et les indices DOM permettant d’attester son exhaustivité.
- Confirmer les tailles d’icônes Firefox nécessaires et le rendu SVG dans le popup.
- Tester les courses entre popup et onglets ; aucune garantie de verrouillage atomique inter-contextes n’est posée.

Les tests utilisent des pages et valeurs fictives. Les fixtures privées existantes ne doivent être ni lues pour ce mandat ni publiées.