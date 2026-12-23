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
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
}

/**
 * Middleware : redirige vers /login.html si la session n'est pas authentifiée.
 */
function requireAuth(req, res, next) {
  if (req.session && req.session.userId) return next();
  return res.status(401).json({ error: 'Non authentifié. Veuillez vous connecter.', redirect: '/login.html' });
}

/**
 * Enregistre les routes d'authentification sur l'app Express.
 */
function registerAuthRoutes(app) {
  // Inscription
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

      const hash = await bcrypt.hash(pwd, 10);
      const info = db.prepare(
        'INSERT INTO users (nom, prenom, email, password_hash) VALUES (?, ?, ?, ?)'
      ).run(nom, prenom, email, hash);

      const user = db.prepare('SELECT id, nom, prenom, email, role FROM users WHERE id = ?').get(Number(info.lastInsertRowid));
      req.session.userId   = user.id;
      req.session.userNom  = user.prenom + ' ' + user.nom;
      req.session.userRole = user.role;
      res.status(201).json({ ok: true, user: { id: user.id, nom: user.nom, prenom: user.prenom, email: user.email, role: user.role } });
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      if (msg.includes('UNIQUE') && msg.includes('users.email')) {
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
      req.session.userNom  = user.prenom + ' ' + user.nom;
      req.session.userRole = user.role;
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
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ authenticated: false });
    }
    res.json({
      authenticated: true,
      user: {
        id:     req.session.userId,
        nom:    req.session.userNom,
        role:   req.session.userRole,
      },
    });
  });
}

module.exports = { initUsers, requireAuth, registerAuthRoutes };
