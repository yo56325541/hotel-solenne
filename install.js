const { execSync } = require('child_process');
const npmCli = 'C:\\Program Files\\nodejs\\node_modules\\npm\\bin\\npm-cli.js';
execSync(
  '"' + process.execPath + '" "' + npmCli + '" install express-session bcryptjs',
  { stdio: 'inherit', cwd: __dirname }
);
