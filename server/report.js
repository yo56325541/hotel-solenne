'use strict';

const { db } = require('./db');
const { addDays, nightsBetween, formatDateFr, formatMoney, round2 } = require('./dates');

function nightsInPeriod(arrivee, depart, du, au) {
  const start = arrivee > du ? arrivee : du;
  const endLimit = addDays(au, 1);
  const end = depart < endLimit ? depart : endLimit;
  const n = nightsBetween(start, end);
  return n > 0 ? n : 0;
}

function nuitLabel(n) {
  return `${n} nuit${n > 1 ? 's' : ''}`;
}

function buildReport({ du, au, chambreId }) {
  const rooms = db.prepare(`
    SELECT id, numero, type, statut, capacite, prix_nuit
    FROM chambres
    WHERE (? IS NULL OR id = ?)
    ORDER BY CAST(numero AS INTEGER), numero
  `).all(chambreId, chambreId);

  if (chambreId && rooms.length === 0) {
    return { error: 'Chambre introuvable.', status: 404 };
  }

  const jours = nightsBetween(du, addDays(au, 1));
  const stays = db.prepare(`
    SELECT
      r.*,
      c.prenom || ' ' || c.nom AS client_nom,
      ch.numero AS chambre_numero,
      ch.type AS chambre_type
    FROM reservations r
    JOIN clients c ON c.id = r.client_id
    JOIN chambres ch ON ch.id = r.chambre_id
    WHERE r.date_arrivee <= ?
      AND r.date_depart > ?
      AND (? IS NULL OR r.chambre_id = ?)
    ORDER BY r.date_arrivee, r.id
  `).all(au, du, chambreId, chambreId);

  const byRoom = new Map(rooms.map((room) => [room.id, []]));
  for (const stay of stays) {
    const nuitsPeriode = nightsInPeriod(stay.date_arrivee, stay.date_depart, du, au);
    if (nuitsPeriode <= 0) continue;
    const shaped = {
      id: stay.id,
      reference: stay.reference,
      client: stay.client_nom,
      client_id: stay.client_id,
      chambre_id: stay.chambre_id,
      chambre: stay.chambre_numero,
      type: stay.chambre_type,
      date_arrivee: stay.date_arrivee,
      date_depart: stay.date_depart,
      nuits_total: nightsBetween(stay.date_arrivee, stay.date_depart),
      nuits_periode: nuitsPeriode,
      prix_nuit: stay.prix_nuit,
      ca_periode: round2(nuitsPeriode * stay.prix_nuit),
      montant_total: stay.montant_total,
      statut: stay.statut,
      nb_personnes: stay.nb_personnes,
      notes: stay.notes,
    };
    if (byRoom.has(stay.chambre_id)) byRoom.get(stay.chambre_id).push(shaped);
  }

  const sejoursFermes = [];
  const sejoursEnAttente = [];
  const sejoursAnnules = [];
  const chambres = [];
  const chambresCalmes = [];

  for (const room of rooms) {
    const list = byRoom.get(room.id) || [];
    const fermes = list.filter((s) => s.statut === 'confirmee' || s.statut === 'terminee');
    const attente = list.filter((s) => s.statut === 'en_attente');
    const annules = list.filter((s) => s.statut === 'annulee');
    if (list.length === 0) {
      chambresCalmes.push({ numero: room.numero, type: room.type, statut: room.statut });
      continue;
    }

    const nuitees = fermes.reduce((sum, s) => sum + s.nuits_periode, 0);
    const ca = round2(fermes.reduce((sum, s) => sum + s.ca_periode, 0));
    chambres.push({
      numero: room.numero,
      type: room.type,
      statut: room.statut,
      nuitees,
      ca,
      intro: roomIntro(room, fermes, attente, annules, nuitees, ca),
      details: list.map(detailLine),
    });
    sejoursFermes.push(...fermes);
    sejoursEnAttente.push(...attente);
    sejoursAnnules.push(...annules);
  }

  const nuitees = sejoursFermes.reduce((sum, s) => sum + s.nuits_periode, 0);
  const ca = round2(sejoursFermes.reduce((sum, s) => sum + s.ca_periode, 0));
  const nuiteesEnAttente = sejoursEnAttente.reduce((sum, s) => sum + s.nuits_periode, 0);
  const caAnnule = round2(sejoursAnnules.reduce((sum, s) => sum + s.ca_periode, 0));

  let chambresVendables = 0;
  for (const room of rooms) {
    const firmNights = (byRoom.get(room.id) || [])
      .filter((s) => s.statut === 'confirmee' || s.statut === 'terminee')
      .reduce((sum, s) => sum + s.nuits_periode, 0);
    if (room.statut !== 'maintenance' || firmNights > 0) chambresVendables += 1;
  }
  const capaciteNuitees = chambresVendables * jours;
  const tauxOccupation = capaciteNuitees > 0
    ? Math.round((nuitees / capaciteNuitees) * 1000) / 10
    : null;

  const paragraphes = [];
  if (chambreId && rooms[0]) {
    paragraphes.push(`Ce rapport est limité à la chambre ${rooms[0].numero} (${rooms[0].type}).`);
  }
  if (sejoursFermes.length === 0) {
    paragraphes.push(`Du ${formatDateFr(du)} au ${formatDateFr(au)}, aucun séjour confirmé ou terminé ne touche cette période.`);
  } else {
    paragraphes.push(
      `Du ${formatDateFr(du)} au ${formatDateFr(au)} (${jours} nuit${jours > 1 ? 's' : ''} possibles), l'hôtel compte ${sejoursFermes.length} séjour${sejoursFermes.length > 1 ? 's' : ''} confirmé${sejoursFermes.length > 1 ? 's' : ''} ou terminé${sejoursFermes.length > 1 ? 's' : ''} qui touche${sejoursFermes.length > 1 ? 'nt' : ''} cette période.`
    );
  }
  if (sejoursFermes.length === 0) {
    paragraphes.push("Aucune nuitée n'est confirmée : le chiffre d'affaires de la période est de 0 € et le parc est resté libre, hors demandes éventuelles.");
  } else {
    const concernees = chambres
      .filter((room) => room.nuitees > 0)
      .map((room) => `${room.numero} (${nuitLabel(room.nuitees)}, ${formatMoney(room.ca)})`);
    const sujet = sejoursFermes.length > 1 ? 'Ces séjours représentent' : 'Ce séjour représente';
    paragraphes.push(
      `${sujet} ${nuitLabel(nuitees)} et ${formatMoney(ca)}. Le montant ne retient que les nuits réellement comprises dans la période, au prix figé lors de la réservation.`
    );
    if (concernees.length) {
      paragraphes.push(`Chambres occupées : ${concernees.join(', ')}.`);
    }
  }
  if (tauxOccupation === null) {
    paragraphes.push("Le taux d'occupation n'est pas calculé : aucune chambre commercialisable n'entre dans ce périmètre.");
  } else {
    paragraphes.push(
      `Le taux d'occupation est de ${formatTaux(tauxOccupation)} : ${nuitees} nuitée${nuitees > 1 ? 's' : ''} vendue${nuitees > 1 ? 's' : ''} sur ${capaciteNuitees} nuitées commercialisables (${chambresVendables} chambre${chambresVendables > 1 ? 's' : ''} × ${jours} nuit${jours > 1 ? 's' : ''}).`
    );
  }
  if (sejoursEnAttente.length === 1) {
    paragraphes.push(`1 demande reste en attente (${nuitLabel(nuiteesEnAttente)}). Elle bloque le calendrier sans entrer dans le taux ni dans le chiffre d'affaires.`);
  } else if (sejoursEnAttente.length > 1) {
    paragraphes.push(`${sejoursEnAttente.length} demandes restent en attente (${nuitLabel(nuiteesEnAttente)}). Elles bloquent le calendrier sans entrer dans le taux ni dans le chiffre d'affaires.`);
  } else {
    paragraphes.push('Aucune demande en attente ne tombe sur cette période.');
  }
  if (sejoursAnnules.length) {
    paragraphes.push(
      `${sejoursAnnules.length} annulation${sejoursAnnules.length > 1 ? 's' : ''} concerne${sejoursAnnules.length > 1 ? 'nt' : ''} la période, soit ${formatMoney(caAnnule)} de nuits non encaissées.`
    );
  } else {
    paragraphes.push('Aucune annulation ne concerne cette période.');
  }
  paragraphes.push(
    "Lecture des dates : la nuit d'arrivée est comptée, la nuit du jour de départ ne l'est pas. Une chambre en maintenance est retirée de la capacité, sauf si un séjour ferme y est encore rattaché."
  );

  const observations = [];
  const plusDemandee = [...chambres].filter((room) => room.nuitees > 0)
    .sort((a, b) => b.nuitees - a.nuitees || b.ca - a.ca || a.numero.localeCompare(b.numero, 'fr', { numeric: true }))[0];
  if (plusDemandee) {
    observations.push(`La chambre ${plusDemandee.numero} (${plusDemandee.type}) est la plus demandée : ${nuitLabel(plusDemandee.nuitees)} et ${formatMoney(plusDemandee.ca)}.`);
  }
  const parClient = new Map();
  for (const stay of sejoursFermes) {
    const current = parClient.get(stay.client) || { nuits: 0, ca: 0 };
    current.nuits += stay.nuits_periode;
    current.ca = round2(current.ca + stay.ca_periode);
    parClient.set(stay.client, current);
  }
  const topClient = [...parClient.entries()].sort((a, b) => b[1].nuits - a[1].nuits || b[1].ca - a[1].ca)[0];
  if (topClient) {
    observations.push(`${topClient[0]} totalise le plus de nuitées sur la période : ${nuitLabel(topClient[1].nuits)}, soit ${formatMoney(topClient[1].ca)}.`);
  }
  if (chambresCalmes.length) {
    observations.push(`Sans aucune réservation sur la période : ${chambresCalmes.map((room) => (room.statut === 'maintenance' ? `${room.numero} (en maintenance)` : room.numero)).join(', ')}.`);
  } else if (!chambreId) {
    observations.push('Toutes les chambres ont au moins une réservation, une demande ou une annulation sur la période.');
  }
  if (tauxOccupation !== null && tauxOccupation < 35) {
    observations.push(`À ${formatTaux(tauxOccupation)}, la période est calme : une large part du parc reste à vendre.`);
  } else if (tauxOccupation !== null && tauxOccupation < 70) {
    observations.push(`À ${formatTaux(tauxOccupation)}, l'activité est modérée.`);
  } else if (tauxOccupation !== null) {
    observations.push(`À ${formatTaux(tauxOccupation)}, la demande est forte sur la période.`);
  }
  if (sejoursFermes.length === 0) {
    observations.unshift("Aucune nuitée confirmée : le chiffre d'affaires de la période est nul.");
  }

  return {
    generatedAt: new Date().toLocaleString('fr-FR'),
    periode: { du, au, jours },
    paragraphes,
    indicateurs: {
      reservations: sejoursFermes.length,
      nuitees,
      ca,
      tauxOccupation,
      capaciteNuitees,
      chambresVendables,
      enAttente: sejoursEnAttente.length,
      annulations: sejoursAnnules.length,
      caAnnule,
      nuiteesEnAttente,
    },
    observations,
    chambres,
    chambresCalmes,
    sejoursFermes,
    sejoursEnAttente,
    sejoursAnnules,
  };
}

