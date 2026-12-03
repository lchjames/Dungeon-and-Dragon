import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL(`../public/assets/${name}.js`, import.meta.url), 'utf8').replace(/^import .*\n/gm, '');
function harness(kind) {
  const requests = [], messages = [], elements = new Map();
  const $ = selector => {
    if (!elements.has(selector)) elements.set(selector, {
      disabled: false, hidden: false, value: '10', textContent: '', innerHTML: '',
      classList: { add() {}, remove() {} }, scrollIntoView() {}
    });
    return elements.get(selector);
  };
  const ctx = vm.createContext({ $, $$: () => [], escapeHtml: String,
    CSS: { escape: String }, toast: (...args) => messages.push(args),
    document: { querySelectorAll: () => [], querySelector: () => ({}) },
    fetch: (url, options) => new Promise((resolve, reject) => requests.push({
      url, options, reject, respond: payload => resolve({ ok: true, status: 200, json: async () => payload })
    })) });
  const code = kind === 'detail'
    ? source('gm-d1').split("\n$$('.side-link')")[0] + '\nrenderCharacterDetail = value => { selectedCharacter = value; }; refreshBootstrap = async () => {};'
    : source('gm-attack-profiles').split("\ndocument.addEventListener('click'")[0];
  vm.runInContext(code, ctx);
  return { $, requests, messages, run: statement => vm.runInContext(statement, ctx) };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const character = id => ({ character: { id } });
const profiles = (id, locked = false) => ({ life: { characterLocked: locked }, profiles: [{ id, name: id }] });

{
  const h = harness('detail');
  const a = h.run("openCharacter('A')");
  const b = h.run("openCharacter('B')");
  h.requests[1].respond(character('B')); await b;
  h.requests[0].respond(character('A')); await a;
  assert.equal(h.run('selectedCharacter.id'), 'B');
  const write = h.run("updateExp('add')");
  const patch = h.requests[2];
  assert.equal(patch.url, '/api/gm/characters/B/exp');
  await h.run("updateExp('add')");
  await h.run("correctResource('HP')");
  assert.equal(h.requests.length, 3);
  const c = h.run("openCharacter('C')");
  h.requests[3].respond(character('C')); await c;
  patch.respond(character('B')); await write;
  assert.equal(h.run('selectedCharacter.id'), 'C');
  const d = h.run("openCharacter('D')");
  h.run('closeCharacter()');
  h.requests[4].respond(character('D')); await d;
  assert.equal(h.run('selectedCharacter'), null);
}
{
  const h = harness('profiles');
  const a = h.run("selectCharacter('A')");
  const b = h.run("selectCharacter('B')");
  h.requests[1].respond(profiles('B')); await b;
  h.requests[0].respond(profiles('A', true)); await a;
  assert.equal(h.run('characterLocked'), false);
  assert.match(h.$('#gm-attack-profile-list').innerHTML, /B/);
  const write = h.run('createProfile()');
  assert.equal(h.requests[2].url, '/api/gm/characters/B/attack-profiles');
  await h.run('createProfile()');
  await h.run("saveProfile('B')");
  assert.equal(h.requests.length, 3);
  const c = h.run("selectCharacter('C')");
  h.requests[3].respond(profiles('C')); await c;
  assert.equal(h.$('#gm-create-attack-profile').disabled, true);
  h.requests[2].respond({}); await write;
  assert.equal(h.$('#gm-create-attack-profile').disabled, false);
  assert.match(h.$('#gm-attack-profile-list').innerHTML, /C/);
  const failed = h.run('createProfile()');
  h.requests[4].reject(new Error('offline')); await tick();
  assert.equal(h.requests[5].options.method, undefined);
  h.requests[5].respond(profiles('C')); await failed;
  assert.equal(h.messages.at(-1)[0], 'offline');
  const d = h.run("selectCharacter('D')");
  h.run("selectCharacter('')");
  h.requests[6].respond(profiles('D')); await d;
  assert.equal(h.$('#gm-create-attack-profile').disabled, true);
  assert.match(h.$('#gm-attack-profile-list').innerHTML, /Open a Character/);
}
console.log('GM Character and Attack Profile selection/mutation regression passed.');
