// Script pour installer les dépendances manquantes via node child_process
const { execSync } = require('child_process');
const deps = ['express-session', 'bcryptjs'];
for (const dep of deps) {
  try {
    require(dep);
    console.log(`${dep} déjà installé`);
  } catch {
    console.log(`Installation de ${dep}...`);
    try {
      execSync(`node "${process.execPath}" "${require.resolve('npm/bin/npm-cli.js')}" install ${dep}`, {
        stdio: 'inherit',
        cwd: __dirname,
      });
    } catch (e) {
      console.error(`Échec: ${e.message}`);
    }
  }
}
