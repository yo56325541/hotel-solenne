'use strict';

// Démarre l'application sur une base de démonstration (un an d'activité), sans toucher à hotel.db.
const fs = require('fs');
const path = require('path');
const { generer, ecrireBase } = require('./donnees-synthetiques');
const { todayISO } = require('../server/dates');

const fichier = path.join(__dirname, '..', 'data', 'demo.db');
if (!fs.existsSync(fichier) || process.argv.includes('--reset')) {
  ecrireBase(fichier, generer({ graine: 2026, jour: todayISO() }));
  console.log('Base de démonstration créée (données fictives).');
}
process.env.HOTEL_DB = fichier;

// Compte administrateur fictif, propre à cette base (voir README).
const bcrypt = require('bcryptjs');
const { db, init } = require('../server/db');
const { initUsers } = require('../server/auth');
init();
initUsers();
db.prepare(`
  INSERT INTO users (nom, prenom, email, password_hash, role) VALUES ('Démo', 'Admin', 'admin@example.com', ?, 'admin')
  ON CONFLICT (email) DO NOTHING
`).run(bcrypt.hashSync('demo-admin', 10));

require('../server/index.js');
