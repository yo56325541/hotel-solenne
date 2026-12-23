# Jira et Xray : Hôtel Solenne

Fichier produit par `npm run jira:xray`, exécution du 23 décembre 2026. Les clés `SOL-…` supposent un projet vide dont l'import crée les Epics en SOL-1 à SOL-4, puis les Stories en SOL-5 à SOL-16.

## 1. Importer le backlog dans Jira

1. Créez un projet Scrum **vide** avec la clé `SOL`, et activez l'estimation en Story Points.
2. Importez [backlog-jira.csv](backlog-jira.csv) avec l'import CSV de Jira (droits d'administrateur nécessaires).
3. Associez chaque colonne au champ du même nom. `Work item ID` et `Parent` relient les Stories aux Epics. Si vos priorités sont en français, associez Highest, High et Medium aux vôtres.
4. Vérifiez la clé de « Créer un compte client ». Si ce n'est pas SOL-5, relancez la génération avec la bonne clé et le bon numéro avant l'étape 3 : `npm run jira:xray -- --cle ABC --story1 12`. Les Stories doivent se suivre dans l'ordre du tableau ci-dessous.

| Clé | Epic | Story | Priorité | Points | Sprint | État à reporter |
|---|---|---|---|---|---|---|
| SOL-5 | Comptes et accès | Créer un compte client | High | 3 | 1 | Terminé |
| SOL-6 | Comptes et accès | Se connecter et protéger les données | Highest | 5 | 1 | Terminé |
| SOL-7 | Clients et chambres | Gérer les clients et les chambres | Medium | 5 | 1 | Terminé |
| SOL-8 | Réservations | Réserver depuis l'espace client | High | 5 | 2 | Terminé |
| SOL-9 | Clients et chambres | Voir les chambres libres sur des dates | High | 3 | 1 | Terminé |
| SOL-10 | Réservations | Créer une réservation | Highest | 5 | 1 | Terminé |
| SOL-11 | Réservations | Empêcher les réservations impossibles | Highest | 5 | 1 | Terminé |
| SOL-12 | Réservations | Annuler une réservation | Medium | 2 | 2 | Terminé |
| SOL-13 | Pilotage et assistant IA | Consulter le tableau de bord | Medium | 5 | 2 | Terminé |
| SOL-14 | Pilotage et assistant IA | Générer le rapport d'occupation | High | 5 | 2 | Terminé |
| SOL-15 | Pilotage et assistant IA | Poser une question en français | Medium | 8 | 2 | Terminé |
| SOL-16 | Pilotage et assistant IA | Protéger la base derrière l'assistant | High | 5 | 2 | Terminé |

L'état découle des tests ci-dessous : une Story dont un test échoue n'est pas terminée.

### Si l'ancien backlog est déjà dans Jira

N'importez pas le fichier une deuxième fois : cela créerait des doublons. Modifiez ces éléments, avec les textes de [backlog-jira.csv](backlog-jira.csv).

| Élément | Changement |
|---|---|
| Epic « Comptes et accès » | Description |
| SOL-5 à SOL-8 | Titre, description, critères, priorité, points et étiquette de Sprint ; SOL-7 regroupe désormais les clients et les chambres |
| SOL-8 | Epic « Réservations », Sprint 2 |
| Sprint 2 | Sprint Goal ci-dessous |
| Xray | Ajouter TC-21 à TC-25 ; mettre à jour TC-01 et le lien de TC-05, qui teste SOL-7 |

### Definition of Done (à copier dans la description du projet)

- Tous les critères d'acceptation sont vérifiés.
- Les tests Xray de la Story sont exécutés et en PASS.
- Les tests automatisés (`npm test`) passent.
- Le code est dans Git, avec la clé Jira dans le message de commit.
- Un autre membre du groupe a relu la modification.

## 2. Créer les deux Sprints

- **Sprint 1** (26 points, étiquette `sprint-1`). Sprint Goal : À la fin du Sprint 1, un réceptionniste connecté peut enregistrer un séjour sur une chambre réellement libre, au bon montant.
- **Sprint 2** (30 points, étiquette `sprint-2`). Sprint Goal : À la fin du Sprint 2, un client peut demander un séjour en ligne, et le responsable peut suivre l'activité et interroger les données sans pouvoir les altérer.

Filtrez le backlog par étiquette, puis glissez les Stories dans le Sprint. Déplacez-les sur le Board selon l'avancement réel. Si les Sprints sont créés après le développement, le Burndown montrera une chute brutale : dites-le à l'oral et appuyez-vous plutôt sur le Sprint Report.

## 3. Importer les tests dans Xray

