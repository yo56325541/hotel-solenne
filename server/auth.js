'use strict';

const bcrypt = require('bcryptjs');
const { db } = require('./db');

/**
 * Initialise la table des utilisateurs si elle n'existe pas.
 */
function initUsers() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nom TEXT NOT NULL,
      prenom TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'client',
      client_id INTEGER REFERENCES clients(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  // Bases créées avant l'espace client : les comptes existants gardent leur rôle.
  const colonnes = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!colonnes.includes('client_id')) {
    db.exec('ALTER TABLE users ADD COLUMN client_id INTEGER REFERENCES clients(id)');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_client ON users (client_id)');
}

/** Le compte est relu à chaque requête : un changement de rôle s'applique immédiatement. */
function compteConnecte(req) {
  if (!req.session || !req.session.userId) return null;
  return db.prepare('SELECT id, nom, prenom, email, role, client_id FROM users WHERE id = ?').get(req.session.userId) || null;
}

/**
 * Middleware : refuse la requête si la session n'est pas authentifiée.
 */
function requireAuth(req, res, next) {
  req.user = compteConnecte(req);
  if (req.user) return next();
  return res.status(401).json({ error: 'Non authentifié. Veuillez vous connecter.', redirect: '/login.html' });
}

function requireAdmin(req, res, next) {
  if (req.user.role === 'admin') return next();
  return res.status(403).json({ error: "Accès réservé à l'administration de l'hôtel." });
}

function requireClient(req, res, next) {
  if (req.user.role === 'client' && req.user.client_id) return next();
  return res.status(403).json({ error: 'Accès réservé aux clients.' });
}

/**
 * Enregistre les routes d'authentification sur l'app Express.
 */
function registerAuthRoutes(app) {
  // Inscription : crée toujours un client, jamais un administrateur
  app.post('/auth/register', async (req, res) => {
    try {
      const nom    = String(req.body.nom    || '').trim().slice(0, 80);
      const prenom = String(req.body.prenom || '').trim().slice(0, 80);
      const email  = String(req.body.email  || '').trim().toLowerCase().slice(0, 120);
      const pwd    = String(req.body.password || '');

      if (!nom || !prenom)        return res.status(400).json({ error: 'Le nom et le prénom sont obligatoires.' });
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
      if (pwd.length < 6)         return res.status(400).json({ error: 'Le mot de passe doit comporter au moins 6 caractères.' });

      const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
      if (exists) return res.status(409).json({ error: 'Cet e-mail est déjà utilisé.' });

      // L'adresse n'est pas vérifiée : rattacher une fiche existante donnerait à n'importe qui les séjours d'un autre.
      if (db.prepare('SELECT id FROM clients WHERE lower(email) = ?').get(email)) {
        return res.status(409).json({ error: "Cet e-mail est déjà enregistré par l'hôtel. Contactez la réception." });
      }

      const hash = await bcrypt.hash(pwd, 10);
      let userId;
      db.exec('BEGIN');
      try {
        const fiche = db.prepare('INSERT INTO clients (nom, prenom, email) VALUES (?, ?, ?)').run(nom, prenom, email);
        userId = Number(db.prepare(
          "INSERT INTO users (nom, prenom, email, password_hash, role, client_id) VALUES (?, ?, ?, ?, 'client', ?)"
        ).run(nom, prenom, email, hash, fiche.lastInsertRowid).lastInsertRowid);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      const user = db.prepare('SELECT id, nom, prenom, email, role FROM users WHERE id = ?').get(userId);
      req.session.userId   = user.id;
      res.status(201).json({ ok: true, user: { id: user.id, nom: user.nom, prenom: user.prenom, email: user.email, role: user.role } });
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (msg.includes('UNIQUE') && msg.includes('.email')) {
        return res.status(409).json({ error: 'Cet e-mail est déjà utilisé.' });
      }
      console.error(err);
      res.status(500).json({ error: 'Erreur interne du serveur.' });
    }
  });

  // Connexion
  app.post('/auth/login', async (req, res) => {
    try {
      const email = String(req.body.email   || '').trim().toLowerCase();
      const pwd   = String(req.body.password || '');

      if (!email || !pwd) return res.status(400).json({ error: 'E-mail et mot de passe requis.' });

      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (!user) return res.status(401).json({ error: 'E-mail ou mot de passe incorrect.' });

      const ok = await bcrypt.compare(pwd, user.password_hash);
      if (!ok) return res.status(401).json({ error: 'E-mail ou mot de passe incorrect.' });

      req.session.userId   = user.id;
      res.json({ ok: true, user: { id: user.id, nom: user.nom, prenom: user.prenom, email: user.email, role: user.role } });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erreur interne du serveur.' });
    }
  });

  // Déconnexion
  app.post('/auth/logout', (req, res) => {
    req.session.destroy(() => {
      res.json({ ok: true });
    });
  });

  // Statut de la session (utilisé par le front pour vérifier si connecté)
  app.get('/auth/me', (req, res) => {
    const user = compteConnecte(req);
    if (!user) return res.status(401).json({ authenticated: false });
    res.json({
      authenticated: true,
      user: {
        id:     user.id,
        nom:    `${user.prenom} ${user.nom}`,
        role:   user.role,
      },
    });
  });
}

module.exports = { initUsers, requireAuth, requireAdmin, requireClient, registerAuthRoutes };
