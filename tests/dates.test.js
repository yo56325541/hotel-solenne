'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { daterQuestion } = require('../server/assistant/llm');

const cas = [
  ['CA de ce mois-ci ?', '2026-11-18', "CA de ce mois-ci [BETWEEN '2026-11-01' AND '2026-11-30'] ?"],
  ['CA du mois dernier ?', '2026-01-31', "CA du mois dernier [BETWEEN '2025-12-01' AND '2025-12-31'] ?"],
  ['le mois prochain', '2026-12-31', "le mois prochain [BETWEEN '2027-01-01' AND '2027-01-31']"],
  ['cette semaine', '2026-11-22', "cette semaine [BETWEEN '2026-11-16' AND '2026-11-22']"],
  ['les 7 prochains jours', '2026-11-18', "les 7 prochains jours [BETWEEN '2026-11-18' AND '2026-11-25']"],
  ["aujourd’hui ou demain", '2026-02-28', "aujourd’hui [= '2026-02-28'] ou demain [= '2026-03-01']"],
  ['Combien de chambres ?', '2026-11-18', 'Combien de chambres ?'],
];
for (const [q, jour, attendu] of cas) {
  test(`période : « ${q} » le ${jour}`, () => assert.equal(daterQuestion(q, jour), attendu));
}
