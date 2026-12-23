'use strict';

/**
 * Espace client : les seules routes ouvertes à un compte client.
 * Le client_id vient toujours du compte connecté, jamais de la requête.
 */

const { db } = require('./db');
const { avecPhotos } = require('./photos');
const { todayISO, isIsoDate, nightsBetween } = require('./dates');

const MAX_EN_ATTENTE = 3;

const COLONNES_SEJOUR = `id, reference, chambre_numero, chambre_type, date_arrivee, date_depart,
  nb_personnes, statut, montant_total`;

function registerClientRoutes(app, { route, fail, asId, readReservation, validateReservation, creerReservation }) {
  const monSejour = (id, clientId) => db.prepare(
    `SELECT ${COLONNES_SEJOUR} FROM vue_sejours WHERE id = ? AND client_id = ?`
  ).get(id, clientId);

  function erreurDates(arrivee, depart) {
    if (!isIsoDate(arrivee) || !isIsoDate(depart)) return 'Indiquez une arrivée et un départ valides.';
    if (arrivee < todayISO()) return "L'arrivée ne peut pas être dans le passé.";
    if (depart <= arrivee) return "Le départ doit être après l'arrivée.";
    if (nightsBetween(arrivee, depart) > 60) return 'Un séjour ne peut pas dépasser 60 nuits.';
    return null;
  }

  app.get('/api/client/chambres', route((req, res) => {
    const { arrivee, depart } = req.query;
    const erreur = erreurDates(arrivee, depart);
    if (erreur) return fail(res, 400, erreur);
    // Seules les chambres libres sont renvoyées : rien sur les séjours des autres clients.
    res.json(avecPhotos(db.prepare(`
      SELECT id, numero, type, etage, capacite, prix_nuit, description, equipements
      FROM chambres ch
      WHERE statut = 'disponible' AND NOT EXISTS (
        SELECT 1 FROM reservations r
        WHERE r.chambre_id = ch.id AND r.statut != 'annulee'
          AND r.date_arrivee < ? AND r.date_depart > ?
      )
      ORDER BY CAST(numero AS INTEGER), numero
    `).all(depart, arrivee)));
  }));

  app.get('/api/client/reservations', route((req, res) => {
    res.json(db.prepare(`
      SELECT ${COLONNES_SEJOUR} FROM vue_sejours WHERE client_id = ? ORDER BY id DESC
    `).all(req.user.client_id));
  }));

  app.post('/api/client/reservations', route((req, res) => {
    const { chambre_id, date_arrivee, date_depart, nb_personnes } = req.body || {};
    const payload = readReservation({
      chambre_id, date_arrivee, date_depart, nb_personnes, client_id: req.user.client_id, statut: 'en_attente',
    });
    if (payload.error) return fail(res, 400, payload.error);
    const erreur = erreurDates(payload.date_arrivee, payload.date_depart);
    if (erreur) return fail(res, 400, erreur);
    const enAttente = Number(db.prepare(
      "SELECT COUNT(*) AS n FROM reservations WHERE client_id = ? AND statut = 'en_attente'"
    ).get(req.user.client_id).n);
    if (enAttente >= MAX_EN_ATTENTE) {
      return fail(res, 409, `Vous avez déjà ${MAX_EN_ATTENTE} demandes en attente. Attendez la réponse de l'hôtel ou annulez-en une.`);
    }
    const check = validateReservation(payload, null);
    // Le message d'origine cite la référence et le nom de l'autre client.
    if (check.status === 409) return fail(res, 409, "Cette chambre n'est plus disponible sur ces dates.");
    if (check.error) return fail(res, check.status, check.error);
    res.status(201).json(monSejour(creerReservation(payload, check), req.user.client_id));
  }));

  app.post('/api/client/reservations/:id/annuler', route((req, res) => {
    const id = asId(req.params.id);
    const sejour = id && monSejour(id, req.user.client_id);
    if (!sejour) return fail(res, 404, 'Réservation introuvable.');
    if (sejour.statut !== 'en_attente') {
      return fail(res, 409, "Seule une demande en attente peut être annulée ici. Contactez l'hôtel.");
    }
    db.prepare("UPDATE reservations SET statut = 'annulee' WHERE id = ?").run(id);
    res.json(monSejour(id, req.user.client_id));
  }));
}

module.exports = { registerClientRoutes };
