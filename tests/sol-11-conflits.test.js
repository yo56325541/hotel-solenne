'use strict';

// SOL-11 : empêcher les réservations impossibles.
const test = require('node:test');
const assert = require('node:assert/strict');
const { preparer, J } = require('./serveur-test');

const { appel, reserver, chambreLibre } = preparer(test);

test('SOL-11 : tout chevauchement est refusé', async () => {
  assert.equal((await reserver(10, 15)).status, 201);
  for (const [a, d] of [[10, 15], [9, 11], [14, 16], [11, 12], [9, 16]]) {
    assert.equal((await reserver(a, d)).status, 409, `du jour ${a} au jour ${d}`);
  }
});

test("SOL-11 : un séjour peut commencer le jour du départ d'un autre", async () => {
  assert.equal((await reserver(20, 22)).status, 201);
  assert.equal((await reserver(22, 24)).status, 201);
  assert.equal((await reserver(18, 20)).status, 201);
});

test('SOL-11 : la capacité de la chambre est respectée', async () => {
  assert.equal((await reserver(30, 31, { nb_personnes: 3 })).status, 400);
  assert.equal((await reserver(30, 31, { nb_personnes: 2 })).status, 201);
});

test('SOL-11 : déplacer un séjour sur un autre est refusé, le garder sur ses dates est accepté', async () => {
  await reserver(40, 42);
  const { data } = await reserver(44, 46);
  const modifier = (a, d) => appel(`/api/reservations/${data.id}`, {
    client_id: 1, chambre_id: chambreLibre, date_arrivee: J(a), date_depart: J(d), nb_personnes: 1, statut: 'confirmee',
  }, 'PUT');
  assert.equal((await modifier(41, 45)).status, 409);
  assert.equal((await modifier(44, 47)).status, 200);
});
