'use strict';

// SOL-9 : voir les chambres libres sur des dates.
const test = require('node:test');
const assert = require('node:assert/strict');
const { preparer, J } = require('./serveur-test');

const { appel, reserver, chambreLibre, chambreEnMaintenance } = preparer(test);
const voir = async (id, a, d) => (await appel(`/api/chambres?arrivee=${J(a)}&depart=${J(d)}`)).data.find((c) => c.id === id);

test('SOL-9 : une chambre réservée sur la période est indiquée comme prise', async () => {
  assert.equal((await voir(chambreLibre, 0, 3)).libre, true);
  const { data } = await reserver(0, 3);
  const prise = await voir(chambreLibre, 1, 2);
  assert.equal(prise.libre, false);
  assert.ok(prise.conflit.includes(data.reference));
  assert.equal((await voir(chambreLibre, 3, 5)).libre, true);
});

test('SOL-9 : une chambre en maintenance ne peut pas être choisie', async () => {
  const chambre = await voir(chambreEnMaintenance, 0, 3);
  assert.equal(chambre.libre, false);
  assert.equal(chambre.conflit, 'En maintenance');
  assert.equal((await reserver(0, 3, { chambre_id: chambreEnMaintenance })).status, 409);
});

test('SOL-9 : des dates invalides sont refusées', async () => {
  assert.equal((await appel(`/api/chambres?arrivee=${J(3)}&depart=${J(3)}`)).status, 400);
  assert.equal((await appel(`/api/chambres?arrivee=${J(3)}`)).status, 400);
});
