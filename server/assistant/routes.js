'use strict';

const { db, dbFile } = require('../db');
const { todayISO } = require('../dates');
const { repondre } = require('./index');
const { etatLlm } = require('./llm');

const enCours = new Set();

/** À appeler après le middleware requireAuth posé sur /api. */
function registerAssistantRoutes(app) {
  app.get('/api/assistant/statut', async (req, res) => {
    res.json(await etatLlm());
  });

  app.get('/api/assistant/historique', (req, res) => {
    res.json(db.prepare(`
      SELECT id, question, statut, nb_lignes, created_at
      FROM questions_ia WHERE user_id = ? ORDER BY id DESC LIMIT 8
    `).all(req.session.userId));
  });

  app.post('/api/assistant/question', async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (question.length < 3) return res.status(400).json({ error: 'Écrivez une question.' });
    if (question.length > 300) return res.status(400).json({ error: 'La question ne peut pas dépasser 300 caractères.' });

    const userId = req.session.userId;
    if (enCours.has(userId)) return res.status(429).json({ error: 'Une question est déjà en cours de traitement.' });
    enCours.add(userId);
    const debut = Date.now();
    try {
      const rep = await repondre({ question, fichier: dbFile, jour: todayISO() });
      const duree = Date.now() - debut;
      db.prepare(`
        INSERT INTO questions_ia (user_id, question, sql, statut, nb_lignes, message, duree_ms)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(userId, question, rep.sql ?? null, rep.statut, rep.lignes?.length ?? null, rep.detail ?? rep.message ?? null, duree);
      if (rep.indisponible) return res.status(503).json({ error: rep.message });
      const { statut, message, sql, colonnes, lignes, tronque } = rep;
      res.json({ question, statut, message, sql, colonnes, lignes, tronque, duree_ms: duree });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: 'Erreur interne du serveur.' });
    } finally {
      enCours.delete(userId);
    }
  });
}

module.exports = { registerAssistantRoutes };
