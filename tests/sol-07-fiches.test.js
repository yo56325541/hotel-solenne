'use strict';

// SOL-7 : gérer les clients et les chambres. L'ajout de photo est testé dans client.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { preparer } = require('./serveur-test');

const { appel } = preparer(test);
const fiche = (extra) => ({ prenom: 'Lina', nom: 'Essai', email: 'lina.essai@example.com', ...extra });
const chambre = (extra) => ({ numero: '901', type: 'Double', etage: 9, capacite: 2, prix_nuit: 120, ...extra });

test("SOL-7 : un e-mail déjà utilisé est refusé, même avec d'autres majuscules", async () => {
  assert.equal((await appel('/api/clients', fiche())).status, 201);
  assert.equal((await appel('/api/clients', fiche({ prenom: 'Autre', email: 'LINA.ESSAI@example.com' }))).status, 409);
});

test('SOL-7 : la capacité doit être comprise entre 1 et 12', async () => {
  const codes = [];
  for (const [i, capacite] of [0, 1, 12, 13].entries()) {
    codes.push((await appel('/api/chambres', chambre({ numero: `90${i}`, capacite }))).status);
  }
  assert.deepEqual(codes, [400, 201, 201, 400]);
});

test('SOL-7 : une fiche client peut être modifiée puis supprimée', async () => {
  const { data } = await appel('/api/clients', fiche({ email: 'modif@example.com' }));
  const modifiee = await appel(`/api/clients/${data.id}`, fiche({ email: 'modif@example.com', ville: 'Tunis' }), 'PUT');
  assert.equal(modifiee.data.ville, 'Tunis');
  assert.equal((await appel(`/api/clients/${data.id}`, undefined, 'DELETE')).status, 200);
  assert.equal((await appel(`/api/clients/${data.id}`)).status, 404);
});