function roomIntro(room, fermes, attente, annules, nuitees, ca) {
  let text = `Chambre ${room.numero} (${room.type}, ${formatMoney(room.prix_nuit)} la nuit, ${room.capacite} pers.). `;
  if (fermes.length) {
    text += `${fermes.length} séjour${fermes.length > 1 ? 's' : ''} confirmé${fermes.length > 1 ? 's' : ''} ou terminé${fermes.length > 1 ? 's' : ''}, ${nuitLabel(nuitees)}, ${formatMoney(ca)}. `;
  } else {
    text += 'Aucun séjour confirmé sur la période. ';
  }
  if (attente.length) text += `${attente.length} demande${attente.length > 1 ? 's' : ''} en attente. `;
  if (annules.length) text += `${annules.length} annulation${annules.length > 1 ? 's' : ''}. `;
  if (room.statut === 'maintenance') text += "La chambre est aujourd'hui en maintenance.";
  return text.trim();
}

function detailLine(stay) {
  const statut = {
    confirmee: 'Confirmée',
    terminee: 'Terminée',
    en_attente: 'En attente',
    annulee: 'Annulée',
  }[stay.statut] || stay.statut;
  let line = `${statut}. ${stay.client} (${stay.reference}) : du ${formatDateFr(stay.date_arrivee)} au ${formatDateFr(stay.date_depart)}, ${stay.nb_personnes} pers., ${formatMoney(stay.prix_nuit)} / nuit. Séjour complet : ${nuitLabel(stay.nuits_total)}. Dans la période : ${nuitLabel(stay.nuits_periode)}, ${formatMoney(stay.ca_periode)}.`;
  if (stay.statut === 'en_attente') {
    line += " La chambre est bloquée, mais ce montant n'est pas compté dans le chiffre d'affaires.";
  } else if (stay.statut === 'annulee') {
    line += " Séjour annulé : ces nuits ne sont ni occupées ni encaissées.";
  } else if (stay.nuits_periode !== stay.nuits_total) {
    line += ' Une partie du séjour tombe en dehors de la période, seul le chevauchement est retenu.';
  }
  if (stay.notes) line += ` Note : ${stay.notes}`;
  return line;
}

function formatTaux(n) {
  return `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n)} %`;
}

module.exports = { buildReport };
