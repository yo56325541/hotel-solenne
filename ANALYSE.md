# Analyse du Projet — Hôtel Solenne

> Rapport d'analyse complet : points forts, points faibles, erreurs et exceptions identifiées dans le code source.

---

## Table des matières

1. [Vue d'ensemble du projet](#1-vue-densemble-du-projet)
2. [Points forts](#2-points-forts)
3. [Points faibles](#3-points-faibles)
4. [Erreurs identifiées dans le code](#4-erreurs-identifiées-dans-le-code)
5. [Exceptions et cas non gérés](#5-exceptions-et-cas-non-gérés)
6. [Résumé des risques](#6-résumé-des-risques)

---

## 1. Vue d'ensemble du projet

| Élément            | Détail                                      |
|--------------------|---------------------------------------------|
| **Nom**            | Hôtel Solenne                               |
| **Type**           | Application web de gestion hôtelière        |
| **Back-end**       | Node.js + Express                           |
| **Base de données**| SQLite (via `node:sqlite` natif Node.js 22+)|
| **Front-end**      | Vanilla JS (SPA sans framework)             |
| **Port**           | 3000                                        |
| **Fichiers clés**  | `server/index.js`, `server/db.js`, `server/dates.js`, `server/report.js`, `public/js/app.js` |

---

## 2. Points forts

### Architecture et organisation
- **Structure claire** : séparation nette entre serveur (`server/`), base de données (`database/`), données (`data/`) et interface (`public/`).
- **API RESTful cohérente** : routes bien nommées (`/api/clients`, `/api/chambres`, `/api/reservations`, `/api/rapport`, `/api/dashboard`).
- **Schéma SQL robuste** : contraintes `CHECK`, `UNIQUE`, clés étrangères (`REFERENCES`), index sur les colonnes les plus interrogées (`chambre_id`, `client_id`, `statut`).
- **Vue SQL `vue_sejours`** : jointure pré-calculée entre réservations, clients et chambres, ce qui simplifie toutes les lectures.

### Qualité du code serveur
- **Wrapper `route(fn)`** : toutes les routes sont enveloppées dans un try/catch centralisé, évitant les crashs non interceptés.
- **`handleDbError`** : détection fine des erreurs SQLite (UNIQUE sur email, numéro de chambre, référence) avec messages d'erreur lisibles côté client.
- **Validation d'entrée stricte** : fonctions `readClient`, `readRoom`, `readReservation` valident chaque champ avant tout accès base de données.
- **Détection de chevauchement** : `findOverlap` empêche deux réservations non annulées sur la même chambre et les mêmes dates.
- **`syncStatuses()`** : mise à jour automatique des réservations `confirmee` → `terminee` à chaque appel API, sans tâche planifiée externe.
- **Transactions SQLite** : le seed utilise `BEGIN` / `COMMIT` / `ROLLBACK` pour garantir l'atomicité.
- **WAL mode** : le PRAGMA `journal_mode = WAL` améliore les performances en lecture concurrente.

### Sécurité de base
- **`app.disable('x-powered-by')`** : n'expose pas la technologie serveur dans les headers HTTP.
- **Fonction `esc()`** côté client : échappe les caractères HTML pour prévenir les injections XSS dans le rendu de l'interface.
- **Requêtes paramétrées** (`?` dans `db.prepare(...).get(...)`) : protection native contre les injections SQL.
- **Validation des IDs** via `asId()` : vérifie que les paramètres de routes sont des entiers positifs avant tout accès DB.

### Interface utilisateur
- **SPA légère sans dépendances front-end** : pas de React, Vue ni Angular — temps de chargement minimal.
- **Gestion des états de navigation** via `seq` (ticket de navigation) : évite les race conditions lors de navigations rapides.
- **Toast notifications** : retours utilisateur clairs pour les succès et erreurs.
- **Rapport d'occupation riche** : calcul du taux d'occupation, CA par chambre, séjours chevauchants, observations automatiques.
- **Graphique SVG intégré** : statistiques visuelles mensuelles sans bibliothèque externe.
- **Données de démonstration (seed)** : 8 clients, 9 chambres et 20 réservations insérés automatiquement au premier lancement.

### Utilitaires de dates
- **`dates.js` autonome** : toutes les opérations sur les dates (ISO, formatage français, calcul de nuits, bornes de mois) sont centralisées et réutilisées côté serveur et client.
- **`isIsoDate()`** : validation stricte du format `YYYY-MM-DD` avec vérification calendaire réelle (pas juste regex).

---

## 3. Points faibles

### Sécurité
- **Pas d'authentification** : n'importe qui ayant accès au réseau peut lire, créer, modifier ou supprimer des clients, chambres et réservations. Il n'y a ni session, ni JWT, ni mot de passe.
- **Pas de rate limiting** : l'API est exposée sans limite de requêtes, vulnérable à une attaque par force brute ou déni de service.
- **Pas de HTTPS** : le serveur écoute en HTTP pur. Les données transitent en clair.
- **CORS non configuré** : aucune restriction sur l'origine des requêtes (`Access-Control-Allow-Origin`).
- **Pas de validation de Content-Type** : le middleware `express.json()` accepte des corps de taille illimitée (pas de limite `limit`).

### Fiabilité et robustesse
- **`node:sqlite` (expérimental)** : le module `DatabaseSync` est une API expérimentale de Node.js 22. Il peut changer ou être supprimé dans des versions futures sans préavis de dépréciation.
- **Pas de gestion de connexion à la DB** : si SQLite échoue à l'ouverture (fichier corrompu, permissions), le serveur plante au démarrage sans message d'erreur lisible.
- **`syncStatuses()` appelée à chaque requête API** : une requête `UPDATE` globale s'exécute à chaque appel, même si aucune réservation n'a changé de statut. Sur une grande base, cela crée une charge inutile.
- **Pas de logs structurés** : seul `console.error` est utilisé. Aucun fichier de log, aucun niveau de log, aucune trace d'audit des modifications.
- **Pas de sauvegarde de la base** : aucune stratégie de backup automatique du fichier `hotel.db`.

### Maintenabilité
- **`app.js` monolithique** : le fichier front-end fait plus de 1 000 lignes sans aucune modularisation (tout en un seul fichier).
- **Mélange HTML dans JavaScript** : les templates HTML sont générés en chaînes de caractères JS (innerHTML), ce qui rend le code difficile à lire et à maintenir.
- **Pas de tests automatisés** : aucun test unitaire, aucun test d'intégration. Les régressions ne sont détectées qu'à l'œil.
- **Pas de linter ni formatter** : aucun fichier `.eslintrc`, `.prettierrc` ou `.editorconfig`.
- **`package.json` sans script de dev** : pas de `nodemon` ou équivalent pour le rechargement automatique en développement.
- **Version de Node.js non spécifiée** : pas de champ `engines` dans `package.json`, ni fichier `.nvmrc`. L'API `node:sqlite` requiert Node.js ≥ 22.

### Expérience utilisateur
- **Profil utilisateur factice** : le nom "Arina Grande" et le bouton "•••" ne font rien (aucune fonctionnalité de profil).
- **Bouton "primary action" caché sur le dashboard** : le bouton d'action primaire est `hidden` sur le tableau de bord, ce qui cache "Nouvelle réservation" sur la vue principale.
- **Heure d'arrivée/départ fixe** : le dashboard affiche "14.00-11.00" en dur pour toutes les réservations, sans lien avec des données réelles.
- **Libellés de statut incohérents** : les badges affichent "Booked" en anglais pour les statuts `confirmee` ET `terminee`, impossible de distinguer les deux dans le tableau de bord.
- **Pas de pagination** : toutes les réservations, clients et chambres sont chargées en une seule requête sans limite.
- **Formulaires sans feedback de chargement** : le bouton "Enregistrer" est désactivé mais aucun spinner ou message n'indique le traitement en cours.
- **Pas de favicon** : l'onglet du navigateur affiche l'icône par défaut.

### Internationalisation
- **Mélange français/anglais** : l'interface mélange les deux langues (titres en anglais "Admin Reservation Dashboard", "New Booking", "Total Revenue" ; contenu en français "Clients", "Chambres").

---

## 4. Erreurs identifiées dans le code

### Erreur 1 — `statusPill()` : statut `confirmee` et `terminee` indiscernables

**Fichier** : `public/js/app.js`

```javascript
function statusPill(statut) {
  if (statut === 'annulee') return '<span class="pill canceled">Canceled</span>';
  if (statut === 'en_attente') return '<span class="pill pending">Pending</span>';
  if (statut === 'terminee') return '<span class="pill booked">Booked</span>';
  return '<span class="pill booked">Booked</span>'; // ← confirmee = même rendu que terminee
}
```

**Problème** : `confirmee` et `terminee` retournent exactement le même HTML. L'utilisateur ne peut pas distinguer visuellement une réservation active d'un séjour terminé dans le tableau de bord.

**Correction suggérée** :
```javascript
function statusPill(statut) {
  if (statut === 'annulee')   return '<span class="pill canceled">Annulée</span>';
  if (statut === 'en_attente') return '<span class="pill pending">En attente</span>';
  if (statut === 'terminee')  return '<span class="pill done">Terminée</span>';
  return '<span class="pill booked">Confirmée</span>';
}
```

---

### Erreur 2 — Calcul du taux d'occupation : chambres en maintenance mal exclues

**Fichier** : `server/report.js`

```javascript
if (room.statut !== 'maintenance' || firmNights > 0) chambresVendables += 1;
```

**Problème** : Une chambre en maintenance est comptée comme "vendable" si elle a eu des séjours fermes dans la période. Cela gonfle artificiellement `capaciteNuitees` et fausse le taux d'occupation à la baisse.

---

### Erreur 3 — Génération de référence non atomique

**Fichier** : `server/index.js`

```javascript
const next = Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM reservations').get().n) + 1;
const reference = `RES-${year}-${String(next).padStart(4, '0')}`;
```

**Problème** : Entre le `SELECT MAX(id)` et le `INSERT`, une autre requête concurrente pourrait créer une réservation avec le même `id` calculé, générant une violation de contrainte `UNIQUE` sur `reference`. Même si SQLite limite la concurrence, cette logique est fragile.

**Correction suggérée** : utiliser un trigger SQL ou un `AUTOINCREMENT` propre pour construire la référence après insertion.

---

### Erreur 4 — `revenueInMonth()` recalcule côté client ce que le serveur a déjà calculé

**Fichier** : `public/js/app.js`

```javascript
function revenueInMonth(rows, ym) {
  // Recalcul manuel du CA mensuel en JS avec toutes les réservations chargées
}
```

**Problème** : Cette fonction reçoit **toutes** les réservations et recalcule les nuits par chevauchement de dates en JavaScript. Le serveur renvoie déjà `caMois` dans `/api/dashboard`. La logique est dupliquée et peut diverger si les règles de calcul changent côté serveur.

---

### Erreur 5 — `nightsBetween()` dupliquée

**Fichier** : `public/js/app.js` **et** `server/dates.js`

La même fonction `nightsBetween` est implémentée deux fois (identique). Toute correction d'un bug dans l'une ne sera pas répercutée dans l'autre.

---

### Erreur 6 — `express.json()` sans limite de taille

**Fichier** : `server/index.js`

```javascript
app.use(express.json());
```

**Problème** : Par défaut, Express accepte des corps JSON jusqu'à 100 KB. Sans limite explicite, un attaquant peut envoyer des corps très larges et saturer la mémoire.

**Correction suggérée** :
```javascript
app.use(express.json({ limit: '10kb' }));
```

---

### Erreur 7 — `addDays` dans `db.js` importé mais `dates.js` non requis explicitement pour `round2`

**Fichier** : `server/db.js`

```javascript
const { todayISO, addDays, round2 } = require('./dates');
```

Pas une erreur critique, mais `round2` est importé dans `db.js` uniquement pour le seed. Si `dates.js` change la signature de `round2`, le seed peut échouer silencieusement.

---

## 5. Exceptions et cas non gérés

### Exception 1 — Crash au démarrage si `schema.sql` est absent

**Fichier** : `server/db.js`

```javascript
const schema = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
```

Si le fichier `schema.sql` est supprimé ou déplacé, `fs.readFileSync` lève une exception `ENOENT` non interceptée. Le serveur plante avec une stack trace brute.

---

### Exception 2 — Crash si Node.js < 22 (module `node:sqlite` absent)

**Fichier** : `server/db.js`

```javascript
const { DatabaseSync } = require('node:sqlite');
```

Sur Node.js < 22, ce module n'existe pas. L'erreur levée est :
```
Error: Cannot find module 'node:sqlite'
```
Il n'y a aucun message d'aide indiquant la version requise.

---

### Exception 3 — Race condition sur `seq` dans `app.js`

**Fichier** : `public/js/app.js`

```javascript
let seq = 0;
// ...
const ticket = ++seq;
// ...
if (ticket !== seq) return;
```

La logique de ticket évite les affichages obsolètes, mais si `navigate()` est appelée très rapidement depuis plusieurs événements simultanés (double-clic, navigation keyboard), des appels API peuvent être lancés inutilement avant d'être abandonnés. Ce n'est pas un bug visible mais une surconsommation réseau.

---

### Exception 4 — Suppression en cascade non implémentée

**Fichier** : `server/index.js`

```javascript
// DELETE /api/clients/:id
const used = countOf('SELECT COUNT(*) AS n FROM reservations WHERE client_id = ?', id);
if (used > 0) {
  return fail(res, 409, 'Ce client a des réservations. Supprimez-les avant de retirer la fiche.');
}
```

**Problème** : La suppression d'un client avec des réservations est bloquée avec un message d'erreur 409. L'utilisateur doit supprimer manuellement chaque réservation avant de pouvoir supprimer le client. Il n'y a pas de suppression en cascade ni d'option "forcer la suppression". Même comportement pour les chambres.

---

### Exception 5 — Pas de gestion d'erreur sur `Start-Process` / accès réseau externe

**Fichier** : `public/index.html`

```html
<link href="https://fonts.googleapis.com/css2?family=Nunito..." rel="stylesheet" />
```

L'application charge la police Nunito depuis Google Fonts. Sans connexion internet, la police ne se charge pas et l'interface utilise la police de secours du navigateur (différence visuelle). Il n'y a pas de police locale de fallback définie dans le CSS.

---

### Exception 6 — Formulaire de réservation : aucune chambre disponible non signalée clairement

**Fichier** : `public/js/app.js`

```javascript
form.chambre_id.innerHTML = free.length
  ? options
  : `<option value="">Aucune chambre libre sur ces dates</option>${options}`;
```

Si aucune chambre n'est disponible, le select affiche "Aucune chambre libre" mais le bouton "Enregistrer" reste actif. La soumission du formulaire aboutit à une erreur côté serveur plutôt qu'à une validation front-end préventive.

---

### Exception 7 — `modal.close()` sans vérification d'ouverture

**Fichier** : `public/js/app.js`

```javascript
document.getElementById('modal').close();
```

Si le modal est appelé `close()` alors qu'il n'est pas ouvert (par exemple double-clic sur "Fermer"), le navigateur peut lever une `InvalidStateError` selon les implémentations. L'appel n'est pas gardé par un `if (modal.open)`.

---

## 6. Résumé des risques

| Priorité | Problème | Impact | Effort de correction |
|----------|----------|--------|----------------------|
| 🔴 Critique | Pas d'authentification | N'importe qui peut modifier les données | Élevé |
| 🔴 Critique | `node:sqlite` expérimental | Incompatibilité future Node.js | Moyen |
| 🟠 Élevé | Pas de HTTPS | Données en clair sur le réseau | Faible (reverse proxy) |
| 🟠 Élevé | Pas de rate limiting | Risque de DoS | Faible |
| 🟡 Moyen | `statusPill` incohérent | UX dégradée, confusion utilisateur | Très faible |
| 🟡 Moyen | Référence non atomique | Conflit rare mais possible | Faible |
| 🟡 Moyen | `schema.sql` absent → crash | Perte de service au démarrage | Faible |
| 🟡 Moyen | Pas de tests automatisés | Régressions non détectées | Élevé |
| 🟢 Faible | `app.js` monolithique | Maintenabilité réduite | Élevé |
| 🟢 Faible | Police Google Fonts externe | Affichage dégradé hors ligne | Très faible |
| 🟢 Faible | Bouton modal `close()` non gardé | `InvalidStateError` rare | Très faible |

---

*Rapport généré le 16 novembre 2026 — Analyse statique manuelle du code source.*
