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
