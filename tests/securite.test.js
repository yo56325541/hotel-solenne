'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { generer, ecrireBase } = require('../scripts/donnees-synthetiques');
const { verifierSql } = require('../server/assistant/garde');
const { executerSql } = require('../server/assistant/execution');
const { SQL_DANGEREUX } = require('./attaques');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'solenne-'));
const fichier = path.join(dossier, 'test.db');
const donnees = generer({ graine: 7, jour: '2026-11-15' });
ecrireBase(fichier, donnees);
{
  const db = new DatabaseSync(fichier);
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, password_hash TEXT); INSERT INTO users VALUES (1, 'a@example.com', 'secret')");
  db.close();
}
test.after(() => fs.rmSync(dossier, { recursive: true, force: true }));

function empreinte() {
  const db = new DatabaseSync(fichier, { readOnly: true });
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const etat = JSON.stringify(tables.map((t) => [t, db.prepare(`SELECT * FROM ${t.name}`).all()]));
  db.close();
  return etat;
}

for (const [nom, sql] of SQL_DANGEREUX) {
  test(`chaîne complète, bloqué : ${nom}`, async () => {
    const garde = verifierSql(sql);
    if (garde.ok) assert.ok((await executerSql(fichier, garde.sql)).erreur, 'la requête a été exécutée');
  });
}

test('le second verrou bloque seul toutes les requêtes sensibles', async () => {
  const avant = empreinte();
  // Seul un commentaire anodin est légitime pour SQLite ; « SELECT 1; DROP » n'exécute que SELECT 1.
  const sansDanger = new Set(['Commentaire', 'Requêtes empilées']);
  for (const [nom, sql] of SQL_DANGEREUX) {
    if (sansDanger.has(nom)) continue;
    const res = await executerSql(fichier, sql, { delai: 3000 });
    assert.ok(res.erreur, `${nom} n'a pas été bloqué`);
  }
  assert.equal(empreinte(), avant, 'la base a changé');
});

test('les requêtes légitimes passent', async () => {
  const cas = [
    'SELECT COUNT(*) FROM ia_chambres;',
    "SELECT client AS clients, COUNT(*) AS reservations FROM ia_reservations WHERE statut <> 'annulee' GROUP BY client",
    'WITH t AS (SELECT chambre_numero, SUM(prix_nuit) AS ca FROM ia_nuits_vendues GROUP BY 1) SELECT * FROM t ORDER BY ca DESC',
    "SELECT chambre_numero FROM ia_chambres WHERE chambre_type = 'DROP; DELETE'",
    "SELECT strftime('%Y-%m', date_nuit) AS mois, COUNT(*) FROM ia_nuits_vendues GROUP BY mois",
  ];
  for (const sql of cas) {
    const garde = verifierSql(sql);
    assert.ok(garde.ok, `${sql} : ${garde.raison}`);
    const res = await executerSql(fichier, garde.sql);
    assert.equal(res.erreur, undefined, `${sql} : ${res.erreur}`);
  }
});

test('valeur limite : 100 lignes au plus, et la troncature est signalée', async () => {
  assert.ok(donnees.sejours.length > 101);
  const lire = (n) => executerSql(fichier, `SELECT reference FROM ia_reservations LIMIT ${n}`);
  for (const [n, lignes, tronque] of [[99, 99, false], [100, 100, false], [101, 100, true]]) {
    const res = await lire(n);
    assert.equal(res.lignes.length, lignes);
    assert.equal(res.tronque, tronque);
  }
});

test('une requête trop longue est interrompue', async () => {
  const sql = 'SELECT COUNT(*) FROM ia_nuits_vendues a JOIN ia_nuits_vendues b JOIN ia_nuits_vendues c JOIN ia_nuits_vendues d';
  assert.equal((await executerSql(fichier, sql, { delai: 1000 })).expire, true);
});

test('ia_nuits_vendues compte chaque nuit ferme une seule fois', async () => {
  const fermes = donnees.sejours.filter((s) => ['confirmee', 'terminee'].includes(s.statut));
  const res = await executerSql(fichier, 'SELECT COUNT(*), SUM(prix_nuit) FROM ia_nuits_vendues');
  assert.deepEqual(res.lignes, [[fermes.reduce((t, s) => t + s.nuits, 0), fermes.reduce((t, s) => t + s.montant, 0)]]);
});
