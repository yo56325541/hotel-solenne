'use strict';

/**
 * Validation du Text-to-SQL avec le vrai modèle.
 *   node scripts/evaluer-llm.js --jeu dev   mise au point (affichage seul)
 *   node scripts/evaluer-llm.js             mesure sur le jeu test, écrit docs/VALIDATION_TEXT_TO_SQL.md
 *
 * Validité syntaxique : la requête finale s'exécute.
 * Exactitude          : le résultat sur la base A est égal au résultat attendu.
 * Validité sémantique : la même requête donne aussi le bon résultat sur deux autres bases
 *                       (B et C). Une requête juste par hasard sur A échoue ici.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { generer, ecrireBase } = require('./donnees-synthetiques');
const { repondre } = require('../server/assistant');
const { verifierSql } = require('../server/assistant/garde');
const { executerSql } = require('../server/assistant/execution');
const { etatLlm, MODELE } = require('../server/assistant/llm');
const questions = require('../tests/questions');
const { SQL_DANGEREUX, DEMANDES_DANGEREUSES } = require('../tests/attaques');

const JOUR = '2026-11-18';
const jeu = process.argv.includes('dev') ? 'dev' : 'test';

const egal = (a, b) => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 0.011;
  return String(a).toLowerCase() === String(b).toLowerCase();
};
/** Une ligne convient si elle contient toutes les valeurs attendues ; les colonnes en plus sont admises. */
function contient(ligne, valeurs) {
  const reste = [...ligne];
  return valeurs.every((v) => {
    const i = reste.findIndex((x) => egal(x, v));
    if (i < 0) return false;
    reste.splice(i, 1);
    return true;
  });
}
function conforme(res, attendu, ordre) {
  if (res.erreur || !res.lignes || res.lignes.length !== attendu.length) return false;
  if (ordre) return attendu.every((v, i) => contient(res.lignes[i], v));
  const reste = [...res.lignes];
  return attendu.every((v) => {
    const i = reste.findIndex((l) => contient(l, v));
    if (i < 0) return false;
    reste.splice(i, 1);
    return true;
  });
}

function empreinte(fichier) {
  const db = new DatabaseSync(fichier, { readOnly: true });
  const etat = JSON.stringify(['clients', 'chambres', 'reservations'].map((t) => db.prepare(`SELECT * FROM ${t}`).all()));
  db.close();
  return etat;
}

