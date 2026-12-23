'use strict';

/**
 * API Hôtel Solenne
 * Clients, chambres, réservations, tableau de bord et rapport d'occupation.
 * Les contraintes simples vivent dans database/schema.sql.
 * Le chevauchement, la capacité et la maintenance sont vérifiés ici.
 */

const path = require('path');
const express = require('express');
const session = require('express-session');
const { db, dbFile, init, syncStatuses } = require('./db');
const { buildReport } = require('./report');
const { initUsers, requireAuth, requireAdmin, requireClient, registerAuthRoutes } = require('./auth');
const { registerAssistantRoutes } = require('./assistant/routes');
const { registerClientRoutes } = require('./client');
const { avecPhotos, registerTypesPublics, registerPhotoLecture, registerPhotoGestion } = require('./photos');
const {
  todayISO,
  addDays,
  isIsoDate,
  nightsBetween,
  formatDateFr,
  round2,
  monthBounds,
} = require('./dates');

init();
initUsers();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '10kb' }));

// Sessions
app.use(session({
  secret: process.env.SESSION_SECRET || 'hotel-solenne-secret-2026',
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, maxAge: 8 * 60 * 60 * 1000 }, // 8 h
}));

// Routes d'authentification (publiques)
registerAuthRoutes(app);
registerTypesPublics(app, { route });

// Toutes les routes /api nécessitent une session valide
app.use('/api', requireAuth, (req, res, next) => {
  syncStatuses();
  next();
});

// Un client n'atteint que /api/client et les photos. Toute autre route, présente ou future, est réservée aux administrateurs.
registerPhotoLecture(app, { route, fail, asId });
app.use('/api/client', requireClient);
registerClientRoutes(app, { route, fail, asId, readReservation, validateReservation, creerReservation });
app.use('/api/client', (req, res) => fail(res, 404, 'Ressource introuvable.'));
app.use('/api', requireAdmin);
registerPhotoGestion(app, { route, fail, asId });

const STATUTS = new Set(['en_attente', 'confirmee', 'terminee', 'annulee']);
const STATUTS_CHAMBRE = new Set(['disponible', 'maintenance']);

function fail(res, status, error) {
  res.status(status).json({ error });
}

function route(fn) {
  return (req, res, next) => {
    try {
      fn(req, res, next);
    } catch (err) {
      handleDbError(res, err);
    }
  };
}

function handleDbError(res, err) {
  const msg = String(err && err.message ? err.message : err);
  if (msg.includes('UNIQUE') && msg.includes('clients.email')) {
    return fail(res, 409, 'Cet e-mail est déjà utilisé.');
  }
  if (msg.includes('UNIQUE') && msg.includes('chambres.numero')) {
    return fail(res, 409, 'Ce numéro de chambre existe déjà.');
  }
  if (msg.includes('UNIQUE') && msg.includes('reservations.reference')) {
    return fail(res, 409, 'Référence de réservation en doublon.');
  }
  console.error(err);
  return fail(res, 500, 'Erreur interne du serveur.');
}

function text(value, max) {
  const clean = String(value ?? '').trim();
  if (!clean) return null;
  return clean.slice(0, max);
}

function asId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function countOf(sql, ...params) {
  return Number(db.prepare(sql).get(...params).n);
}

function findOverlap(chambreId, arrivee, depart, excludeId) {
  return db.prepare(`
    SELECT r.reference, r.date_arrivee, r.date_depart,
           c.prenom || ' ' || c.nom AS client
    FROM reservations r
    JOIN clients c ON c.id = r.client_id
    WHERE r.chambre_id = ?
      AND r.statut != 'annulee'
      AND r.date_arrivee < ?
      AND r.date_depart > ?
      AND (? IS NULL OR r.id != ?)
    LIMIT 1
  `).get(chambreId, depart, arrivee, excludeId, excludeId);
}