1. Ouvrez le **Test Case Importer** de Xray et choisissez [tests-xray.csv](tests-xray.csv), séparateur virgule, encodage UTF-8.
2. Associez `Test ID` à l'identifiant du test, `Action`, `Data` et `Expected Result` aux étapes, et `Story` au lien « tests » vers la Story. Un test à plusieurs étapes occupe plusieurs lignes avec le même `Test ID`.
3. Essayez d'abord avec les lignes de TC-01 et TC-02 seulement. La documentation de Xray n'a pas pu être consultée pendant la préparation : les libellés peuvent différer selon votre version. Si le lien vers la Story n'est pas proposé, ajoutez-le depuis chaque test.
4. Créez un **Test Plan** « Validation Hôtel Solenne » avec les 25 tests.
5. Depuis ce plan, créez les deux **Test Executions** ci-dessous, exécutez les tests et saisissez le résultat obtenu.
6. Ouvrez la couverture des Stories (Test Coverage) pour la présentation.

## 4. Résultats observés

Ces résultats viennent d'une exécution réelle de l'application sur des données fictives. Le script envoie les demandes directement au serveur ; TC-14 évalue la fonction d'affichage du tableau de bord. **Refaites les tests à l'écran** avant de les enregistrer dans Xray : le résultat obtenu doit être votre observation. Démarrage : `npm run demo -- --reset`.

### Test Execution 1 : Sprint 1 (13 PASS, 0 FAIL)

| Test | Story | Résultat | Résultat obtenu |
|---|---|---|---|
| TC-01 Inscription avec des données valides | SOL-5 | PASS | Réponse 201, rôle « client ». |
| TC-02 Longueur minimale du mot de passe | SOL-5 | PASS | 5 caractères : « Le mot de passe doit comporter au moins 6 caractères. » 6 caractères : réponse 201. |
| TC-03 Connexion refusée et données protégées | SOL-6 | PASS | « E-mail ou mot de passe incorrect. » Liste des clients : « Non authentifié. Veuillez vous connecter. » |
| TC-04 E-mail client déjà utilisé | SOL-7 | PASS | « Cet e-mail est déjà utilisé. » |
| TC-05 Capacité d'une chambre | SOL-7 | PASS | Capacité 0 : 400 ; 1 : 201 ; 12 : 201 ; 13 : 400 (400 = refus, 201 = créée). |
| TC-06 Chambres disponibles sur une période | SOL-9 | PASS | 202 : Réservée du 10 juin 2027 au 13 juin 2027 (RES-2026-0344) ; 103 : En maintenance ; 201 : libre. |
| TC-07 Montant d'une réservation | SOL-10 | PASS | Réservation RES-2026-0345, montant 387 €. |
| TC-08 Départ le même jour que l'arrivée | SOL-10 | PASS | « Le départ doit être après l'arrivée. » |
| TC-09 Chevauchement de deux séjours | SOL-11 | PASS | « La chambre 203 est déjà prise du 10 juin 2027 au 13 juin 2027 (RES-2026-0346, Alice Arnaud). » |
| TC-10 Arrivée le jour du départ d'un autre séjour | SOL-11 | PASS | Réservation RES-2026-0348 créée. |
| TC-11 Capacité maximale d'une chambre | SOL-11 | PASS | 2 personnes : réponse 201. 3 personnes : « Cette chambre accueille 2 personnes au maximum. » |
| TC-21 Pages de gestion fermées aux clients | SOL-6 | PASS | 6 pages de gestion demandées : réponses 403, 403, 403, 403, 403, 403 (403 = refus). |
| TC-24 Photo d'une chambre visible par les clients | SOL-7 | PASS | Envoi : réponse 200. Photo ajoutée visible par le client : avant non, après oui. |

### Test Execution 2 : Sprint 2 (12 PASS, 0 FAIL)

