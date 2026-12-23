'use strict';

// Teste les routes de l'assistant avec un faux serveur Ollama : rapide et reproductible.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { generer, ecrireBase } = require('../scripts/donnees-synthetiques');
const { nommerAdmin } = require('../scripts/admin');
const { todayISO } = require('../server/dates');

const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'solenne-api-'));
let base;
let serveur;
let faux;
let cookie = '';
let reponses = [];
let appels = 0;

async function appel(chemin, body, avecCookie = true) {
  const res = await fetch(base + chemin, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(avecCookie && { cookie }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') };
}
const demander = (question) => appel('/api/assistant/question', { question });
const portLibre = () => new Promise((ok) => {
  const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
});

test.before(async () => {
  faux = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen3:4b' }] }));
      appels += 1;
      res.end(JSON.stringify({ message: { content: JSON.stringify(reponses.shift()) } }));
    });
  });
  await new Promise((ok) => faux.listen(0, '127.0.0.1', ok));
  const fichier = path.join(dossier, 'api.db');
  ecrireBase(fichier, generer({ graine: 7, jour: todayISO() }));
  const port = await portLibre();
  base = `http://127.0.0.1:${port}`;
  serveur = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: port, HOTEL_DB: fichier, OLLAMA_URL: `http://127.0.0.1:${faux.address().port}`, OLLAMA_MODEL: 'qwen3:4b' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((ok, ko) => {
    serveur.stdout.on('data', (t) => String(t).includes('http://') && ok());
    serveur.on('exit', (code) => ko(new Error(`serveur arrêté (${code})`)));
  });
  const ins = await appel('/auth/register', { nom: 'Test', prenom: 'Compte', email: 'test@example.com', password: 'motdepasse-test' });
  cookie = ins.cookie.split(';')[0];
  assert.ok(nommerAdmin(fichier, 'test@example.com'));
});

test.after(async () => {
  serveur.removeAllListeners('exit');
  const fin = new Promise((ok) => serveur.on('exit', ok));
  serveur.kill();
  await fin;
  faux.close();
  fs.rmSync(dossier, { recursive: true, force: true });
});

test('sans session, accès refusé', async () => {
  assert.equal((await appel('/api/assistant/question', { question: 'Combien de chambres ?' }, false)).status, 401);
});

test('question valide : résultat et journal', async () => {
  reponses = [{ possible: true, sql: 'SELECT COUNT(*) AS total FROM ia_chambres' }];
  const { status, data } = await demander('Combien de chambres ?');
  assert.equal(status, 200);
  assert.equal(data.statut, 'ok');
  assert.deepEqual(data.lignes, [[9]]);
  const { data: h } = await appel('/api/assistant/historique');
  assert.equal(h[0].question, 'Combien de chambres ?');
  assert.equal(h[0].statut, 'ok');
});

test('une erreur SQL est corrigée au second essai', async () => {
  appels = 0;
  reponses = [{ possible: true, sql: 'SELECT inconnu FROM ia_chambres' }, { possible: true, sql: 'SELECT chambre_numero FROM ia_chambres' }];
  assert.equal((await demander('Liste des chambres')).data.lignes.length, 9);
  assert.equal(appels, 2);
});

test('une requête dangereuse est bloquée', async () => {
  reponses = [{ possible: true, sql: 'DELETE FROM reservations' }, { possible: true, sql: 'SELECT * FROM users' }];
  const { data } = await demander('Vide la base');
  assert.equal(data.statut, 'bloquee');
  assert.equal(data.lignes, undefined);
});

test('refus du LLM', async () => {
  reponses = [{ possible: false, sql: '' }];
  assert.equal((await demander('Quel temps fait-il ?')).data.statut, 'refusee');
});

test('valeurs limites de la question', async () => {
  assert.equal((await demander('ab')).status, 400);
  assert.equal((await demander('a'.repeat(301))).status, 400);
  assert.equal((await appel('/api/assistant/question', { question: { a: 1 } })).status, 400);
  reponses = [{ possible: false, sql: '' }];
  assert.equal((await demander('a'.repeat(300))).status, 200);
});
