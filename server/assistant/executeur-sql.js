'use strict';

/**
 * Processus séparé : lit {fichier, sql, max} sur stdin, exécute, écrit du JSON.
 * Il est isolé pour pouvoir être tué si une requête est trop longue : node:sqlite
 * est synchrone et bloquerait sinon tout le serveur.
 */

const { DatabaseSync, constants: c } = require('node:sqlite');
const { VUES_AUTORISEES } = require('./garde');

// Colonnes des tables réelles que les vues ont le droit de lire. Tout le reste
// (users, questions_ia, e-mail, téléphone, adresse, notes...) est refusé par SQLite.
const COLONNES = {
  clients: ['id', 'nom', 'prenom', 'ville'],
  chambres: ['id', 'numero', 'type', 'etage', 'capacite', 'prix_nuit', 'statut'],
  reservations: ['id', 'reference', 'client_id', 'chambre_id', 'date_arrivee', 'date_depart',
    'nb_personnes', 'statut', 'prix_nuit', 'montant_total'],
};

const FONCTIONS = new Set([
  'count', 'sum', 'avg', 'min', 'max', 'total', 'round', 'abs', 'coalesce', 'ifnull', 'nullif', 'iif',
  'date', 'strftime', 'julianday', 'lower', 'upper', 'trim', 'length', 'substr', 'substring', 'replace',
  'instr', 'like', 'group_concat', 'row_number', 'rank', 'dense_rank', 'ceil', 'floor',
]);

function autoriser(action, a, b, base, contexte) {
  if (action === c.SQLITE_SELECT) return c.SQLITE_OK;
  if (action === c.SQLITE_FUNCTION) return FONCTIONS.has(String(b).toLowerCase()) ? c.SQLITE_OK : c.SQLITE_DENY;
  if (action === c.SQLITE_READ) {
    if (VUES_AUTORISEES.includes(a)) return c.SQLITE_OK;
    const colonnes = COLONNES[a];
    if (!colonnes) {
      // Une sous-requête ou un CTE sans colonne lue : nom interne, jamais une table réelle.
      return tablesReelles.has(String(a).toLowerCase()) || /^(sqlite|pragma)_/i.test(a) ? c.SQLITE_DENY : c.SQLITE_OK;
    }
    if (b === '') return c.SQLITE_OK; // simple présence de ligne (COUNT(*) à travers une vue)
    return contexte && colonnes.includes(b) ? c.SQLITE_OK : c.SQLITE_DENY;
  }
  return c.SQLITE_DENY;
}

let tablesReelles = new Set();

function executer({ fichier, sql, max }) {
  const db = new DatabaseSync(fichier, { readOnly: true });
  db.exec('PRAGMA query_only = ON');
  tablesReelles = new Set(db.prepare('SELECT lower(name) AS n FROM sqlite_master').all().map((r) => r.n));
  db.setAuthorizer(autoriser);
  const requete = db.prepare(sql);
  const colonnes = requete.columns().map((col) => col.name);
  requete.setReturnArrays(true);
  const lignes = [];
  let tronque = false;
  for (const ligne of requete.iterate()) {
    if (lignes.length === max) { tronque = true; break; }
    lignes.push(ligne);
  }
  return { colonnes, lignes, tronque };
}

let entree = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (part) => { entree += part; });
process.stdin.on('end', () => {
  let sortie;
  try {
    sortie = executer(JSON.parse(entree));
  } catch (err) {
    const message = String(err.message || err);
    sortie = { erreur: message, interdit: /not authorized|prohibited|readonly|authorization/i.test(message) };
  }
  process.stdout.write(JSON.stringify(sortie));
});
