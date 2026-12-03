import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ABILITY_RANK_POWER_INDEX, abilityPowerReference, defaultAbilityPowerIndex } from '../src/ability-rules.js';
import { createAbilityDefinition, updateAbilityDefinition, loadAbilityDefinition } from '../src/ability-authority.js';

assert.deepEqual(Object.values(ABILITY_RANK_POWER_INDEX), [1,3,9,27,81,243,729,2187,6561]);
for (const rank of ['SPECIAL', 10, null, '']) assert.equal(defaultAbilityPowerIndex(rank), null);
const ranked = abilityPowerReference('5', 30);
assert.deepEqual(ranked, { kind:'RANK_INDEX', powerIndex:81, referenceMpCost:40, approvedMpCost:30, lowerAnchor:null, upperAnchor:null });
const special = abilityPowerReference('SPECIAL', 30);
assert.equal(special.powerIndex, null);
assert.deepEqual(special.lowerAnchor, { rankCode:'4', mpCost:20, powerIndex:27 });
assert.deepEqual(special.upperAnchor, { rankCode:'5', mpCost:40, powerIndex:81 });
assert.equal(abilityPowerReference('SPECIAL', 20).lowerAnchor.rankCode, '4');
assert.equal(abilityPowerReference('SPECIAL', 20).upperAnchor.rankCode, '4');
assert.equal(abilityPowerReference('SPECIAL', 1000).upperAnchor, null);
assert.equal(abilityPowerReference('SPECIAL', null).lowerAnchor, null);
assert.equal(abilityPowerReference(null, null).kind, 'UNCLASSIFIED');

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE characters(id TEXT PRIMARY KEY); INSERT INTO users VALUES (\'gm-fixture\');');
const prepare = (sql, bindings = []) => ({
  sql, bindings,
  bind(...values) { return prepare(sql, values); },
  async first() { return db.prepare(sql).get(...bindings) || null; },
  async all() { return { results:db.prepare(sql).all(...bindings) }; }
});
const env = { DB:{ prepare, async batch(statements) {
  db.exec('BEGIN');
  try {
    const results = statements.map(({sql,bindings}) => db.prepare(sql).run(...bindings));
    db.exec('COMMIT'); return results;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
} } };
try {
  const created = await createAbilityDefinition(env, {
    canonicalNameZh:'Power test', attributeType:'FIRE', rankCode:'5', mpCost:30,
    powerReference:{kind:'RANK_INDEX',powerIndex:99999}
  }, 'gm-fixture');
  assert.deepEqual(created.powerReference, ranked, 'Client cannot supply derived Power Index.');
  const edited = await updateAbilityDefinition(env, created.id, {
    rankCode:'SPECIAL', mpCost:30, powerReference:{powerIndex:99999}
  }, 'gm-fixture');
  assert.deepEqual(edited.powerReference, special);
  assert.deepEqual((await loadAbilityDefinition(env, created.id)).powerReference, special);
  const revisions = db.prepare('SELECT new_profile_json, previous_profile_json, change_source FROM ability_definition_revision_history').all();
  const create = revisions.find(r => r.change_source==='GM_CREATE');
  const edit = revisions.find(r => r.change_source==='GM_EDIT');
  assert.deepEqual(JSON.parse(create.new_profile_json).powerReference, ranked);
  assert.deepEqual(JSON.parse(edit.previous_profile_json).powerReference, ranked);
  assert.deepEqual(JSON.parse(edit.new_profile_json).powerReference, special);
} finally { db.close(); }
console.log('Canonical Rank Power Index, SPECIAL MP anchors and persisted revision snapshots passed.');
