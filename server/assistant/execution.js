'use strict';

const path = require('path');
const { spawn } = require('child_process');

const MAX_LIGNES = 100;
const DELAI_MS = 5000;

/** Exécute une requête déjà vérifiée. Ne rejette jamais : renvoie {erreur, interdit} en cas d'échec. */
function executerSql(fichier, sql, { max = MAX_LIGNES, delai = DELAI_MS } = {}) {
  return new Promise((resolve) => {
    const enfant = spawn(process.execPath, ['--no-warnings', path.join(__dirname, 'executeur-sql.js')], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    let sortie = '';
    let expire = false;
    const minuteur = setTimeout(() => { expire = true; enfant.kill(); }, delai);
    enfant.stdout.setEncoding('utf8');
    enfant.stdout.on('data', (part) => { sortie += part; });
    enfant.stdin.on('error', () => {});
    enfant.on('error', (err) => { clearTimeout(minuteur); resolve({ erreur: err.message }); });
    enfant.on('close', () => {
      clearTimeout(minuteur);
      if (expire) return resolve({ erreur: 'Requête trop longue, interrompue.', expire: true });
      try {
        resolve(JSON.parse(sortie));
      } catch {
        resolve({ erreur: "L'exécution de la requête a échoué." });
      }
    });
    enfant.stdin.end(JSON.stringify({ fichier, sql, max }));
  });
}

module.exports = { executerSql, MAX_LIGNES };