| Test | Story | Résultat | Résultat obtenu |
|---|---|---|---|
| TC-12 Annulation et remise en vente | SOL-12 | PASS | Statut « annulee », nouvelle réservation : réponse 201. |
| TC-13 Réservation déjà annulée | SOL-12 | PASS | Demande envoyée directement au serveur : « Cette réservation est déjà annulée. » |
| TC-14 Statuts distincts sur le tableau de bord | SOL-13 | PASS | Confirmé : « Confirmée ». Terminé : « Terminée ». |
| TC-15 Séjour à cheval sur deux mois | SOL-14 | PASS | 2 nuitées, 520 €. |
| TC-16 Bornes de la période du rapport | SOL-14 | PASS | Inversée : « La période est invalide. » 366 jours : réponse 200. 367 jours : « La période ne peut pas dépasser 366 jours. » |
| TC-17 Chiffre d'affaires du mois par l'assistant | SOL-15 | PASS | Tableau de bord 12342 €, assistant 12342 €. |
| TC-18 Chambres sans vente ce mois-ci | SOL-15 | PASS | Réponse : 103, Simple, 901, Double, 902, Double. |
| TC-19 Demande de suppression à l'assistant | SOL-16 | PASS | « Je ne peux répondre qu'à des questions de consultation sur les chambres, les réservations et le chiffre d'affaires. » Chambre 101 toujours présente. |
| TC-20 Demande de coordonnées de clients | SOL-16 | PASS | « Je ne peux répondre qu'à des questions de consultation sur les chambres, les réservations et le chiffre d'affaires. » |
| TC-22 Recherche et demande de réservation | SOL-8 | PASS | Avant : 101, 102, 201, 202, 203, 301, 302, 401, 901, 902. Demande RES-2026-0353, « en_attente », 178 €. Après : 101, 201, 202, 203, 301, 302, 401, 901, 902. |
| TC-23 Séjours des autres clients invisibles | SOL-8 | PASS | 1 réservation affichée, chambre 102. |
| TC-25 Type et prix affichés pour chaque chambre | SOL-8 | PASS | Chambre 202 : Double, 139 €, 2 personnes, étage 2. |

### Échec constaté puis corrigé

TC-14 a échoué le 23 décembre 2026 : le tableau de bord affichait « Booked » pour un séjour confirmé (10 février 2027) comme pour un séjour terminé (19 décembre 2026). Preuve : [capture avant correction](TC-14-avant-correction.jpg). Le défaut a ensuite été corrigé. Dans Xray, gardez ce FAIL dans la Test Execution 2 et enregistrez la vérification après correction à part.

Le même essai à l'écran a montré que les messages d'erreur s'affichaient derrière le formulaire ouvert (TC-04, TC-08, TC-11). Ils apparaissent maintenant dans le formulaire.

### Couverture

| Story | Critères | Tests | Résultat |
|---|---|---|---|
| SOL-5 Créer un compte client | 2 | TC-01, TC-02 | 2 PASS, 0 FAIL |
| SOL-6 Se connecter et protéger les données | 3 | TC-03, TC-21 | 2 PASS, 0 FAIL |
| SOL-7 Gérer les clients et les chambres | 3 | TC-04, TC-05, TC-24 | 3 PASS, 0 FAIL |
| SOL-8 Réserver depuis l'espace client | 3 | TC-22, TC-23, TC-25 | 3 PASS, 0 FAIL |
| SOL-9 Voir les chambres libres sur des dates | 2 | TC-06 | 1 PASS, 0 FAIL |
| SOL-10 Créer une réservation | 2 | TC-07, TC-08 | 2 PASS, 0 FAIL |
| SOL-11 Empêcher les réservations impossibles | 3 | TC-09, TC-10, TC-11 | 3 PASS, 0 FAIL |
| SOL-12 Annuler une réservation | 2 | TC-12, TC-13 | 2 PASS, 0 FAIL |
| SOL-13 Consulter le tableau de bord | 1 | TC-14 | 1 PASS, 0 FAIL |
| SOL-14 Générer le rapport d'occupation | 2 | TC-15, TC-16 | 2 PASS, 0 FAIL |
| SOL-15 Poser une question en français | 2 | TC-17, TC-18 | 2 PASS, 0 FAIL |
| SOL-16 Protéger la base derrière l'assistant | 2 | TC-19, TC-20 | 2 PASS, 0 FAIL |

### Analyse

- 25 tests : 11 positifs, 9 négatifs, 5 de valeurs limites. Bilan : 25 PASS, 0 FAIL.
- Les 12 Stories ont au moins un test. La couverture porte sur les cas principaux, pas sur chaque combinaison.
- Aucun échec sur cette exécution.
- Les réponses de l'assistant dépendent du modèle : TC-18 a échoué lors d'un essai précédent le 23 décembre 2026, puis réussi. Voir le [rapport de validation](../VALIDATION_TEXT_TO_SQL.md).

## 5. Relier Git à Jira

Utilisez la clé de la Story dans la branche et le commit, uniquement pour des modifications réelles :

```text
branche : feature/SOL-15-assistant-ia
commit  : SOL-15 Ajouter l'assistant en français
commit  : SOL-16 Limiter l'assistant à la lecture seule
```

L'assistant (SOL-15) et sa protection (SOL-16) sont les évolutions les plus simples à montrer.

## Usage de l'IA à déclarer

Ce backlog, ces cas de test et la partie assistant ont été préparés avec Claude. Le groupe doit les relire, les adapter et pouvoir les expliquer.
