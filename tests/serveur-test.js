'use strict';

// Démarre l'application sur une base temporaire fictive, avec un administrateur connecté.
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { generer, ecrireBase } = require('../scripts/donnees-synthetiques');
const { nommerAdmin } = require('../scripts/admin');
const { todayISO, addDays } = require('../server/dates');

/** Date placée après tous les séjours générés, pour partir d'un calendrier vide. */
const J = (n) => addDays(todayISO(), 200 + n);

function preparer(test) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'solenne-gestion-'));
  const fichier = path.join(dossier, 'gestion.db');
  const donnees = generer({ graine: 7, jour: todayISO() });
  let base;
  let serveur;
  let cookie = '';

  async function appel(chemin, body, method = body ? 'POST' : 'GET') {
    const res = await fetch(base + chemin, {
      method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body),
    });
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
  }

  test.before(async () => {
    ecrireBase(fichier, donnees);
    const port = await new Promise((ok) => {
      const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); });
    });
    base = `http://127.0.0.1:${port}`;
    serveur = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
      env: { ...process.env, PORT: port, HOTEL_DB: fichier }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((ok, ko) => {
      serveur.stdout.on('data', (t) => String(t).includes('http://') && ok());
      serveur.on('exit', (code) => ko(new Error(`serveur arrêté (${code})`)));
    });
    const compte = await appel('/auth/register', { prenom: 'Admin', nom: 'Test', email: 'admin@example.com', password: 'motdepasse-test' });
    assert.ok(nommerAdmin(fichier, 'admin@example.com'));
    cookie = compte.cookie;
  });

  test.after(async () => {
    serveur.removeAllListeners('exit');
    const fin = new Promise((ok) => serveur.on('exit', ok));
    serveur.kill();
    await fin;
    fs.rmSync(dossier, { recursive: true, force: true });
  });

  const chambreLibre = donnees.chambres.findIndex((c) => c.statut !== 'maintenance' && c.capacite === 2) + 1;
  const chambreEnMaintenance = donnees.chambres.findIndex((c) => c.statut === 'maintenance') + 1;
  const reserver = (arrivee, depart, extra = {}) => appel('/api/reservations', {
    client_id: 1, chambre_id: chambreLibre, date_arrivee: J(arrivee), date_depart: J(depart), nb_personnes: 1, statut: 'confirmee', ...extra,
  });

  return { appel, reserver, chambreLibre, chambreEnMaintenance, prix: donnees.chambres[chambreLibre - 1].prix_nuit };
}

module.exports = { preparer, J };
