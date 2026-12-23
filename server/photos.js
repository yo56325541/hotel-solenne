'use strict';

/**
 * Photos des chambres, enregistrées dans la base.
 * Sans photo, une photo d'illustration du type de chambre est affichée (voir docs/CREDITS_PHOTOS.md).
 */

const express = require('express');
const { db } = require('./db');

const TAILLE_MAX = '2mb'; // le navigateur réduit l'image avant l'envoi
const ILLUSTRATIONS = new Set(['simple', 'double', 'twin', 'suite', 'familiale', 'prestige']);

function photoDe({ id, type }, version) {
  if (version) return { photo: `/api/photos/${id}?v=${version}`, photo_ajoutee: true };
  const nom = String(type).toLowerCase();
  return { photo: `/img/chambres/${ILLUSTRATIONS.has(nom) ? nom : 'double'}.jpg`, photo_ajoutee: false };
}

/** Ajoute l'adresse de la photo à une ou plusieurs chambres. */
function avecPhotos(chambres) {
  const versions = new Map(db.prepare('SELECT chambre_id, version FROM photos_chambres').all().map((p) => [p.chambre_id, p.version]));
  return chambres.map((ch) => ({ ...ch, ...photoDe(ch, versions.get(ch.id)) }));
}

/** Types de chambres et prix de départ, pour la page d'accueil : aucune donnée de réservation. */
function registerTypesPublics(app, { route }) {
  app.get('/types-chambres', route((req, res) => {
    res.json(db.prepare(`
      SELECT type, MIN(prix_nuit) AS prix_min, MAX(capacite) AS capacite_max
      FROM chambres WHERE statut = 'disponible' GROUP BY type ORDER BY prix_min
    `).all().map((t) => ({ ...t, photo: photoDe(t).photo })));
  }));
}

/** Lecture : ouverte à tout compte connecté, client compris. */
function registerPhotoLecture(app, { route, fail, asId }) {
  app.get('/api/photos/:id', route((req, res) => {
    const id = asId(req.params.id);
    const photo = id && db.prepare('SELECT contenu FROM photos_chambres WHERE chambre_id = ?').get(id);
    if (!photo) return fail(res, 404, 'Photo introuvable.');
    res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
    res.send(Buffer.from(photo.contenu));
  }));
}

/** Modification : à enregistrer après le contrôle administrateur. */
function registerPhotoGestion(app, { route, fail, asId }) {
  const chambre = (req) => {
    const id = asId(req.params.id);
    return id && db.prepare('SELECT id, type FROM chambres WHERE id = ?').get(id);
  };

  app.put('/api/chambres/:id/photo', express.raw({ type: 'image/jpeg', limit: TAILLE_MAX }), route((req, res) => {
    const ch = chambre(req);
    if (!ch) return fail(res, 404, 'Chambre introuvable.');
    const image = req.body;
    // Le contenu est contrôlé, pas seulement le type annoncé.
    if (!Buffer.isBuffer(image) || image.length < 4 || image.readUIntBE(0, 3) !== 0xffd8ff) {
      return fail(res, 400, 'La photo doit être une image JPEG.');
    }
    db.prepare(`
      INSERT INTO photos_chambres (chambre_id, contenu, version) VALUES (?, ?, ?)
      ON CONFLICT (chambre_id) DO UPDATE SET contenu = excluded.contenu, version = excluded.version
    `).run(ch.id, image, Date.now());
    res.json(avecPhotos([ch])[0]);
  }));

  app.delete('/api/chambres/:id/photo', route((req, res) => {
    const ch = chambre(req);
    if (!ch) return fail(res, 404, 'Chambre introuvable.');
    db.prepare('DELETE FROM photos_chambres WHERE chambre_id = ?').run(ch.id);
    res.json(avecPhotos([ch])[0]);
  }));
}

module.exports = { avecPhotos, registerTypesPublics, registerPhotoLecture, registerPhotoGestion };
