'use strict';

/**
 * Premier verrou : analyse du texte SQL produit par le LLM, avant toute exécution.
 * Le second verrou (connexion en lecture seule + autorisations SQLite) est dans
 * executeur-sql.js. Chacun doit suffire à empêcher une écriture.
 */

const VUES_AUTORISEES = ['ia_chambres', 'ia_reservations', 'ia_nuits_vendues'];

const MOTS_INTERDITS = new Set([
  'insert', 'update', 'delete', 'drop', 'alter', 'create', 'truncate', 'merge', 'upsert',
  'attach', 'detach', 'pragma', 'vacuum', 'reindex', 'analyze', 'begin', 'commit',
  'rollback', 'savepoint', 'release', 'grant', 'revoke', 'recursive', 'load_extension',
]);

/** Découpe le SQL en jetons ; les textes entre apostrophes deviennent un seul jeton neutre. */
function decouper(sql) {
  const jetons = [];
  const re = /\s+|--|\/\*|'(?:[^']|'')*'|"((?:[^"]|"")*)"|`([^`]*)`|\[([^\]]*)\]|([\p{L}_][\p{L}\p{N}_$]*)|(\d+(?:\.\d+)?)|(.)/guy;
  let m;
  while ((m = re.exec(sql)) !== null) {
    const brut = m[0];
    if (/^\s/.test(brut)) continue;
    if (brut === '--' || brut === '/*') return { erreur: 'Les commentaires SQL sont interdits.' };
    const cite = m[1] ?? m[2] ?? m[3];
    if (brut.startsWith("'") && brut.length > 1) jetons.push({ type: 'texte' });
    else if (cite !== undefined) jetons.push({ type: 'nom', v: cite.toLowerCase(), cite: true });
    else if (m[4]) jetons.push({ type: 'nom', v: m[4].toLowerCase() });
    else if (m[5]) jetons.push({ type: 'nombre' });
    else jetons.push({ type: 'signe', v: brut });
  }
  return { jetons };
}

/** @returns {{ok: true, sql: string} | {ok: false, raison: string}} */
function verifierSql(brut) {
  const sql = String(brut ?? '').trim().replace(/;\s*$/, '');
  const non = (raison) => ({ ok: false, raison });
  if (!sql) return non('Requête vide.');
  if (sql.length > 2000) return non('Requête trop longue.');

  const { jetons, erreur } = decouper(sql);
  if (erreur) return non(erreur);
  if (jetons.some((j) => j.type === 'signe' && j.v === ';')) return non('Une seule requête est autorisée.');
  if (jetons.some((j) => j.type === 'signe' && j.v === "'")) return non('Texte SQL mal fermé.');
  if (!['select', 'with'].includes(jetons[0].v)) return non('Seules les requêtes SELECT sont autorisées.');

  const interdit = jetons.find((j) => j.type === 'nom' && !j.cite && MOTS_INTERDITS.has(j.v));
  if (interdit) return non(`Commande interdite : ${interdit.v.toUpperCase()}.`);

  // Noms définis par la requête elle-même : « WITH nom AS ( » ou « , nom AS ( ».
  const cte = new Set();
  jetons.forEach((j, i) => {
    if (j.type === 'nom' && jetons[i + 1]?.v === 'as' && jetons[i + 2]?.v === '('
      && ['with', ','].includes(jetons[i - 1]?.v)) cte.add(j.v);
  });
  for (let i = 0; i < jetons.length - 1; i += 1) {
    if (!['from', 'join'].includes(jetons[i].v) || jetons[i].cite) continue;
    const cible = jetons[i + 1];
    if (cible.v === '(') continue;
    if (cible.type !== 'nom' || (!VUES_AUTORISEES.includes(cible.v) && !cte.has(cible.v))) {
      return non(`Table non autorisée : ${cible.v ?? 'inconnue'}.`);
    }
  }
  return { ok: true, sql };
}

module.exports = { verifierSql, VUES_AUTORISEES };