function sejoursLies(column, id) {
  return db.prepare(`
    SELECT id, reference, date_arrivee, date_depart, statut, montant_total,
           chambre_numero, client_nom
    FROM vue_sejours
    WHERE ${column} = ?
    ORDER BY id DESC
  `).all(id);
}

app.get('/api/health', route((req, res) => {
  res.json({ ok: true });
}));

app.get('/api/clients', route((req, res) => {
  res.json(db.prepare(`
    SELECT c.*,
      (SELECT COUNT(*) FROM reservations r WHERE r.client_id = c.id) AS nb_reservations,
      (SELECT COALESCE(SUM(montant_total), 0) FROM reservations r
        WHERE r.client_id = c.id AND r.statut != 'annulee') AS total_depense
    FROM clients c
    ORDER BY c.nom, c.prenom
  `).all());
}));

app.get('/api/clients/:id', route((req, res) => {
  const id = asId(req.params.id);
  const client = id && db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
  if (!client) return fail(res, 404, 'Client introuvable.');
  res.json({ ...client, sejours: sejoursLies('client_id', id) });
}));

app.post('/api/clients', route((req, res) => {
  const payload = readClient(req.body);
  if (payload.error) return fail(res, 400, payload.error);
  const info = db.prepare(`
    INSERT INTO clients (nom, prenom, email, telephone, adresse, ville)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(payload.nom, payload.prenom, payload.email, payload.telephone, payload.adresse, payload.ville);
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json(client);
}));

app.put('/api/clients/:id', route((req, res) => {
  const id = asId(req.params.id);
  if (!id || !db.prepare('SELECT id FROM clients WHERE id = ?').get(id)) {
    return fail(res, 404, 'Client introuvable.');
  }
  const payload = readClient(req.body);
  if (payload.error) return fail(res, 400, payload.error);
  db.prepare(`
    UPDATE clients
    SET nom = ?, prenom = ?, email = ?, telephone = ?, adresse = ?, ville = ?
    WHERE id = ?
  `).run(payload.nom, payload.prenom, payload.email, payload.telephone, payload.adresse, payload.ville, id);
  res.json(db.prepare('SELECT * FROM clients WHERE id = ?').get(id));
}));

app.delete('/api/clients/:id', route((req, res) => {
  const id = asId(req.params.id);
  if (!id || !db.prepare('SELECT id FROM clients WHERE id = ?').get(id)) {
    return fail(res, 404, 'Client introuvable.');
  }
  const used = countOf('SELECT COUNT(*) AS n FROM reservations WHERE client_id = ?', id);
  if (used > 0) {
    return fail(res, 409, 'Ce client a des réservations. Supprimez-les avant de retirer la fiche.');
  }
  db.prepare("DELETE FROM users WHERE client_id = ? AND role = 'client'").run(id);
  db.prepare('UPDATE users SET client_id = NULL WHERE client_id = ?').run(id);
  db.prepare('DELETE FROM clients WHERE id = ?').run(id);
  res.json({ ok: true });
}));

app.get('/api/chambres', route((req, res) => {
  const today = todayISO();
  const rooms = db.prepare(`
    SELECT ch.*,
      (SELECT c.prenom || ' ' || c.nom
       FROM reservations r
       JOIN clients c ON c.id = r.client_id
       WHERE r.chambre_id = ch.id
         AND r.statut = 'confirmee'
         AND r.date_arrivee <= ?
         AND r.date_depart > ?
       LIMIT 1) AS occupant,
      (SELECT COUNT(*) FROM reservations r WHERE r.chambre_id = ch.id) AS nb_reservations
    FROM chambres ch
    ORDER BY CAST(ch.numero AS INTEGER), ch.numero
  `).all(today, today);

  const { arrivee, depart, exclude } = req.query;
  const hasRange = Boolean(arrivee || depart);
  if (hasRange && (!isIsoDate(arrivee) || !isIsoDate(depart) || depart <= arrivee)) {
    return fail(res, 400, 'Indiquez une arrivée et un départ valides.');
  }
  const excludeId = exclude ? asId(exclude) : null;
  if (exclude && !excludeId) return fail(res, 400, 'Réservation à exclure invalide.');

  res.json(avecPhotos(rooms).map((room) => {
    let conflit = null;
    let libre = room.statut === 'disponible';
    if (room.statut === 'maintenance') {
      conflit = 'En maintenance';
      libre = false;
    } else if (hasRange) {
      const overlap = findOverlap(room.id, arrivee, depart, excludeId);
      if (overlap) {
        libre = false;
        conflit = `Réservée du ${formatDateFr(overlap.date_arrivee)} au ${formatDateFr(overlap.date_depart)} (${overlap.reference})`;
      }
    }
    return { ...room, libre, conflit, occupee: Boolean(room.occupant) };
  }));
}));

app.get('/api/chambres/:id', route((req, res) => {
  const id = asId(req.params.id);
  const room = id && db.prepare('SELECT * FROM chambres WHERE id = ?').get(id);
  if (!room) return fail(res, 404, 'Chambre introuvable.');
  res.json({ ...avecPhotos([room])[0], sejours: sejoursLies('chambre_id', id) });
}));

app.post('/api/chambres', route((req, res) => {
  const payload = readRoom(req.body);
  if (payload.error) return fail(res, 400, payload.error);
  const info = db.prepare(`
    INSERT INTO chambres (numero, type, etage, capacite, prix_nuit, statut, description, equipements)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    payload.numero, payload.type, payload.etage, payload.capacite,
    payload.prix_nuit, payload.statut, payload.description, payload.equipements
  );
  res.status(201).json(db.prepare('SELECT * FROM chambres WHERE id = ?').get(Number(info.lastInsertRowid)));
}));

