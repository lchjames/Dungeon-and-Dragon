import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeStoryEventStructure } from '../src/story-event-rules.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const guide = read('public/playtest/gm/index.html');
for (const path of ['public/index.html', 'public/playtest/index.html', 'public/gm/index.html']) {
  assert.match(read(path), /href="\/playtest\/gm\/"/, `${path} must link to the GM playtest guide`);
}
for (const [, target] of guide.matchAll(/href="#([^"]+)"/g)) {
  assert(guide.includes(`id="${target}"`), `Missing guide anchor: ${target}`);
}
const samples = Object.fromEntries([...guide.matchAll(/<pre data-story-json="([^"]+)">([\s\S]+?)<\/pre>/g)]
  .map(([, name, raw]) => [name, JSON.parse(raw)]));
assert.equal(Object.keys(samples).length, 7);
const object = normalizeStoryEventStructure({
  triggerType: 'interact_object', trigger: samples['object-trigger'],
  conditions: samples['object-conditions'], effects: samples['object-effects']
});
const encounter = normalizeStoryEventStructure({
  triggerType: 'manual', trigger: {},
  conditions: samples['encounter-conditions'], effects: samples['encounter-effects']
});
const continuation = normalizeStoryEventStructure({
  triggerType: 'manual', trigger: {},
  conditions: samples['continue-conditions'], effects: samples['continue-effects']
});
const flag = object.effects.find(effect => effect.type === 'set_flag');
assert.equal(flag.key, 'playtest.tablet_read');
assert.equal(encounter.conditions.find(condition => condition.type === 'flag_equals').key, flag.key);
assert.equal(continuation.conditions.find(condition => condition.type === 'flag_equals').key, flag.key);
assert.equal(encounter.effects.find(effect => effect.type === 'activate_encounter').encounterId,
  encounter.conditions.find(condition => condition.type === 'encounter_status').encounterId);
assert.match(guide, /Start Combat on This Map/);
assert.match(guide, /Complete Scenario Run/);
assert.match(guide, /Close Runtime/);
assert.match(guide, /完成冒險/);
assert.match(guide, /GM 裁決輔助/);
const playerGuide = read('public/playtest/index.html');
for (const label of ['自由行動', '冒險記錄', '自創能力概念']) assert(playerGuide.includes(label));
assert.match(read('docs/ROADMAP_ACCEPTANCE.md'), /No successful authorised execution recorded/);
assert.match(guide, /href="\/assets\/playtest\.css"/);
console.log('GM playtest guide links, anchors and canonical Story JSON validated.');