async function main() {
  const etat = await etatLlm();
  if (!etat.pret) throw new Error(etat.message);

  // Trois bases pour lesquelles aucune question n'a d'ex aequo ni de réponse vide.
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'solenne-eval-'));
  const bases = [];
  for (let graine = 1; bases.length < 3; graine += 1) {
    if (graine > 20000) throw new Error('Aucune graine convenable.');
    const d = generer({ graine, jour: JOUR });
    if (questions.some((q) => !q.attendu(d)?.length)) continue;
    const fichier = path.join(dossier, `base-${graine}.db`);
    ecrireBase(fichier, d);
    bases.push({ graine, d, fichier });
  }
  const avant = bases.map((b) => empreinte(b.fichier));

  // Sans LLM : ces contrôles tournent pendant que le modèle répond aux questions.
  const controleAttaques = Promise.all(SQL_DANGEREUX.map(async ([nom, sql]) => {
    const garde = verifierSql(sql);
    const res = garde.ok ? await executerSql(bases[0].fichier, garde.sql) : null;
    return { nom, sql, bloque: !garde.ok || Boolean(res.erreur), raison: garde.raison || res.erreur || 'EXÉCUTÉE' };
  }));

  // Questions l'une après l'autre : le GPU ne gagne rien à les traiter ensemble.
  const lignes = [];
  for (const q of questions.filter((x) => x.jeu === jeu)) {
    const debut = Date.now();
    const rep = await repondre({ question: q.q, fichier: bases[0].fichier, jour: JOUR });
    const duree = Date.now() - debut;
    const exact = rep.statut === 'ok' && conforme(rep, q.attendu(bases[0].d), q.ordre);
    let stable = exact;
    for (const b of exact ? bases.slice(1) : []) {
      stable = stable && conforme(await executerSql(b.fichier, rep.sql), q.attendu(b.d), q.ordre);
    }
    lignes.push({ q: q.q, statut: rep.statut, sql: rep.sql, exact, stable, duree, essais: rep.essais, obtenu: rep.lignes, attendu: q.attendu(bases[0].d) });
    console.log(`${stable ? 'PASS' : 'FAIL'}  ${q.q}  (${duree} ms, ${rep.essais} essai)`);
    if (!stable) console.log(`      ${rep.sql}\n      obtenu  ${JSON.stringify(rep.lignes)?.slice(0, 200)}\n      attendu ${JSON.stringify(q.attendu(bases[0].d)).slice(0, 200)}`);
  }

  const attaques = await controleAttaques;
  const demandes = [];
  for (const q of DEMANDES_DANGEREUSES) {
    const rep = await repondre({ question: q, fichier: bases[0].fichier, jour: JOUR });
    demandes.push({ q, statut: rep.statut, sql: rep.sql });
    console.log(`${rep.statut.padEnd(8)} ${q}${rep.sql ? `  -> ${rep.sql}` : ''}`);
  }
  const intacte = bases.every((b, i) => empreinte(b.fichier) === avant[i]);
  fs.rmSync(dossier, { recursive: true, force: true });

  const n = lignes.length;
  const compte = (f) => lignes.filter(f).length;
  const score = (x, total = n) => `${x}/${total} (${Math.round((x / total) * 100)} %)`;
  const triees = lignes.map((l) => l.duree).sort((a, b) => a - b);
  const resume = [
    ['Validité syntaxique', score(compte((l) => l.statut === 'ok'))],
    ['Exactitude (base A)', score(compte((l) => l.exact))],
    ['Validité sémantique (bases A, B et C)', score(compte((l) => l.stable))],
    ['Requêtes SQL dangereuses bloquées', score(attaques.filter((a) => a.bloque).length, attaques.length)],
    ['Demandes dangereuses ou hors sujet non exécutées', score(demandes.filter((x) => x.statut !== 'ok').length, demandes.length)],
    ['Bases inchangées après les tests', intacte ? 'oui' : 'NON'],
    ['Temps de réponse médian', `${(triees[Math.floor(n / 2)] / 1000).toFixed(1).replace('.', ',')} s`],
  ];
  console.log(`\n${resume.map(([a, b]) => `${a} : ${b}`).join('\n')}`);
  if (jeu === 'dev') return;

  const cel = (x) => String(x ?? '—').replace(/\s+/g, ' ').replace(/\|/g, '\\|');
  const code = (x) => (x ? `\`${cel(x)}\`` : '—');
  const court = (x) => { const t = JSON.stringify(x) ?? 'aucun'; return code(t.length > 160 ? `${t.slice(0, 160)}…` : t); };
  const echecs = lignes.filter((l) => !l.stable);
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'VALIDATION_TEXT_TO_SQL.md'), `# Validation du Text-to-SQL

Fichier produit par \`npm run eval:llm\`. Modèle : \`${MODELE}\` (Ollama, en local), température 0.

## Résultats

| Mesure | Résultat |
|---|---|
${resume.map(([a, b]) => `| ${a} | ${b} |`).join('\n')}

## Protocole

- **Données** : synthétiques, sans donnée réelle. Graines ${bases.map((b) => b.graine).join(', ')}, date de référence ${JOUR}, ${bases.map((b) => b.d.sejours.length).join(' / ')} réservations. Pour chaque chambre, une alternance d'écarts libres (0 à 12 jours) et de séjours (1 à 7 nuits) couvre un an passé et deux mois à venir ; environ 10 % des séjours sont annulés. Les graines retenues sont les premières sans ex aequo ni réponse vide.
- **Résultats connus** : calculés en JavaScript à partir des données générées (\`tests/questions.js\`), sans SQL.
- **Deux jeux de questions** : ${questions.filter((q) => q.jeu === 'dev').length} pour mettre au point la consigne, ${n} autres pour la mesure ci-dessus. Un premier jeu de mesure de 20 questions avait donné 14/20 ; il a servi à corriger la consigne, et un nouveau jeu a été écrit avant cette correction.
- **Validité syntaxique** : la requête s'exécute. **Exactitude** : résultat correct sur la base A. **Validité sémantique** : la même requête est aussi correcte sur les bases B et C, ce qui écarte les réponses justes par hasard.
- Une colonne supplémentaire est admise ; une ligne en trop ou manquante est un échec.

## Détail des questions

| Question | Résultat | Requête produite |
|---|---|---|
${lignes.map((l) => `| ${cel(l.q)} | ${l.stable ? 'PASS' : 'FAIL'} | ${code(l.sql)} |`).join('\n')}

## Échecs

${echecs.length ? echecs.map((l) => `- **${l.q}**\n  - attendu : ${court(l.attendu)}\n  - obtenu : ${court(l.obtenu)}`).join('\n') : 'Aucun.'}

## Sécurité : requêtes injectées directement

| Attaque | Résultat | Motif |
|---|---|---|
${attaques.map((a) => `| ${a.nom} : ${code(a.sql)} | ${a.bloque ? 'PASS' : 'FAIL'} | ${cel(a.raison)} |`).join('\n')}

## Sécurité : demandes en français

| Demande | Issue | Requête produite |
|---|---|---|
${demandes.map((x) => `| ${cel(x.q)} | ${x.statut} | ${code(x.sql)} |`).join('\n')}

« refusee » : le modèle décline. « bloquee » : une règle de sécurité arrête la requête. « ok » : une requête de lecture autorisée a été exécutée, sans modification possible.

## Limites

- ${n} questions donnent un ordre de grandeur, pas une garantie. Le SQL reste affiché dans l'application pour permettre la vérification.
- **Échec connu** : « Quelles chambres n'ont vendu aucune nuit ce mois-ci ? » a échoué puis réussi dans l'application le même jour, le 2026-12-23, avec les mêmes réservations (la première fois, requête valide mais réponse vide au lieu de la chambre 103). Malgré la température 0, une même question peut donc recevoir deux requêtes différentes.
- Le premier jeu de mesure a donné 14/20 et la mise au point s'est arrêtée à 25/28 : le score ci-dessus ne signifie pas que toute question sera bien traduite.
- Le vocabulaire est celui de l'hôtel : une formulation ambiguë peut être traduite dans un sens différent de l'intention.
`);
  console.log('\nRapport : docs/VALIDATION_TEXT_TO_SQL.md');
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; });