app.put('/api/chambres/:id', route((req, res) => {
  const id = asId(req.params.id);
  if (!id || !db.prepare('SELECT id FROM chambres WHERE id = ?').get(id)) {
    return fail(res, 404, 'Chambre introuvable.');
  }
  const payload = readRoom(req.body);
  if (payload.error) return fail(res, 400, payload.error);
  if (payload.statut === 'maintenance') {
    const today = todayISO();
    const active = db.prepare(`
      SELECT reference FROM reservations
      WHERE chambre_id = ?
        AND statut IN ('confirmee', 'en_attente')
        AND date_depart > ?
      LIMIT 1
    `).get(id, today);
    if (active) {
      return fail(res, 409, `Impossible : la réservation ${active.reference} est encore active.`);
    }
  }
  db.prepare(`
    UPDATE chambres
    SET numero = ?, type = ?, etage = ?, capacite = ?, prix_nuit = ?, statut = ?, description = ?, equipements = ?
    WHERE id = ?
  `).run(
    payload.numero, payload.type, payload.etage, payload.capacite,
    payload.prix_nuit, payload.statut, payload.description, payload.equipements, id
  );
  res.json(db.prepare('SELECT * FROM chambres WHERE id = ?').get(id));
}));

app.delete('/api/chambres/:id', route((req, res) => {
  const id = asId(req.params.id);
  if (!id || !db.prepare('SELECT id FROM chambres WHERE id = ?').get(id)) {
    return fail(res, 404, 'Chambre introuvable.');
  }
  const used = countOf('SELECT COUNT(*) AS n FROM reservations WHERE chambre_id = ?', id);
  if (used > 0) {
    return fail(res, 409, 'Cette chambre a des réservations. Supprimez-les avant de retirer la chambre.');
  }
  db.prepare('DELETE FROM chambres WHERE id = ?').run(id);
  res.json({ ok: true });
}));

app.get('/api/reservations', route((req, res) => {
  res.json(db.prepare(`
    SELECT * FROM vue_sejours
    ORDER BY date_arrivee DESC, id DESC
  `).all());
}));

