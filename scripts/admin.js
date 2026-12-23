'use strict';

/**
 * Donne le rôle administrateur à un compte existant.
 *   npm run admin -- prenom.nom@example.com
 * L'inscription ne crée que des clients : seule une personne ayant accès au serveur peut nommer un administrateur.
 */
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

function nommerAdmin(fichier, email) {
  const db = new DatabaseSync(fichier);
  try {
    return db.prepare("UPDATE users SET role = 'admin' WHERE email = ?").run(String(email).trim().toLowerCase()).changes > 0;
  } finally {
    db.close();
  }
}

if (require.main === module) {
  const email = process.argv[2];
  const fichier = path.resolve(process.env.HOTEL_DB || path.join(__dirname, '..', 'data', 'hotel.db'));
  if (!email) {
    console.error('Usage : npm run admin -- adresse@example.com');
    process.exitCode = 1;
  } else if (nommerAdmin(fichier, email)) {
    console.log(`${email} est maintenant administrateur.`);
  } else {
    console.error(`Aucun compte avec l'adresse ${email}. Créez-le d'abord sur la page d'inscription.`);
    process.exitCode = 1;
  }
}

module.exports = { nommerAdmin };
