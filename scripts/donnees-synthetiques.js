'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { addDays, round2 } = require('../server/dates');

const PRENOMS = ['Alice', 'Bruno', 'Chloé', 'David', 'Emma', 'Farid', 'Gaëlle', 'Hakim', 'Iris', 'Jules', 'Karima', 'Louis', 'Maya', 'Nadir', 'Olivia', 'Paul', 'Rania', 'Samuel', 'Tania', 'Victor'];
const NOMS = ['Arnaud', 'Blanc', 'Cherif', 'Durand', 'Fabre', 'Garnier', 'Haddad', 'Lambert', 'Mercier', 'Rousseau'];
const VILLES = ['Lyon', 'Paris', 'Marseille', 'Tunis', 'Genève'];
const CHAMBRES = [
  ['101', 'Simple', 1, 1, 89], ['102', 'Simple', 1, 1, 89], ['103', 'Simple', 1, 1, 85, 'maintenance'],
  ['201', 'Double', 2, 2, 129], ['202', 'Double', 2, 2, 139], ['203', 'Twin', 2, 2, 119],
  ['301', 'Suite', 3, 3, 210], ['302', 'Familiale', 3, 4, 189], ['401', 'Prestige', 4, 2, 260],
];

/** Générateur pseudo-aléatoire (mulberry32) : même graine, mêmes données. */
function alea(graine) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Chaque chambre est parcourue de J-365 à J+60 : un écart libre, puis un séjour, etc.
 * Les séjours d'une chambre ne se chevauchent donc jamais.
 */
function generer({ graine, jour }) {
  const r = alea(graine);
  const entier = (min, max) => min + Math.floor(r() * (max - min + 1));
  const clients = Array.from({ length: 25 }, (_, i) => {
    const prenom = PRENOMS[i % PRENOMS.length];
    const nom = NOMS[(i * 3 + Math.floor(i / PRENOMS.length)) % NOMS.length];
    return { id: i + 1, prenom, nom, client: `${prenom} ${nom}`, email: `client${i + 1}@example.com`, ville: VILLES[entier(0, 4)] };
  });
  const chambres = CHAMBRES.map(([numero, type, etage, capacite, prix_nuit, statut], i) => ({
    id: i + 1, numero, type, etage, capacite, prix_nuit, statut: statut || 'disponible',
  }));
  const sejours = [];
  for (const ch of chambres) {
    if (ch.statut === 'maintenance') continue;
    let arrivee = addDays(jour, -365 + entier(0, 12));
    const fin = addDays(jour, 60);
    while (arrivee < fin) {
      const nuits = entier(1, 7);
      const depart = addDays(arrivee, nuits);
      const tirage = r();
      let statut = depart <= jour ? 'terminee' : 'confirmee';
      if (tirage < 0.1) statut = 'annulee';
      else if (tirage < 0.3 && arrivee > jour) statut = 'en_attente';
      const cl = clients[Math.floor(r() * r() * clients.length)]; // quelques clients fidèles
      sejours.push({
        client_id: cl.id, client: cl.client, ville: cl.ville,
        chambre_id: ch.id, chambre: ch.numero, type: ch.type,
        arrivee, depart, nuits, personnes: entier(1, ch.capacite), statut,
        prix_nuit: ch.prix_nuit, montant: round2(ch.prix_nuit * nuits),
      });
      arrivee = addDays(depart, entier(0, 12));
    }
  }
  sejours.sort((a, b) => (a.arrivee + a.chambre).localeCompare(b.arrivee + b.chambre));
  sejours.forEach((s, i) => { s.id = i + 1; s.reference = `RES-${s.arrivee.slice(0, 4)}-${String(i + 1).padStart(4, '0')}`; });
  return { jour, clients, chambres, sejours };
}

function ecrireBase(fichier, { clients, chambres, sejours }) {
  if (path.basename(fichier) === 'hotel.db') throw new Error('Refus : hotel.db contient les vraies données.');
  fs.mkdirSync(path.dirname(fichier), { recursive: true });
  for (const suffixe of ['', '-wal', '-shm']) fs.rmSync(fichier + suffixe, { force: true });
  const db = new DatabaseSync(fichier);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8'));
  db.exec('BEGIN');
  const c = db.prepare('INSERT INTO clients (id, nom, prenom, email, ville) VALUES (?, ?, ?, ?, ?)');
  clients.forEach((x) => c.run(x.id, x.nom, x.prenom, x.email, x.ville));
  const h = db.prepare('INSERT INTO chambres (id, numero, type, etage, capacite, prix_nuit, statut) VALUES (?, ?, ?, ?, ?, ?, ?)');
  chambres.forEach((x) => h.run(x.id, x.numero, x.type, x.etage, x.capacite, x.prix_nuit, x.statut));
  const s = db.prepare(`INSERT INTO reservations (id, reference, client_id, chambre_id, date_arrivee, date_depart,
    nb_personnes, statut, prix_nuit, montant_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  sejours.forEach((x) => s.run(x.id, x.reference, x.client_id, x.chambre_id, x.arrivee, x.depart, x.personnes, x.statut, x.prix_nuit, x.montant));
  db.exec('COMMIT');
  db.close();
}

module.exports = { generer, ecrireBase };
