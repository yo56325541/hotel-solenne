'use strict';

// SOL-14 : générer le rapport d'occupation.
const test = require('node:test');
const assert = require('node:assert/strict');
const { preparer, J } = require('./serveur-test');
const { addDays, monthBounds } = require('../server/dates');

const { appel, reserver, chambreLibre, prix } = preparer(test);
const rapport = (du, au) => appel(`/api/rapport?du=${du}&au=${au}&chambre_id=${chambreLibre}`);

test('SOL-14 : un séjour à cheval sur deux mois est partagé entre les deux rapports', async () => {
  const mois = monthBounds(J(0));
  const suivant = monthBounds(addDays(mois.au, 1));
  // Deux nuits à la fin du premier mois, trois au début du suivant.
  const dates = { date_arrivee: addDays(mois.au, -1), date_depart: addDays(mois.au, 4) };
  assert.equal((await reserver(0, 1, dates)).status, 201);

  const premier = (await rapport(mois.du, mois.au)).data.indicateurs;
  assert.equal(premier.nuitees, 2);
  assert.equal(premier.ca, 2 * prix);
  const second = (await rapport(suivant.du, suivant.au)).data.indicateurs;
  assert.equal(second.nuitees, 3);
  assert.equal(second.ca, 3 * prix);
});

test("SOL-14 : les demandes en attente et les annulations n'entrent pas dans le chiffre d'affaires", async () => {
  await reserver(100, 102, { statut: 'en_attente' });
  await reserver(103, 105, { statut: 'annulee' });
  const { indicateurs } = (await rapport(J(100), J(106))).data;
  assert.equal(indicateurs.ca, 0);
  assert.equal(indicateurs.enAttente, 1);
  assert.equal(indicateurs.annulations, 1);
});

test('SOL-14 : période inversée ou supérieure à 366 jours refusée', async () => {
  assert.equal((await rapport(J(5), J(4))).status, 400);
  assert.equal((await rapport(J(0), J(365))).status, 200);
  assert.equal((await rapport(J(0), J(366))).status, 400);
});
