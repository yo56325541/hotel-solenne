'use strict';

// SOL-12 : annuler une réservation depuis la réception.
const test = require('node:test');
const assert = require('node:assert/strict');
const { preparer, J } = require('./serveur-test');

const { appel, reserver, chambreLibre } = preparer(test);

test('SOL-12 : la chambre annulée redevient libre et peut être vendue de nouveau', async () => {
  const { data } = await reserver(0, 3);
  const libre = async () => (await appel(`/api/chambres?arrivee=${J(0)}&depart=${J(3)}`)).data.find((c) => c.id === chambreLibre).libre;
  assert.equal(await libre(), false);
  assert.equal((await appel(`/api/reservations/${data.id}/annuler`, {})).data.statut, 'annulee');
  assert.equal(await libre(), true);
  assert.equal((await reserver(0, 3)).status, 201);
});

test('SOL-12 : une seconde annulation est refusée', async () => {
  const { data } = await reserver(10, 12);
  assert.equal((await appel(`/api/reservations/${data.id}/annuler`, {})).status, 200);
  assert.equal((await appel(`/api/reservations/${data.id}/annuler`, {})).status, 409);
});

test('SOL-12 : un séjour terminé ou inexistant ne peut pas être annulé', async () => {
  const { data } = await reserver(20, 22, { statut: 'terminee' });
  assert.equal((await appel(`/api/reservations/${data.id}/annuler`, {})).status, 409);
  assert.equal((await appel('/api/reservations/999999/annuler', {})).status, 404);
});
