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
require('../server/index.js');
