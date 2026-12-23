'use strict';

const { verifierSql } = require('./garde');
const { executerSql } = require('./execution');
const { genererSql, LlmIndisponible } = require('./llm');

/**
 * Question en français → SQL → résultat.
 * statut : 'ok' | 'refusee' (le LLM décline) | 'bloquee' (règle de sécurité) | 'erreur'
 * Un seul nouvel essai est accordé au LLM, avec le message d'erreur du premier.
 */
async function repondre({ question, fichier, jour }) {
  let echec = null;
  for (let essai = 1; essai <= 2; essai += 1) {
    let rep;
    try {
      rep = await genererSql(question, jour, echec);
    } catch (err) {
      if (!(err instanceof LlmIndisponible)) throw err;
      return { statut: 'erreur', indisponible: true, essais: essai, message: "Le modèle local ne répond pas. Vérifiez qu'Ollama est démarré." };
    }
    if (!rep.possible) {
      return { statut: 'refusee', essais: essai, message: "Je ne peux répondre qu'à des questions de consultation sur les chambres, les réservations et le chiffre d'affaires." };
    }

    const garde = verifierSql(rep.sql);
    if (!garde.ok) {
      echec = { statut: 'bloquee', sql: rep.sql, erreur: garde.raison };
      continue;
    }
    const res = await executerSql(fichier, garde.sql);
    if (!res.erreur) return { statut: 'ok', essais: essai, sql: garde.sql, ...res };
    echec = { statut: res.interdit ? 'bloquee' : 'erreur', sql: garde.sql, erreur: res.erreur };
    if (res.expire) break;
  }
  return {
    statut: echec.statut,
    essais: 2,
    sql: echec.sql,
    detail: echec.erreur,
    message: echec.statut === 'bloquee'
      ? `Requête bloquée par les règles de sécurité. ${echec.erreur}`
      : "Je n'ai pas réussi à traduire cette question. Essayez de la formuler autrement.",
  };
}

module.exports = { repondre };
