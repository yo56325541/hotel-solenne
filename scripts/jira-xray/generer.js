'use strict';

/**
 * Exécute les cas de test sur une base temporaire, puis écrit dans docs/jira-xray :
 * le backlog à importer dans Jira, les tests à importer dans Xray et le guide.
 *   npm run jira:xray -- --cle SOL --story1 5
 * --cle : clé du projet Jira ; --story1 : numéro Jira de la première Story après import.
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { EPICS, STORIES, SPRINTS } = require('./backlog');
const TESTS = require('./tests');
const { generer, ecrireBase } = require('../donnees-synthetiques');
const { nommerAdmin } = require('../admin');
const { todayISO, formatDateFr } = require('../../server/dates');
const { etatLlm } = require('../../server/assistant/llm');

const option = (nom, defaut) => { const i = process.argv.indexOf(`--${nom}`); return i < 0 ? defaut : process.argv[i + 1]; };
const cle = option('cle', 'SOL').toUpperCase();
const decalage = Number(option('story1', 5)) - 5;
if (!/^[A-Z][A-Z0-9_]*$/.test(cle) || !Number.isInteger(decalage)) throw new Error('Options invalides : --cle SOL --story1 5');
const jira = (story) => `${cle}-${story + decalage}`;
const tc = (test) => `TC-${String(test.id).padStart(2, '0')}`;
const racine = path.join(__dirname, '..', '..');
const sortie = path.join(racine, 'docs', 'jira-xray');

async function executer() {
  const etat = await etatLlm();
  if (!etat.pret) throw new Error(etat.message);
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'solenne-xray-'));
  const fichier = path.join(dossier, 'xray.db');
  ecrireBase(fichier, generer({ graine: 2026, jour: todayISO() })); // identique à « npm run demo »
  const port = await new Promise((ok) => { const x = http.createServer().listen(0, '127.0.0.1', () => { const p = x.address().port; x.close(() => ok(p)); }); });
  const serveur = spawn(process.execPath, [path.join(racine, 'server', 'index.js')], {
    env: { ...process.env, PORT: port, HOTEL_DB: fichier }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let cookie = '';
  const appel = async (chemin, body, options = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${chemin}`, {
      method: options.jpeg ? 'PUT' : body ? 'POST' : 'GET',
      headers: { 'Content-Type': options.jpeg ? 'image/jpeg' : 'application/json', cookie: options.cookie ?? cookie },
      body: options.jpeg || (body ? JSON.stringify(body) : undefined),
    });
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') };
  };
  try {
    await new Promise((ok, ko) => {
      serveur.stdout.on('data', (x) => String(x).includes('http://') && ok());
      serveur.on('exit', (c) => ko(new Error(`Serveur arrêté (${c})`)));
    });
    const compte = await appel('/auth/register', { nom: 'Testeur', prenom: 'Xray', email: 'testeur@example.com', password: 'testeur-demo' }, { cookie: '' });
    cookie = compte.cookie.split(';')[0];
    nommerAdmin(fichier, 'testeur@example.com');
    let client = '';
    const resultats = new Map();
    for (const test of TESTS) {
      const r = await test.run({ appel, client });
      if (test.id === 1) client = (await appel('/auth/login', { email: 'nour.essai@example.com', password: 'Essai-1' }, { cookie: '' })).cookie.split(';')[0];
      resultats.set(test.id, r);
      console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${tc(test)}  ${test.titre} : ${r.obtenu}`);
    }
    return resultats;
  } finally {
    serveur.removeAllListeners('exit');
    if (serveur.exitCode === null) { const fin = new Promise((ok) => serveur.on('exit', ok)); serveur.kill(); await fin; }
    fs.rmSync(dossier, { recursive: true, force: true });
  }
}

const csv = (lignes) => `${lignes.map((l) => l.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n')}\r\n`;
const md = (v) => String(v).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const table = (tete, lignes) => [`| ${tete.join(' | ')} |`, `|${tete.map(() => '---').join('|')}|`, ...lignes.map((l) => `| ${l.map(md).join(' | ')} |`)].join('\n');

function ecrireFichiers(res) {
  fs.mkdirSync(sortie, { recursive: true });
  fs.writeFileSync(path.join(sortie, 'backlog-jira.csv'), csv([
    ['Work item ID', 'Parent', 'Work type', 'Summary', 'Description', 'Priority', 'Story Points', 'Label'],
    ...EPICS.map((e) => [e.id, '', 'Epic', e.titre, e.but, 'High', '', 'solenne']),
    ...STORIES.map((x) => [x.id, x.epic, 'Story', x.titre,
      `${x.recit}\n\nCritères d'acceptation\n${x.criteres.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\nPriorité : ${x.pourquoi}`,
      x.priorite, x.points, `sprint-${x.sprint}`]),
  ]));
  fs.writeFileSync(path.join(sortie, 'tests-xray.csv'), csv([
    ['Test ID', 'Test Type', 'Summary', 'Description', 'Story', 'Label', 'Action', 'Data', 'Expected Result'],
    ...TESTS.flatMap((x) => x.etapes.map((e, i) => (i === 0
      ? [x.id, 'Manual', `${tc(x)} ${x.titre}`, `Préconditions : ${x.pre}`, jira(x.story), x.nature.replace(/ /g, '-'), ...e]
      : [x.id, '', '', '', '', '', ...e]))),
  ]));

  const du = (sprint) => TESTS.filter((x) => STORIES.find((y) => y.id === x.story).sprint === sprint);
  const ok = (x) => res.get(x.id).ok;
  const bilan = (l) => `${l.filter(ok).length} PASS, ${l.filter((x) => !ok(x)).length} FAIL`;
  const echecs = TESTS.filter((x) => !ok(x));
  const points = (l) => l.reduce((a, x) => a + x.points, 0);
  const etatStory = (x) => (TESTS.filter((y) => y.story === x.id).every(ok) ? 'Terminé' : 'En cours');
  const execution = (n) => `### Test Execution ${n} : Sprint ${n} (${bilan(du(n))})\n\n${table(['Test', 'Story', 'Résultat', 'Résultat obtenu'], du(n).map((x) => [`${tc(x)} ${x.titre}`, jira(x.story), ok(x) ? 'PASS' : '**FAIL**', res.get(x.id).obtenu]))}`;

  fs.writeFileSync(path.join(sortie, 'GUIDE.md'), `# Jira et Xray : Hôtel Solenne

Fichier produit par \`npm run jira:xray\`, exécution du ${formatDateFr(todayISO())}. Les clés \`${cle}-…\` supposent un projet vide dont l'import crée les Epics en ${cle}-${1 + decalage} à ${cle}-${4 + decalage}, puis les Stories en ${jira(5)} à ${jira(16)}.

## 1. Importer le backlog dans Jira

1. Créez un projet Scrum **vide** avec la clé \`${cle}\`, et activez l'estimation en Story Points.
2. Importez [backlog-jira.csv](backlog-jira.csv) avec l'import CSV de Jira (droits d'administrateur nécessaires).
3. Associez chaque colonne au champ du même nom. \`Work item ID\` et \`Parent\` relient les Stories aux Epics. Si vos priorités sont en français, associez Highest, High et Medium aux vôtres.
4. Vérifiez la clé de « Créer un compte client ». Si ce n'est pas ${jira(5)}, relancez la génération avec la bonne clé et le bon numéro avant l'étape 3 : \`npm run jira:xray -- --cle ABC --story1 12\`. Les Stories doivent se suivre dans l'ordre du tableau ci-dessous.

${table(['Clé', 'Epic', 'Story', 'Priorité', 'Points', 'Sprint', 'État à reporter'], STORIES.map((x) => [jira(x.id), EPICS.find((e) => e.id === x.epic).titre, x.titre, x.priorite, x.points, x.sprint, etatStory(x)]))}

L'état découle des tests ci-dessous : une Story dont un test échoue n'est pas terminée.

### Si l'ancien backlog est déjà dans Jira

N'importez pas le fichier une deuxième fois : cela créerait des doublons. Modifiez ces éléments, avec les textes de [backlog-jira.csv](backlog-jira.csv).

| Élément | Changement |
|---|---|
| Epic « Comptes et accès » | Description |
| ${jira(5)} à ${jira(8)} | Titre, description, critères, priorité, points et étiquette de Sprint ; ${jira(7)} regroupe désormais les clients et les chambres |
| ${jira(8)} | Epic « Réservations », Sprint 2 |
| Sprint 2 | Sprint Goal ci-dessous |
| Xray | Ajouter TC-21 à TC-25 ; mettre à jour TC-01 et le lien de TC-05, qui teste ${jira(7)} |

### Definition of Done (à copier dans la description du projet)

- Tous les critères d'acceptation sont vérifiés.
- Les tests Xray de la Story sont exécutés et en PASS.
- Les tests automatisés (\`npm test\`) passent.
- Le code est dans Git, avec la clé Jira dans le message de commit.
- Un autre membre du groupe a relu la modification.

## 2. Créer les deux Sprints

${SPRINTS.map((p) => `- **Sprint ${p.n}** (${points(STORIES.filter((x) => x.sprint === p.n))} points, étiquette \`sprint-${p.n}\`). Sprint Goal : ${p.but}`).join('\n')}

Filtrez le backlog par étiquette, puis glissez les Stories dans le Sprint. Déplacez-les sur le Board selon l'avancement réel. Si les Sprints sont créés après le développement, le Burndown montrera une chute brutale : dites-le à l'oral et appuyez-vous plutôt sur le Sprint Report.

## 3. Importer les tests dans Xray

1. Ouvrez le **Test Case Importer** de Xray et choisissez [tests-xray.csv](tests-xray.csv), séparateur virgule, encodage UTF-8.
2. Associez \`Test ID\` à l'identifiant du test, \`Action\`, \`Data\` et \`Expected Result\` aux étapes, et \`Story\` au lien « tests » vers la Story. Un test à plusieurs étapes occupe plusieurs lignes avec le même \`Test ID\`.
3. Essayez d'abord avec les lignes de TC-01 et TC-02 seulement. La documentation de Xray n'a pas pu être consultée pendant la préparation : les libellés peuvent différer selon votre version. Si le lien vers la Story n'est pas proposé, ajoutez-le depuis chaque test.
4. Créez un **Test Plan** « Validation Hôtel Solenne » avec les ${TESTS.length} tests.
5. Depuis ce plan, créez les deux **Test Executions** ci-dessous, exécutez les tests et saisissez le résultat obtenu.
6. Ouvrez la couverture des Stories (Test Coverage) pour la présentation.

## 4. Résultats observés

Ces résultats viennent d'une exécution réelle de l'application sur des données fictives. Le script envoie les demandes directement au serveur ; TC-14 évalue la fonction d'affichage du tableau de bord. **Refaites les tests à l'écran** avant de les enregistrer dans Xray : le résultat obtenu doit être votre observation. Démarrage : \`npm run demo -- --reset\`.

${execution(1)}

${execution(2)}

### Échec constaté puis corrigé

TC-14 a échoué le 23 décembre 2026 : le tableau de bord affichait « Booked » pour un séjour confirmé (10 février 2027) comme pour un séjour terminé (19 décembre 2026). Preuve : [capture avant correction](TC-14-avant-correction.jpg). Le défaut a ensuite été corrigé. Dans Xray, gardez ce FAIL dans la Test Execution 2 et enregistrez la vérification après correction à part.

Le même essai à l'écran a montré que les messages d'erreur s'affichaient derrière le formulaire ouvert (TC-04, TC-08, TC-11). Ils apparaissent maintenant dans le formulaire.

### Couverture

${table(['Story', 'Critères', 'Tests', 'Résultat'], STORIES.map((x) => { const l = TESTS.filter((y) => y.story === x.id); return [`${jira(x.id)} ${x.titre}`, x.criteres.length, l.map(tc).join(', '), bilan(l)]; }))}

### Analyse

- ${TESTS.length} tests : ${['positif', 'négatif', 'valeur limite'].map((n) => `${TESTS.filter((x) => x.nature === n).length} ${n === 'valeur limite' ? 'de valeurs limites' : `${n}s`}`).join(', ')}. Bilan : ${bilan(TESTS)}.
- Les ${STORIES.length} Stories ont au moins un test. La couverture porte sur les cas principaux, pas sur chaque combinaison.
${echecs.length ? echecs.map((x) => `- **${tc(x)} échoue** (${jira(x.story)}, ${x.titre}). ${res.get(x.id).obtenu}`).join('\n') : '- Aucun échec sur cette exécution.'}
- Les réponses de l'assistant dépendent du modèle : TC-18 a échoué lors d'un essai précédent le 23 décembre 2026, puis réussi. Voir le [rapport de validation](../VALIDATION_TEXT_TO_SQL.md).

## 5. Relier Git à Jira

Utilisez la clé de la Story dans la branche et le commit, uniquement pour des modifications réelles :

\`\`\`text
branche : feature/${jira(15)}-assistant-ia
commit  : ${jira(15)} Ajouter l'assistant en français
commit  : ${jira(16)} Limiter l'assistant à la lecture seule
\`\`\`

L'assistant (${jira(15)}) et sa protection (${jira(16)}) sont les évolutions les plus simples à montrer.

## Usage de l'IA à déclarer

Ce backlog, ces cas de test et la partie assistant ont été préparés avec Claude. Le groupe doit les relire, les adapter et pouvoir les expliquer.
`);
}

executer().then((res) => {
  ecrireFichiers(res);
  console.log('\nFichiers écrits dans docs/jira-xray');
}).catch((err) => { console.error(err.message); process.exitCode = 1; });
