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
| `npm test` | Tests automatisés (sécurité, API, dates), sans Ollama |
| `npm run eval:llm` | Mesure la qualité du vrai modèle et réécrit [le rapport de validation](docs/VALIDATION_TEXT_TO_SQL.md) |

L'application est sur http://localhost:3000. Variables facultatives : `PORT`, `HOTEL_DB`, `OLLAMA_URL`, `OLLAMA_MODEL`.

## Base de données

SQLite, schéma dans [database/schema.sql](database/schema.sql), créé ou complété à chaque démarrage sans perte de données.

| Objet | Rôle |
|---|---|
| `clients`, `chambres`, `reservations`, `users` | Données de l'application |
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
