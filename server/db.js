'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { todayISO, addDays, round2 } = require('./dates');

// HOTEL_DB permet d'utiliser une autre base (démonstration, tests).
const dbFile = path.resolve(process.env.HOTEL_DB || path.join(__dirname, '..', 'data', 'hotel.db'));
fs.mkdirSync(path.dirname(dbFile), { recursive: true });

const db = new DatabaseSync(dbFile);
db.exec('PRAGMA foreign_keys = ON');
db.exec('PRAGMA journal_mode = WAL');

function init() {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
  db.exec(schema);
  const row = db.prepare('SELECT COUNT(*) AS n FROM clients').get();
  if (Number(row.n) === 0) seed();
}

function syncStatuses() {
  db.prepare(`
    UPDATE reservations
    SET statut = 'terminee'
    WHERE statut = 'confirmee' AND date_depart <= ?
  `).run(todayISO());
}

function seed() {
  const clients = [
    ['Laurent', 'Amélie', 'amelie.laurent@email.fr', '06 12 44 80 21', '14 rue des Archers', 'Lyon'],
    ['Benali', 'Karim', 'karim.benali@email.fr', '06 88 19 33 02', '8 avenue Jean Jaurès', 'Villeurbanne'],
    ['Martin', 'Sophie', 'sophie.martin@email.fr', '07 61 20 45 90', '3 place Bellecour', 'Lyon'],
    ['Dupont', 'Jean', 'jean.dupont@email.fr', '06 45 77 12 64', '22 cours Vitton', 'Lyon'],
    ['Moreau', 'Léa', 'lea.moreau@email.fr', '06 19 80 54 33', '5 quai Saint-Vincent', 'Lyon'],
    ['Bernard', 'Thomas', 'thomas.bernard@email.fr', '07 82 11 09 47', '18 rue de la République', 'Lyon'],
    ['Costa', 'Inès', 'ines.costa@email.fr', '06 33 70 28 15', '41 montée de la Grande Côte', 'Lyon'],
    ['Petit', 'Hugo', 'hugo.petit@email.fr', '06 90 14 66 58', '2 rue Paul Chenavard', 'Lyon'],
  ];

  const rooms = [
    ['101', 'Simple', 1, 1, 89, 'disponible', 'Chambre calme côté cour, lit 140 cm.', 'Wi-Fi, bureau, coffre'],
    ['102', 'Simple', 1, 1, 89, 'disponible', 'Côté jardin, lumière du matin.', 'Wi-Fi, bureau, coffre'],
    ['103', 'Simple', 1, 1, 85, 'maintenance', "Salle d'eau en rénovation jusqu'à nouvel ordre.", 'Wi-Fi'],
    ['201', 'Double', 2, 2, 129, 'disponible', 'Lit queen et vue sur la rue piétonne.', 'Wi-Fi, climatisation, minibar'],
    ['202', 'Double', 2, 2, 139, 'disponible', "Chambre d'angle avec baignoire.", 'Wi-Fi, climatisation, baignoire'],
    ['203', 'Twin', 2, 2, 119, 'disponible', 'Deux lits simples, pratique pour un voyage à deux.', 'Wi-Fi, climatisation'],
    ['301', 'Suite', 3, 3, 210, 'disponible', 'Salon séparé et literie king.', 'Wi-Fi, climatisation, Nespresso, peignoirs'],
    ['302', 'Familiale', 3, 4, 189, 'disponible', 'Chambre avec alcôve pour deux enfants.', 'Wi-Fi, climatisation, canapé-lit'],
    ['401', 'Prestige', 4, 2, 260, 'disponible', 'Dernier étage, terrasse privative.', 'Wi-Fi, climatisation, terrasse, Nespresso'],
  ];

  // clientId, roomId, décalage d'arrivée, nuits, personnes, statut, notes
  const bookings = [
    [1, 4, -18, 4, 2, 'terminee', 'Séjour professionnel, facture société.'],
    [1, 1, -40, 2, 1, 'terminee', 'Week-end en chambre simple.'],
    [2, 7, -2, 5, 2, 'confirmee', 'Déplacement client, arrivée tardive possible.'],
    [3, 1, 1, 3, 1, 'confirmee', "Séjour d'anniversaire."],
    [4, 8, -25, 5, 4, 'terminee', 'Famille, deux adultes et deux enfants.'],
    [5, 9, 6, 3, 2, 'confirmee', 'Escapade, terrasse demandée.'],
    [6, 5, -1, 4, 2, 'confirmee', 'Séminaire interne, petit-déjeuner inclus.'],
    [7, 6, 3, 4, 2, 'en_attente', 'À confirmer avant le versement de l\'acompte.'],
    [8, 2, -12, 2, 1, 'annulee', 'Annulé par le client, déplacement reporté.'],
    [3, 7, 14, 3, 2, 'confirmee', 'Second séjour de Sophie Martin, suite demandée.'],
    [4, 4, 2, 2, 2, 'confirmee', 'Nuit de transit avant un train matinal.'],
    [5, 2, -6, 2, 1, 'terminee', 'Court séjour en début de mois.'],
    [8, 8, -8, 5, 4, 'terminee', 'Famille en début de mois, chambre familiale.'],
    [1, 4, -8, 5, 2, 'terminee', "Retour d'Amélie Laurent en chambre double."],
    [2, 9, -8, 4, 2, 'terminee', 'Week-end en terrasse avant le déplacement en suite.'],
    [6, 1, -8, 3, 1, 'terminee', 'Courte étape avant le séminaire.'],
    [7, 8, -1, 4, 3, 'confirmee', 'Séjour familial avant la chambre twin, encore à confirmer.'],
    [4, 5, 7, 4, 2, 'confirmee', 'Second passage de Jean Dupont, après la nuit en 201.'],
    [8, 2, 11, 4, 1, 'confirmee', 'Hugo Petit revient en chambre simple.'],
    [5, 4, 11, 6, 2, 'confirmee', 'Léa Moreau prolonge le séjour après la suite prestige.'],
  ];

  const insertClient = db.prepare(`
    INSERT INTO clients (nom, prenom, email, telephone, adresse, ville)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertRoom = db.prepare(`
    INSERT INTO chambres (numero, type, etage, capacite, prix_nuit, statut, description, equipements)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertStay = db.prepare(`
    INSERT INTO reservations (
      reference, client_id, chambre_id, date_arrivee, date_depart,
      nb_personnes, statut, prix_nuit, montant_total, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const today = todayISO();
  const year = today.slice(0, 4);

  db.exec('BEGIN');
  try {
    for (const client of clients) insertClient.run(...client);
    for (const room of rooms) insertRoom.run(...room);
    bookings.forEach((booking, index) => {
      const [clientId, roomId, offset, nuits, personnes, statut, notes] = booking;
      const room = db.prepare('SELECT prix_nuit FROM chambres WHERE id = ?').get(roomId);
      const arrivee = addDays(today, offset);
      const depart = addDays(arrivee, nuits);
      insertStay.run(
        `RES-${year}-${String(index + 1).padStart(4, '0')}`,
        clientId,
        roomId,
        arrivee,
        depart,
        personnes,
        statut,
        room.prix_nuit,
        round2(room.prix_nuit * nuits),
        notes
      );
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { db, dbFile, init, syncStatuses };
