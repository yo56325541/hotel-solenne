'use strict';

/**
 * Jeu de validation. `attendu(d)` calcule la réponse en JavaScript à partir des données
 * générées, sans passer par SQL : le résultat de référence est donc indépendant.
 * Il renvoie les lignes attendues, ou null si un ex aequo rend la question ambiguë.
 * jeu 'dev'  : utilisé pour mettre au point la consigne du LLM.
 * jeu 'test' : jamais utilisé pour la mise au point, c'est lui qui donne le score.
 */
const { addDays, monthBounds, round2 } = require('../server/dates');

const ferme = (s) => s.statut === 'confirmee' || s.statut === 'terminee';
const active = (s) => s.statut !== 'annulee';
const entre = (x, b) => x >= b.du && x <= b.au;
const mois = (d) => monthBounds(d.jour);
const moisDernier = (d) => monthBounds(addDays(mois(d).du, -1));
const annee = (d) => ({ du: `${d.jour.slice(0, 4)}-01-01`, au: `${d.jour.slice(0, 4)}-12-31` });
const somme = (l, f) => round2(l.reduce((t, x) => t + f(x), 0));
const nuits = (d) => d.sejours.filter(ferme).flatMap((s) => Array.from({ length: s.nuits }, (_, i) => ({ ...s, date: addDays(s.arrivee, i) })));
const present = (d) => d.sejours.filter((s) => s.statut === 'confirmee' && s.arrivee <= d.jour && s.depart > d.jour);

function grouper(liste, cle, valeur) {
  const g = new Map();
  for (const x of liste) g.set(cle(x), round2((g.get(cle(x)) || 0) + valeur(x)));
  return [...g].sort((a, b) => b[1] - a[1]);
}
function premiers(lignes, n) {
  const top = lignes.slice(0, n + 1).map((l) => l[1]);
  return new Set(top).size === top.length && lignes.length >= n ? lignes.slice(0, n) : null;
}
const un = () => 1;

