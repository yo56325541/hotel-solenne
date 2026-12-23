'use strict';

// Droits d'accès : un compte créé par inscription ne voit que les chambres libres et ses propres séjours.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { generer, ecrireBase } = require('../scripts/donnees-synthetiques');
const { nommerAdmin } = require('../scripts/admin');
const { todayISO, addDays } = require('../server/dates');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'solenne-client-'));
const fichier = path.join(dossier, 'client.db');
const donnees = generer({ graine: 7, jour: todayISO() });
const J = (n) => addDays(todayISO(), 200 + n); // au-delà des séjours générés
let base;
let serveur;
let alice;
let bob;
let admin;

async function appel(cookie, chemin, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(base + chemin, {
    method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
const inscrire = (prenom, extra = {}) => appel('', '/auth/register', {
  prenom, nom: 'Test', email: `${prenom}@example.com`, password: 'motdepasse-test', ...extra,
});
const demande = (chambre_id, a, d, extra = {}) => ({ chambre_id, date_arrivee: J(a), date_depart: J(d), nb_personnes: 1, ...extra });

test.before(async () => {
  ecrireBase(fichier, donnees);
  const port = await new Promise((ok) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
  base = `http://127.0.0.1:${port}`;
  serveur = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: port, HOTEL_DB: fichier }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((ok, ko) => {
    serveur.stdout.on('data', (t) => String(t).includes('http://') && ok());
    serveur.on('exit', (code) => ko(new Error(`serveur arrêté (${code})`)));
  });
  alice = (await inscrire('alice')).cookie;
  bob = (await inscrire('bob')).cookie;
  admin = (await inscrire('admin')).cookie;
  assert.ok(nommerAdmin(fichier, 'admin@example.com'));
});

test.after(async () => {
  serveur.removeAllListeners('exit');
  const fin = new Promise((ok) => serveur.on('exit', ok));
  serveur.kill();
  await fin;
  fs.rmSync(dossier, { recursive: true, force: true });
});

test("l'inscription crée un client, même si la requête demande le rôle admin", async () => {
  const r = await inscrire('eve', { role: 'admin', client_id: 1 });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.role, 'client');
  assert.deepEqual((await appel(r.cookie, '/api/client/reservations')).data, []);
});

test("l'e-mail d'une fiche existante ne donne pas accès à ses séjours", async () => {
  assert.equal((await inscrire('x', { email: 'CLIENT1@example.com' })).status, 409);
});

test('toutes les routes de gestion sont refusées à un client', async () => {
  const routes = [
    ['GET', '/api/clients'], ['GET', '/api/clients/1'], ['POST', '/api/clients'], ['PUT', '/api/clients/1'], ['DELETE', '/api/clients/1'],
    ['GET', '/api/chambres'], ['GET', '/api/chambres/1'], ['POST', '/api/chambres'], ['PUT', '/api/chambres/1'], ['DELETE', '/api/chambres/1'],
    ['GET', '/api/reservations'], ['GET', '/api/reservations/1'], ['POST', '/api/reservations'], ['PUT', '/api/reservations/1'],
    ['POST', '/api/reservations/1/annuler'], ['DELETE', '/api/reservations/1'],
    ['PUT', '/api/chambres/1/photo'], ['DELETE', '/api/chambres/1/photo'],
    ['GET', '/api/dashboard'], ['GET', '/api/rapport'], ['GET', '/API/Clients'],
    ['GET', '/api/assistant/statut'], ['GET', '/api/assistant/historique'], ['POST', '/api/assistant/question'],
  ];
  for (const [method, chemin] of routes) {
    const r = await appel(alice, chemin, method === 'GET' ? undefined : {}, method);
    assert.equal(r.status, 403, `${method} ${chemin}`);
  }
});

test("la page d'accueil ne reçoit que les types et les prix", async () => {
  const { status, data } = await appel('', '/types-chambres');
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(data[0]).sort(), ['capacite_max', 'photo', 'prix_min', 'type']);
  assert.equal(data.find((t) => t.type === 'Double').prix_min, Math.min(...donnees.chambres.filter((c) => c.type === 'Double').map((c) => c.prix_nuit)));
});

test('sans connexion, aucun accès', async () => {
  assert.equal((await appel('', `/api/client/chambres?arrivee=${J(0)}&depart=${J(1)}`)).status, 401);
});

test("l'administrateur garde ses accès, mais n'a pas d'espace client", async () => {
  assert.equal((await appel(admin, '/api/clients')).status, 200);
  assert.equal((await appel(admin, '/api/client/reservations')).status, 403);
});

test('réserver, voir et annuler sa propre demande uniquement', async () => {
  const r = await appel(alice, '/api/client/reservations', demande(4, 0, 3, { client_id: 1, statut: 'confirmee', prix_nuit: 1 }));
  assert.equal(r.status, 201);
  assert.equal(r.data.statut, 'en_attente');
  assert.equal(r.data.montant_total, 387);
  assert.equal(r.data.notes, undefined);

  const libres = (await appel(bob, `/api/client/chambres?arrivee=${J(1)}&depart=${J(2)}`)).data;
  assert.ok(libres.length > 0);
  assert.ok(!libres.some((c) => ['201', '103'].includes(c.numero)), 'chambre prise ou en maintenance proposée');

  const conflit = await appel(bob, '/api/client/reservations', demande(4, 1, 2));
  assert.equal(conflit.status, 409);
  assert.doesNotMatch(conflit.data.error, /alice|RES-/i);

  assert.deepEqual((await appel(bob, '/api/client/reservations')).data, []);
  assert.equal((await appel(bob, `/api/client/reservations/${r.data.id}/annuler`, {})).status, 404);
  assert.equal((await appel(alice, `/api/client/reservations/${r.data.id}/annuler`, {})).data.statut, 'annulee');
  assert.equal((await appel(alice, `/api/client/reservations/${r.data.id}/annuler`, {})).status, 409);
});

test('valeurs limites : passé, capacité, trois demandes en attente', async () => {
  const hier = await appel(bob, '/api/client/reservations', demande(4, 0, 0, { date_arrivee: addDays(todayISO(), -1), date_depart: J(1) }));
  assert.equal(hier.status, 400);
  assert.equal((await appel(bob, '/api/client/reservations', demande(9, 10, 11, { nb_personnes: 3 }))).status, 400);
  const codes = [];
  for (const n of [20, 22, 24, 26]) codes.push((await appel(bob, '/api/client/reservations', demande(5, n, n + 1))).status);
  assert.deepEqual(codes, [201, 201, 201, 409]);
});

test('supprimer une fiche client ferme aussi son compte', async () => {
  const r = await inscrire('carole');
  const fiche = (await appel(admin, '/api/clients')).data.find((c) => c.email === 'carole@example.com');
  assert.equal((await appel(admin, `/api/clients/${fiche.id}`, undefined, 'DELETE')).status, 200);
  assert.equal((await appel(r.cookie, '/api/client/reservations')).status, 401);
});

test('photo : ajoutée par un administrateur, visible par un client, contrôlée et retirable', async () => {
  const envoyer = (corps, type = 'image/jpeg', id = 4) => fetch(`${base}/api/chambres/${id}/photo`, {
    method: 'PUT', headers: { 'Content-Type': type, cookie: admin }, body: corps,
  });
  const vue = async () => (await appel(bob, `/api/client/chambres?arrivee=${J(50)}&depart=${J(51)}`)).data.find((c) => c.id === 4);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

  assert.equal((await vue()).photo, '/img/chambres/double.jpg');
  assert.equal((await fetch(`${base}/img/chambres/double.jpg`)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await envoyer(Buffer.from('<script>alert(1)</script>'))).status, 400);
  assert.equal((await envoyer(Buffer.from('<svg/>'), 'image/svg+xml')).status, 400);
  assert.equal((await envoyer(Buffer.concat([jpeg, Buffer.alloc(2 * 1024 * 1024)]))).status, 413);
  assert.equal((await envoyer(jpeg, 'image/jpeg', 9999)).status, 404);
  assert.equal((await envoyer(jpeg)).status, 200);

  const { photo } = await vue();
  const lue = await fetch(base + photo, { headers: { cookie: bob } });
  assert.equal(lue.headers.get('content-type'), 'image/jpeg');
  assert.deepEqual(Buffer.from(await lue.arrayBuffer()), jpeg);
  assert.equal((await fetch(base + photo)).status, 401);

  assert.equal((await appel(admin, '/api/chambres/4/photo', undefined, 'DELETE')).status, 200);
  assert.equal((await vue()).photo_ajoutee, false);
});
