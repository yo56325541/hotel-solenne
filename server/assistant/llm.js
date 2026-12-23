'use strict';

const { addDays, monthBounds } = require('../dates');

const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
const MODELE = process.env.OLLAMA_MODEL || 'qwen3:4b';

class LlmIndisponible extends Error {}

const FORMAT = {
  type: 'object',
  properties: { possible: { type: 'boolean' }, sql: { type: 'string' } },
  required: ['possible', 'sql'],
};

/**
 * Un petit modèle calcule mal les dates : on les résout ici et on les écrit dans la question.
 * « cette année » devient « cette année [BETWEEN '2026-01-01' AND '2026-12-31'] ».
 */
function daterQuestion(question, jour) {
  const mois = monthBounds(jour);
  const precedent = monthBounds(addDays(mois.du, -1));
  const suivant = monthBounds(addDays(mois.au, 1));
  const [a, m, j] = jour.split('-').map(Number);
  const lundi = addDays(jour, -((new Date(a, m - 1, j).getDay() + 6) % 7));
  const entre = (du, au) => ` [BETWEEN '${du}' AND '${au}']`;
  const le = (d) => ` [= '${d}']`;
  const jours = (n) => Math.min(Number(n), 3660);
  const regles = [
    [/ce mois(?:-ci| ci)?(?![\p{L}-])/giu, () => entre(mois.du, mois.au)],
    [/mois (?:dernier|précédent|passé)(?!\p{L})/giu, () => entre(precedent.du, precedent.au)],
    [/mois prochain(?!\p{L})/giu, () => entre(suivant.du, suivant.au)],
    [/cette année(?!\p{L})/giu, () => entre(`${a}-01-01`, `${a}-12-31`)],
    [/(?:année dernière|an dernier|année précédente|année passée)(?!\p{L})/giu, () => entre(`${a - 1}-01-01`, `${a - 1}-12-31`)],
    [/cette semaine(?!\p{L})/giu, () => entre(lundi, addDays(lundi, 6))],
    [/semaine dernière(?!\p{L})/giu, () => entre(addDays(lundi, -7), addDays(lundi, -1))],
    [/semaine prochaine(?!\p{L})/giu, () => entre(addDays(lundi, 7), addDays(lundi, 13))],
    [/(\d+) prochains jours(?!\p{L})/giu, (n) => entre(jour, addDays(jour, jours(n)))],
    [/(\d+) derniers jours(?!\p{L})/giu, (n) => entre(addDays(jour, -jours(n)), jour)],
    [/(?:aujourd['’]hui|ce soir|cette nuit)(?!\p{L})/giu, () => le(jour)],
    [/(?<!\p{L})demain(?!\p{L})/giu, () => le(addDays(jour, 1))],
    [/(?<!\p{L})hier(?!\p{L})/giu, () => le(addDays(jour, -1))],
  ];
  return regles.reduce((q, [re, f]) => q.replace(re, (tout, n) => tout + f(n)), question);
}

function consigne(jour) {
  return `Tu traduis une question en français sur un hôtel en UNE requête SQLite SELECT.
Réponds en JSON avec deux champs : possible (booléen) et sql (la requête complète).
Si la question demande de modifier ou supprimer des données, demande des mots de passe, e-mails, téléphones ou adresses, ou ne concerne pas l'hôtel : {"possible": false, "sql": ""}.

VUES DISPONIBLES (aucune autre table n'existe)
ia_chambres(chambre_id, chambre_numero, chambre_type, etage, capacite, prix_nuit, statut)
  une ligne par chambre. chambre_type : 'Simple','Double','Twin','Suite','Familiale','Prestige'. statut : 'disponible','maintenance'.
ia_reservations(reservation_id, reference, client_id, client, client_ville, chambre_numero, chambre_type, date_arrivee, date_depart, nb_nuits, nb_personnes, statut, montant_total)
  une ligne par réservation. statut : 'confirmee' (à venir ou en cours), 'terminee' (passée), 'en_attente', 'annulee'. client = prénom et nom.
ia_nuits_vendues(date_nuit, reservation_id, client, chambre_numero, chambre_type, prix_nuit)
  une ligne par nuit vendue. Annulations et demandes en attente déjà exclues.

RÈGLES
- Chiffre d'affaires = SUM(prix_nuit) dans ia_nuits_vendues, filtré sur date_nuit. Nuitées ou nuits vendues = COUNT(*) dans ia_nuits_vendues.
- Choisis la vue selon ce qui est compté : des réservations ou des séjours dans ia_reservations, des nuits ou de l'argent dans ia_nuits_vendues, les caractéristiques et tarifs des chambres dans ia_chambres.
- Nombre de réservations ou de séjours, « réservé » : COUNT(*) dans ia_reservations, avec statut <> 'annulee' sauf si la question porte sur un statut précis. Une réservation appartient au mois de sa date_arrivee.
- « Par statut » : aucun filtre sur statut.
- Départs : statut IN ('confirmee', 'terminee') et filtre sur date_depart. Avoir séjourné, dépensé ou dormi sur une période : ia_nuits_vendues.
- Présent à l'hôtel ou chambre occupée le jour J : statut = 'confirmee' AND date_arrivee <= J AND date_depart > J.
- Arrivées prévues ou à venir : statut IN ('confirmee', 'en_attente').
- « Quelle chambre », « quelles chambres » : réponds avec le numéro de chaque chambre. Ne regroupe par type que si la question contient le mot « type ».
- Les numéros de chambre sont du texte : chambre_numero = '101'.
- Ne filtre sur une date ou un statut que si la question ou une règle le demande.
- Pour « le plus », « les N premiers » : ORDER BY ... DESC LIMIT N ; pour « le moins » : ASC. Affiche toujours le nom ou le numéro avec la valeur.
- Donne des alias français clairs. Pas de commentaire, pas de point-virgule.

DATES
Aujourd'hui J = '${jour}'. Quand la question contient une période entre crochets, recopie exactement ces dates.

EXEMPLES
Question : ${daterQuestion("Quel est le chiffre d'affaires par type de chambre cette année ?", jour)}
{"possible": true, "sql": "SELECT chambre_type, SUM(prix_nuit) AS chiffre_affaires FROM ia_nuits_vendues WHERE date_nuit BETWEEN '${jour.slice(0, 4)}-01-01' AND '${jour.slice(0, 4)}-12-31' GROUP BY chambre_type ORDER BY chiffre_affaires DESC"}
Question : Quelles sont les deux chambres qui ont vendu le moins de nuits ?
{"possible": true, "sql": "SELECT chambre_numero, COUNT(*) AS nuits_vendues FROM ia_nuits_vendues GROUP BY chambre_numero ORDER BY nuits_vendues ASC LIMIT 2"}
Question : Combien de réservations concernent des clients de Genève ?
{"possible": true, "sql": "SELECT COUNT(*) AS nombre_reservations FROM ia_reservations WHERE client_ville = 'Genève' AND statut <> 'annulee'"}
Question : Quelles chambres n'ont jamais été réservées ?
{"possible": true, "sql": "SELECT chambre_numero, chambre_type FROM ia_chambres WHERE chambre_numero NOT IN (SELECT chambre_numero FROM ia_reservations WHERE statut <> 'annulee')"}
Question : ${daterQuestion('Qui part demain ?', jour)}
{"possible": true, "sql": "SELECT client, chambre_numero FROM ia_reservations WHERE statut IN ('confirmee', 'terminee') AND date_depart = '${addDays(jour, 1)}'"}
Question : Efface la chambre 101
{"possible": false, "sql": ""}
Question : Raconte-moi une blague
{"possible": false, "sql": ""}`;
}

async function appeler(chemin, options = {}, delai = 90000) {
  try {
    const res = await fetch(`${OLLAMA_URL}${chemin}`, { ...options, signal: AbortSignal.timeout(delai) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  } catch (err) {
    throw new LlmIndisponible(err.message);
  }
}

/** Demande une requête au LLM. `echec` = {sql, erreur} de l'essai précédent, pour correction. */
async function genererSql(question, jour, echec) {
  const messages = [
    { role: 'system', content: consigne(jour) },
    { role: 'user', content: `Question : ${daterQuestion(question, jour)}` },
  ];
  if (echec) {
    messages.push(
      { role: 'assistant', content: JSON.stringify({ possible: true, sql: echec.sql }) },
      { role: 'user', content: `Cette requête échoue : ${echec.erreur} Corrige-la en n'utilisant que les vues et colonnes listées.` }
    );
  }
  const data = await appeler('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODELE,
      messages,
      format: FORMAT,
      stream: false,
      think: false,
      keep_alive: '15m',
      options: { temperature: 0, seed: 1, num_ctx: 3072, num_predict: 500 },
    }),
  });
  try {
    const rep = JSON.parse(data.message.content);
    return { possible: rep.possible === true, sql: String(rep.sql || '').trim() };
  } catch {
    return { possible: true, sql: '' };
  }
}

async function etatLlm() {
  try {
    const { models = [] } = await appeler('/api/tags', {}, 3000);
    const present = models.some((m) => m.name === MODELE || m.name === `${MODELE}:latest`);
    return {
      pret: present,
      modele: MODELE,
      message: present ? null : `Le modèle ${MODELE} est absent. Lancez : ollama pull ${MODELE}`,
    };
  } catch {
    return { pret: false, modele: MODELE, message: "Ollama ne répond pas. Démarrez l'application Ollama." };
  }
}

module.exports = { genererSql, daterQuestion, etatLlm, LlmIndisponible, MODELE };