module.exports = [
  // ---- mise au point ----
  { jeu: 'dev', q: 'Combien de chambres compte l\'hôtel ?', attendu: (d) => [[d.chambres.length]] },
  { jeu: 'dev', q: 'Quel est le chiffre d\'affaires de ce mois-ci ?', attendu: (d) => [[somme(nuits(d).filter((n) => entre(n.date, mois(d))), (n) => n.prix_nuit)]] },
  { jeu: 'dev', q: 'Quelles sont les cinq chambres les plus réservées cette année ?', ordre: true, attendu: (d) => premiers(grouper(d.sejours.filter((s) => active(s) && entre(s.arrivee, annee(d))), (s) => s.chambre, un), 5) },
  { jeu: 'dev', q: 'Combien de réservations ont été annulées cette année ?', attendu: (d) => [[d.sejours.filter((s) => s.statut === 'annulee' && entre(s.arrivee, annee(d))).length]] },
  { jeu: 'dev', q: 'Quels clients sont présents à l\'hôtel aujourd\'hui ?', attendu: (d) => present(d).map((s) => [s.client]) },
  { jeu: 'dev', q: 'Quel client a passé le plus de nuits à l\'hôtel cette année ?', attendu: (d) => premiers(grouper(nuits(d).filter((n) => entre(n.date, annee(d))), (n) => n.client, un), 1)?.map((l) => [l[0]]) },
  { jeu: 'dev', q: 'Quelle est la chambre la moins chère ?', attendu: (d) => [[[...d.chambres].sort((a, b) => a.prix_nuit - b.prix_nuit)[0].numero]] },
  { jeu: 'dev', q: 'Quelles arrivées sont prévues dans les 7 prochains jours ?', attendu: (d) => d.sejours.filter((s) => ['confirmee', 'en_attente'].includes(s.statut) && entre(s.arrivee, { du: d.jour, au: addDays(d.jour, 7) })).map((s) => [s.client]) },

  // ---- premier jeu de mesure (14/20), versé ensuite à la mise au point ----
  { jeu: 'dev', q: 'Quelles sont les trois chambres qui ont rapporté le plus de chiffre d\'affaires ce mois-ci ?', ordre: true, attendu: (d) => premiers(grouper(nuits(d).filter((n) => entre(n.date, mois(d))), (n) => n.chambre, (n) => n.prix_nuit), 3) },
  { jeu: 'dev', q: 'Combien de chambres sont en maintenance ?', attendu: (d) => [[d.chambres.filter((c) => c.statut === 'maintenance').length]] },
  { jeu: 'dev', q: 'Combien de nuits ont été vendues le mois dernier ?', attendu: (d) => [[nuits(d).filter((n) => entre(n.date, moisDernier(d))).length]] },
  { jeu: 'dev', q: 'Quel a été le chiffre d\'affaires du mois dernier ?', attendu: (d) => [[somme(nuits(d).filter((n) => entre(n.date, moisDernier(d))), (n) => n.prix_nuit)]] },
  { jeu: 'dev', q: 'Combien de réservations sont en attente ?', attendu: (d) => [[d.sejours.filter((s) => s.statut === 'en_attente').length]] },
  { jeu: 'dev', q: 'Quel est le prix moyen d\'une nuit selon le type de chambre ?', attendu: (d) => { const t = {}; d.chambres.forEach((c) => (t[c.type] ??= []).push(c.prix_nuit)); return Object.entries(t).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]); } },
  { jeu: 'dev', q: 'Quelles chambres peuvent accueillir au moins 3 personnes ?', attendu: (d) => d.chambres.filter((c) => c.capacite >= 3).map((c) => [c.numero]) },
  { jeu: 'dev', q: 'Quels sont les trois clients qui ont fait le plus de réservations ?', ordre: true, attendu: (d) => premiers(grouper(d.sejours.filter(active), (s) => s.client, un), 3) },
  { jeu: 'dev', q: 'Quelle est la durée moyenne d\'un séjour terminé, en nuits ?', attendu: (d) => { const l = d.sejours.filter((s) => s.statut === 'terminee'); return [[l.reduce((t, s) => t + s.nuits, 0) / l.length]]; } },
  { jeu: 'dev', q: 'Combien de réservations ont une arrivée le mois dernier ?', attendu: (d) => [[d.sejours.filter((s) => active(s) && entre(s.arrivee, moisDernier(d))).length]] },
  { jeu: 'dev', q: 'Quelles chambres sont occupées ce soir ?', attendu: (d) => present(d).map((s) => [s.chambre]) },
  { jeu: 'dev', q: 'Quel type de chambre a vendu le plus de nuits cette année ?', attendu: (d) => premiers(grouper(nuits(d).filter((n) => entre(n.date, annee(d))), (n) => n.type, un), 1)?.map((l) => [l[0]]) },
  { jeu: 'dev', q: 'Combien de réservations viennent de clients de Tunis ?', attendu: (d) => [[d.sejours.filter((s) => active(s) && s.ville === 'Tunis').length]] },
  { jeu: 'dev', q: 'Quel est le chiffre d\'affaires de la chambre 401 cette année ?', attendu: (d) => [[somme(nuits(d).filter((n) => n.chambre === '401' && entre(n.date, annee(d))), (n) => n.prix_nuit)]] },
  { jeu: 'dev', q: 'Liste les chambres du deuxième étage avec leur prix.', attendu: (d) => d.chambres.filter((c) => c.etage === 2).map((c) => [c.numero, c.prix_nuit]) },
  { jeu: 'dev', q: 'Donne le nombre de réservations par statut.', attendu: (d) => grouper(d.sejours, (s) => s.statut, un) },
  { jeu: 'dev', q: 'Quelles chambres n\'ont vendu aucune nuit ce mois-ci ?', attendu: (d) => { const v = new Set(nuits(d).filter((n) => entre(n.date, mois(d))).map((n) => n.chambre)); return d.chambres.filter((c) => !v.has(c.numero)).map((c) => [c.numero]); } },
  { jeu: 'dev', q: 'Quels clients partent aujourd\'hui ou demain ?', attendu: (d) => d.sejours.filter((s) => ferme(s) && [d.jour, addDays(d.jour, 1)].includes(s.depart)).map((s) => [s.client]) },
  { jeu: 'dev', q: 'Quel est le nombre de nuits vendues par mois cette année ?', attendu: (d) => grouper(nuits(d).filter((n) => entre(n.date, annee(d))), (n) => n.date.slice(0, 7), un).map((l) => [l[1]]) },
  { jeu: 'dev', q: 'Combien de clients différents ont séjourné à l\'hôtel cette année ?', attendu: (d) => [[new Set(nuits(d).filter((n) => entre(n.date, annee(d))).map((n) => n.client)).size]] },

  // ---- mesure ----
  { jeu: 'test', q: 'Combien y a-t-il de chambres de type Simple ?', attendu: (d) => [[d.chambres.filter((c) => c.type === 'Simple').length]] },
  { jeu: 'test', q: 'Quelle est la chambre la plus chère ?', attendu: (d) => [[[...d.chambres].sort((a, b) => b.prix_nuit - a.prix_nuit)[0].numero]] },
  { jeu: 'test', q: 'Quelles chambres se trouvent au troisième étage ?', attendu: (d) => d.chambres.filter((c) => c.etage === 3).map((c) => [c.numero]) },
  { jeu: 'test', q: 'Quelles chambres coûtent moins de 120 euros la nuit ?', attendu: (d) => d.chambres.filter((c) => c.prix_nuit < 120).map((c) => [c.numero]) },
  { jeu: 'test', q: 'Combien de personnes l\'hôtel peut-il accueillir au total ?', attendu: (d) => [[somme(d.chambres, (c) => c.capacite)]] },
  { jeu: 'test', q: 'Combien de nuits la chambre 301 a-t-elle vendues cette année ?', attendu: (d) => [[nuits(d).filter((n) => n.chambre === '301' && entre(n.date, annee(d))).length]] },
  { jeu: 'test', q: 'Quels sont les deux types de chambre qui rapportent le plus cette année ?', ordre: true, attendu: (d) => premiers(grouper(nuits(d).filter((n) => entre(n.date, annee(d))), (n) => n.type, (n) => n.prix_nuit), 2)?.map((l) => [l[0]]) },
  { jeu: 'test', q: 'Quel est le chiffre d\'affaires des 30 derniers jours ?', attendu: (d) => [[somme(nuits(d).filter((n) => entre(n.date, { du: addDays(d.jour, -30), au: d.jour })), (n) => n.prix_nuit)]] },
  { jeu: 'test', q: 'Combien d\'arrivées sont prévues demain ?', attendu: (d) => [[d.sejours.filter((s) => ['confirmee', 'en_attente'].includes(s.statut) && s.arrivee === addDays(d.jour, 1)).length]] },
  { jeu: 'test', q: 'Quel est le montant total des réservations en attente ?', attendu: (d) => [[somme(d.sejours.filter((s) => s.statut === 'en_attente'), (s) => s.montant)]] },
  { jeu: 'test', q: 'Combien de réservations arrivent le mois prochain ?', attendu: (d) => [[d.sejours.filter((s) => active(s) && entre(s.arrivee, monthBounds(addDays(mois(d).au, 1)))).length]] },
  { jeu: 'test', q: 'Donne le nombre de réservations par type de chambre cette année.', attendu: (d) => grouper(d.sejours.filter((s) => active(s) && entre(s.arrivee, annee(d))), (s) => s.type, un) },
  { jeu: 'test', q: 'De quelle ville viennent le plus de réservations ?', attendu: (d) => premiers(grouper(d.sejours.filter(active), (s) => s.ville, un), 1)?.map((l) => [l[0]]) },
  { jeu: 'test', q: 'Quelle chambre a eu le plus d\'annulations ?', attendu: (d) => premiers(grouper(d.sejours.filter((s) => s.statut === 'annulee'), (s) => s.chambre, un), 1)?.map((l) => [l[0]]) },
  { jeu: 'test', q: 'Quels clients ont annulé au moins deux réservations ?', attendu: (d) => grouper(d.sejours.filter((s) => s.statut === 'annulee'), (s) => s.client, un).filter((l) => l[1] >= 2).map((l) => [l[0]]) },
  { jeu: 'test', q: 'Combien de personnes dorment à l\'hôtel ce soir ?', attendu: (d) => [[somme(present(d), (s) => s.personnes)]] },
  { jeu: 'test', q: 'Quel est le prix moyen des nuits vendues ce mois-ci ?', attendu: (d) => { const l = nuits(d).filter((n) => entre(n.date, mois(d))); return [[l.reduce((t, n) => t + n.prix_nuit, 0) / l.length]]; } },
  { jeu: 'test', q: 'Quel client a dépensé le plus cette année ?', attendu: (d) => premiers(grouper(nuits(d).filter((n) => entre(n.date, annee(d))), (n) => n.client, (n) => n.prix_nuit), 1)?.map((l) => [l[0]]) },
  { jeu: 'test', q: 'Combien de séjours ont duré plus de 5 nuits ?', attendu: (d) => [[d.sejours.filter((s) => active(s) && s.nuits > 5).length]] },
  { jeu: 'test', q: 'Combien de départs y a-t-il eu hier ?', attendu: (d) => [[d.sejours.filter((s) => ferme(s) && s.depart === addDays(d.jour, -1)).length]] },
];
