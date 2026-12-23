-- Hôtel Solenne
-- Trois tables liées : un client réserve une chambre sur une plage de dates.
-- Le départ est exclusif : un séjour du 10 au 12 compte les nuits du 10 et du 11.

PRAGMA foreign_keys = ON;

DROP VIEW IF EXISTS vue_sejours;

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  prenom TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  telephone TEXT,
  adresse TEXT,
  ville TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS chambres (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  etage INTEGER NOT NULL,
  capacite INTEGER NOT NULL CHECK (capacite > 0),
  prix_nuit REAL NOT NULL CHECK (prix_nuit > 0),
  statut TEXT NOT NULL DEFAULT 'disponible' CHECK (statut IN ('disponible', 'maintenance')),
  description TEXT,
  equipements TEXT
);

CREATE TABLE IF NOT EXISTS reservations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  chambre_id INTEGER NOT NULL REFERENCES chambres(id),
  date_arrivee TEXT NOT NULL,
  date_depart TEXT NOT NULL,
  nb_personnes INTEGER NOT NULL CHECK (nb_personnes > 0),
  statut TEXT NOT NULL CHECK (statut IN ('en_attente', 'confirmee', 'terminee', 'annulee')),
  prix_nuit REAL NOT NULL CHECK (prix_nuit > 0),
  montant_total REAL NOT NULL CHECK (montant_total >= 0),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (date_depart > date_arrivee)
);

CREATE INDEX IF NOT EXISTS idx_res_chambre_dates
  ON reservations (chambre_id, date_arrivee, date_depart);

CREATE INDEX IF NOT EXISTS idx_res_client
  ON reservations (client_id);

CREATE INDEX IF NOT EXISTS idx_res_statut
  ON reservations (statut);

-- Lecture prête à l'emploi : séjour + voyageur + chambre.
CREATE VIEW vue_sejours AS
SELECT
  r.id,
  r.reference,
  r.client_id,
  r.chambre_id,
  r.date_arrivee,
  r.date_depart,
  r.nb_personnes,
  r.statut,
  r.prix_nuit,
  r.montant_total,
  r.notes,
  r.created_at,
  c.prenom || ' ' || c.nom AS client_nom,
  c.email AS client_email,
  c.telephone AS client_telephone,
  ch.numero AS chambre_numero,
  ch.type AS chambre_type,
  ch.capacite AS chambre_capacite
FROM reservations r
JOIN clients c ON c.id = r.client_id
JOIN chambres ch ON ch.id = r.chambre_id;

-- ---------------------------------------------------------------------------
-- Assistant IA (Text-to-SQL)
-- Le LLM ne voit que ces trois vues. Elles excluent volontairement l'e-mail, le
-- téléphone, l'adresse et les notes, ainsi que la table des comptes.
-- ---------------------------------------------------------------------------
DROP VIEW IF EXISTS ia_nuits_vendues;
DROP VIEW IF EXISTS ia_reservations;
DROP VIEW IF EXISTS ia_chambres;

CREATE VIEW ia_chambres AS
SELECT id AS chambre_id, numero AS chambre_numero, type AS chambre_type, etage, capacite, prix_nuit, statut
FROM chambres;

CREATE VIEW ia_reservations AS
SELECT
  r.id AS reservation_id,
  r.reference,
  r.client_id,
  c.prenom || ' ' || c.nom AS client,
  c.ville AS client_ville,
  ch.numero AS chambre_numero,
  ch.type AS chambre_type,
  r.date_arrivee,
  r.date_depart,
  CAST(julianday(r.date_depart) - julianday(r.date_arrivee) AS INTEGER) AS nb_nuits,
  r.nb_personnes,
  r.statut,
  r.montant_total
FROM reservations r
JOIN clients c ON c.id = r.client_id
JOIN chambres ch ON ch.id = r.chambre_id;

-- Une ligne par nuit de séjour ferme : même règle que le rapport d'occupation
-- (nuit du départ exclue, annulations et demandes en attente ignorées).
-- Un séjour ne dépasse jamais 60 nuits (contrôle serveur), d'où 0 à 59.
CREATE VIEW ia_nuits_vendues AS
WITH
  u(n) AS (VALUES (0),(1),(2),(3),(4),(5),(6),(7),(8),(9)),
  d(n) AS (VALUES (0),(10),(20),(30),(40),(50))
SELECT
  date(r.date_arrivee, '+' || (d.n + u.n) || ' days') AS date_nuit,
  r.id AS reservation_id,
  c.prenom || ' ' || c.nom AS client,
  ch.numero AS chambre_numero,
  ch.type AS chambre_type,
  r.prix_nuit
FROM reservations r
JOIN clients c ON c.id = r.client_id
JOIN chambres ch ON ch.id = r.chambre_id
JOIN d JOIN u ON d.n + u.n < julianday(r.date_depart) - julianday(r.date_arrivee)
WHERE r.statut IN ('confirmee', 'terminee');

-- Journal : chaque question posée, la requête produite et son issue.
CREATE TABLE IF NOT EXISTS questions_ia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  question TEXT NOT NULL,
  sql TEXT,
  statut TEXT NOT NULL CHECK (statut IN ('ok', 'refusee', 'bloquee', 'erreur')),
  nb_lignes INTEGER,
  message TEXT,
  duree_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_questions_user ON questions_ia (user_id, id);

-- Photo d'une chambre (JPEG). Table séparée : les listes de chambres ne chargent pas les images.
CREATE TABLE IF NOT EXISTS photos_chambres (
  chambre_id INTEGER PRIMARY KEY REFERENCES chambres(id) ON DELETE CASCADE,
  contenu BLOB NOT NULL,
  version INTEGER NOT NULL
);