app.get('/api/reservations/:id', route((req, res) => {
  const id = asId(req.params.id);
  const row = id && db.prepare('SELECT * FROM vue_sejours WHERE id = ?').get(id);
  if (!row) return fail(res, 404, 'Réservation introuvable.');
  res.json(row);
}));

app.post('/api/reservations', route((req, res) => {
  const payload = readReservation(req.body);
  if (payload.error) return fail(res, 400, payload.error);
  const check = validateReservation(payload, null);
  if (check.error) return fail(res, check.status, check.error);
  res.status(201).json(db.prepare('SELECT * FROM vue_sejours WHERE id = ?').get(creerReservation(payload, check)));
}));

/** Enregistre un séjour déjà validé et renvoie son identifiant. */
function creerReservation(payload, check) {
  const year = todayISO().slice(0, 4);
  const next = Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS n FROM reservations').get().n) + 1;
  const reference = `RES-${year}-${String(next).padStart(4, '0')}`;
  const info = db.prepare(`
    INSERT INTO reservations (
      reference, client_id, chambre_id, date_arrivee, date_depart,
      nb_personnes, statut, prix_nuit, montant_total, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    reference, payload.client_id, payload.chambre_id, payload.date_arrivee, payload.date_depart,
    payload.nb_personnes, payload.statut, check.prix_nuit, check.montant_total, payload.notes
  );
  return Number(info.lastInsertRowid);
}

app.put('/api/reservations/:id', route((req, res) => {
  const id = asId(req.params.id);
  const existing = id && db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
  if (!existing) return fail(res, 404, 'Réservation introuvable.');
  const payload = readReservation(req.body);
  if (payload.error) return fail(res, 400, payload.error);
  const check = validateReservation(payload, id, existing);
  if (check.error) return fail(res, check.status, check.error);
  db.prepare(`
    UPDATE reservations
    SET client_id = ?, chambre_id = ?, date_arrivee = ?, date_depart = ?,
        nb_personnes = ?, statut = ?, prix_nuit = ?, montant_total = ?, notes = ?
    WHERE id = ?
  `).run(
    payload.client_id, payload.chambre_id, payload.date_arrivee, payload.date_depart,
    payload.nb_personnes, payload.statut, check.prix_nuit, check.montant_total, payload.notes, id
  );
  res.json(db.prepare('SELECT * FROM vue_sejours WHERE id = ?').get(id));
}));

app.post('/api/reservations/:id/annuler', route((req, res) => {
  const id = asId(req.params.id);
  const row = id && db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
  if (!row) return fail(res, 404, 'Réservation introuvable.');
  if (row.statut === 'annulee') return fail(res, 409, 'Cette réservation est déjà annulée.');
  if (row.statut === 'terminee') return fail(res, 409, 'Un séjour terminé ne peut pas être annulé.');
  db.prepare(`UPDATE reservations SET statut = 'annulee' WHERE id = ?`).run(id);
  res.json(db.prepare('SELECT * FROM vue_sejours WHERE id = ?').get(id));
}));

app.delete('/api/reservations/:id', route((req, res) => {
  const id = asId(req.params.id);
  if (!id || !db.prepare('SELECT id FROM reservations WHERE id = ?').get(id)) {
    return fail(res, 404, 'Réservation introuvable.');
  }
  db.prepare('DELETE FROM reservations WHERE id = ?').run(id);
  res.json({ ok: true });
}));

app.get('/api/dashboard', route((req, res) => {
  const today = todayISO();
  const horizon = addDays(today, 7);
  const bounds = monthBounds(today);
  const mois = buildReport({ du: bounds.du, au: bounds.au, chambreId: null });

  const enCours = db.prepare(`
    SELECT * FROM vue_sejours
    WHERE statut = 'confirmee' AND date_arrivee <= ? AND date_depart > ?
    ORDER BY date_depart
  `).all(today, today).map((row) => ({
    ...row,
    nuits_restantes: nightsBetween(today, row.date_depart),
  }));

  const arrivees = db.prepare(`
    SELECT * FROM vue_sejours
    WHERE statut IN ('confirmee', 'en_attente')
      AND date_arrivee >= ? AND date_arrivee <= ?
    ORDER BY date_arrivee
  `).all(today, horizon);

  const recentes = db.prepare(`
    SELECT * FROM vue_sejours
    ORDER BY id DESC
    LIMIT 6
  `).all();

  res.json({
    date: today,
    clients: countOf('SELECT COUNT(*) AS n FROM clients'),
    chambres: countOf('SELECT COUNT(*) AS n FROM chambres'),
    maintenance: countOf(`SELECT COUNT(*) AS n FROM chambres WHERE statut = 'maintenance'`),
    occupees: enCours.length,
    libres: countOf(`
      SELECT COUNT(*) AS n FROM chambres
      WHERE statut = 'disponible'
        AND id NOT IN (
          SELECT chambre_id FROM reservations
          WHERE statut = 'confirmee' AND date_arrivee <= ? AND date_depart > ?
        )
    `, today, today),
    aVenir: countOf(`
      SELECT COUNT(*) AS n FROM reservations
      WHERE statut IN ('confirmee', 'en_attente') AND date_arrivee > ?
    `, today),
    enAttente: countOf(`SELECT COUNT(*) AS n FROM reservations WHERE statut = 'en_attente'`),
    caMois: mois.indicateurs.ca,
    nuiteesMois: mois.indicateurs.nuitees,
    tauxMois: mois.indicateurs.tauxOccupation,
    enCours,
    arrivees,
    recentes,
  });
}));

app.get('/api/rapport', route((req, res) => {
  const bounds = monthBounds(todayISO());
  const du = req.query.du || bounds.du;
  const au = req.query.au || bounds.au;
  if (!isIsoDate(du) || !isIsoDate(au) || au < du) {
    return fail(res, 400, 'La période est invalide.');
  }
  const jours = nightsBetween(du, addDays(au, 1));
  if (jours > 366) return fail(res, 400, 'La période ne peut pas dépasser 366 jours.');
  const chambreId = req.query.chambre_id ? asId(req.query.chambre_id) : null;
  if (req.query.chambre_id && !chambreId) return fail(res, 400, 'Chambre invalide.');
  const report = buildReport({ du, au, chambreId });
  if (report.error) return fail(res, report.status || 400, report.error);
  res.json(report);
}));

function readClient(body = {}) {
  const prenom = text(body.prenom, 80);
  const nom = text(body.nom, 80);
  const email = text(body.email, 120);
  if (!prenom || !nom) return { error: 'Le prénom et le nom sont obligatoires.' };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Indiquez un e-mail valide.' };
  }
  return {
    prenom,
    nom,
    email: email.toLowerCase(),
    telephone: text(body.telephone, 30),
    adresse: text(body.adresse, 160),
    ville: text(body.ville, 80),
  };
}

function readRoom(body = {}) {
  const numero = text(body.numero, 10);
  const type = text(body.type, 40);
  const etage = Number(body.etage);
  const capacite = Number(body.capacite);
  const prix = round2(body.prix_nuit);
  const statut = String(body.statut || 'disponible');
  if (!numero) return { error: 'Le numéro de chambre est obligatoire.' };
  if (!type) return { error: 'Le type de chambre est obligatoire.' };
  if (!Number.isInteger(etage) || etage < 0 || etage > 40) return { error: "L'étage est invalide." };
  if (!Number.isInteger(capacite) || capacite < 1 || capacite > 12) {
    return { error: 'La capacité doit être comprise entre 1 et 12.' };
  }
  if (!Number.isFinite(prix) || prix <= 0 || prix > 10000) return { error: 'Le prix par nuit est invalide.' };
  if (!STATUTS_CHAMBRE.has(statut)) return { error: 'Statut de chambre invalide.' };
  return {
    numero,
    type,
    etage,
    capacite,
    prix_nuit: prix,
    statut,
    description: text(body.description, 400),
    equipements: text(body.equipements, 200),
  };
}

function readReservation(body = {}) {
  const clientId = asId(body.client_id);
  const chambreId = asId(body.chambre_id);
  const personnes = Number(body.nb_personnes);
  const statut = String(body.statut || 'confirmee');
  if (!clientId) return { error: 'Choisissez un client.' };
  if (!chambreId) return { error: 'Choisissez une chambre disponible.' };
  if (!Number.isInteger(personnes) || personnes < 1 || personnes > 12) {
    return { error: 'Le nombre de personnes est invalide.' };
  }
  if (!STATUTS.has(statut)) return { error: 'Statut de réservation invalide.' };
  return {
    client_id: clientId,
    chambre_id: chambreId,
    date_arrivee: String(body.date_arrivee || ''),
    date_depart: String(body.date_depart || ''),
    nb_personnes: personnes,
    statut,
    notes: text(body.notes, 500),
  };
}

function validateReservation(payload, excludeId, existing) {
  if (!isIsoDate(payload.date_arrivee) || !isIsoDate(payload.date_depart)) {
    return { status: 400, error: 'Les dates sont invalides.' };
  }
  const nuits = nightsBetween(payload.date_arrivee, payload.date_depart);
  if (nuits <= 0) return { status: 400, error: "Le départ doit être après l'arrivée." };
  if (nuits > 60) return { status: 400, error: 'Un séjour ne peut pas dépasser 60 nuits.' };
  if (!db.prepare('SELECT id FROM clients WHERE id = ?').get(payload.client_id)) {
    return { status: 400, error: 'Client introuvable.' };
  }
  const chambre = db.prepare('SELECT * FROM chambres WHERE id = ?').get(payload.chambre_id);
  if (!chambre) return { status: 400, error: 'Chambre introuvable.' };
  if (payload.nb_personnes > chambre.capacite) {
    return {
      status: 400,
      error: `Cette chambre accueille ${chambre.capacite} personne${chambre.capacite > 1 ? 's' : ''} au maximum.`,
    };
  }
  if (chambre.statut === 'maintenance' && payload.statut !== 'annulee') {
    return { status: 409, error: 'Cette chambre est en maintenance et ne peut pas être réservée.' };
  }
  if (payload.statut !== 'annulee') {
    const overlap = findOverlap(payload.chambre_id, payload.date_arrivee, payload.date_depart, excludeId);
    if (overlap) {
      return {
        status: 409,
        error: `La chambre ${chambre.numero} est déjà prise du ${formatDateFr(overlap.date_arrivee)} au ${formatDateFr(overlap.date_depart)} (${overlap.reference}, ${overlap.client}).`,
      };
    }
  }
  const prix = existing && Number(existing.chambre_id) === chambre.id
    ? existing.prix_nuit
    : chambre.prix_nuit;
  return { prix_nuit: prix, montant_total: round2(prix * nuits) };
}

registerAssistantRoutes(app);

app.use('/api', (req, res) => {
  fail(res, 404, 'Ressource introuvable.');
});

// Page d'accueil : redirige vers landing.html (le front gère ensuite la session)
app.get('/', (req, res) => {
  res.redirect('/landing.html');
});

app.use(express.static(path.join(__dirname, '..', 'public')));

app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return fail(res, 400, 'JSON invalide.');
  }
  if (err.type === 'entity.too.large') return fail(res, 413, 'Envoi trop volumineux.');
  console.error(err);
  return fail(res, 500, 'Erreur interne du serveur.');
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Base de données : ${dbFile}`);
  console.log(`Hôtel Solenne : http://localhost:${port}`);
});
