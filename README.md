# Hôtel Solenne

Gestion hôtelière (clients, chambres, réservations, rapport d'occupation) avec un assistant qui répond à des questions en français grâce à un LLM local.

## Prérequis

- Node.js 24.10 ou plus récent
- [Ollama](https://ollama.com) démarré, avec le modèle `qwen3:4b`

## Commandes

| Commande | Effet |
|---|---|
| `npm install` | Installe les dépendances |
| `npm start` | Démarre l'application avec vos données (`data/hotel.db`) |
| `npm run demo` | Démarre l'application avec un an de données fictives (`data/demo.db`). `npm run demo -- --reset` les régénère à la date du jour |
| `npm run admin -- adresse@example.com` | Donne le rôle administrateur à un compte existant de `data/hotel.db` |
| `npm test` | Tests automatisés (droits d'accès, sécurité, API, dates), sans Ollama |
| `npm run eval:llm` | Mesure la qualité du vrai modèle et réécrit [le rapport de validation](docs/VALIDATION_TEXT_TO_SQL.md) |

L'application est sur http://localhost:3000. Variables facultatives : `PORT`, `HOTEL_DB`, `OLLAMA_URL`, `OLLAMA_MODEL`.

## Comptes et droits

| | Client | Administrateur |
|---|---|---|
| Création | Page d'inscription | `npm run admin`, sur un compte déjà inscrit |
| Chambres | Chambres libres sur les dates choisies | Toutes, avec modification |
| Réservations | Les siennes : demander un séjour, annuler une demande en attente (3 au maximum) | Toutes |
| Clients, tableau de bord, rapport, assistant IA | Aucun accès | Accès complet |

- Une demande de client reste « En attente » jusqu'à ce qu'un administrateur la confirme.
- Les droits sont vérifiés par le serveur à chaque requête.
- L'adresse e-mail n'est pas vérifiée. Une personne dont l'e-mail figure déjà dans une fiche client ne peut donc pas s'inscrire elle-même : elle verrait sinon des séjours sans prouver son identité.
- La démonstration contient un administrateur fictif : `admin@example.com`, mot de passe `demo-admin`. Il n'existe pas dans `data/hotel.db`.

## Base de données

SQLite, schéma dans [database/schema.sql](database/schema.sql), créé ou complété à chaque démarrage sans perte de données.

| Objet | Rôle |
|---|---|
| `clients`, `chambres`, `reservations`, `users` | Données de l'application |
| `photos_chambres` | Photo de chaque chambre, ajoutée depuis sa fiche. Sans photo, une photo d'illustration du type de chambre est affichée ([auteurs et licences](docs/CREDITS_PHOTOS.md)) |
| `questions_ia` | Journal des questions posées à l'assistant : requête, issue, durée |
| `ia_chambres`, `ia_reservations`, `ia_nuits_vendues` | Vues en lecture, seules visibles par le LLM |

## Assistant IA (bonus, option B : Text-to-SQL)

1. Les périodes (« ce mois-ci », « demain ») sont converties en dates par le code.
2. `qwen3:4b` traduit la question en une requête SQL, ou la refuse.
3. La requête est contrôlée, puis exécutée. En cas d'erreur, le modèle a droit à un second essai.
4. L'application affiche le résultat et la requête exécutée.

Le modèle reçoit la question et la description des vues, jamais les données. Rien ne quitte l'ordinateur.

| Mesure demandée | Réalisation |
|---|---|
| Connexion en lecture seule | Connexion `readOnly` et `query_only`, dans un processus séparé |
| SELECT uniquement, commandes d'écriture bloquées | Analyse de la requête dans [garde.js](server/assistant/garde.js) |
| Liste blanche des tables | Dans `garde.js`, puis colonne par colonne par SQLite dans [executeur-sql.js](server/assistant/executeur-sql.js) |
| Nombre de lignes limité | 100 lignes, durée maximale de 5 secondes |
| Validation sur des résultats connus | [Rapport de validation](docs/VALIDATION_TEXT_TO_SQL.md) |
