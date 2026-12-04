import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import worker from '../src/inventory-weapon-gateway.js';

// Exercise the actual deployed Worker code through local HTTP, with fresh
// SQLite storage, real session cookies and no production credentials or writes.
async function testComponent(component) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  function statement(sql, values = []) {
    return {
      bind(...bindings) { return statement(sql, bindings); },
      async first(column) {
        const row = sqlite.prepare(sql).get(...values);
        return column ? row?.[column] ?? null : row || null;
      },
      async all() { return { success: true, results: sqlite.prepare(sql).all(...values) }; },
      async run() {
        const result = sqlite.prepare(sql).run(...values);
        return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
      }
    };
  }
  const env = { DB: {
    prepare: statement,
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const result = [];
        for (const item of statements) {
          // D1 batch results contain rows for SELECT/PRAGMA as well as write meta.
          // SQLite's all() executes either kind and leaves changes() available.
          const query = sqlite.prepare(item.sql);
          const rows = query.all(...item.values);
          result.push({ success: true, results: rows, meta: { changes: sqlite.prepare('SELECT changes() AS value').get().value } });
        }
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    }
  }, ASSETS: { fetch: async () => new Response('Not an API route', { status: 404 }) } };

  // Expose SQL and bindings only to the local test adapter's batch method.
  const makeStatement = statement;
  env.DB.prepare = (sql, values = []) => ({
    ...makeStatement(sql, values), sql, values,
    bind(...bindings) { return env.DB.prepare(sql, bindings); }
  });


  let requests = 0;
  const gmPassword = 'local-playable-fixture-only';
  const server = createServer(async (incoming, outgoing) => {
    requests++;
    try {
      const chunks = [];
      for await (const chunk of incoming) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const request = new Request(`http://127.0.0.1:${server.address().port}${incoming.url}`, {
        method: incoming.method, headers: incoming.headers,
        ...(body.length ? { body } : {})
      });
      const response = await worker.fetch(request, env);
      outgoing.statusCode = response.status;
      for (const [key, value] of response.headers) {
        if (key !== 'set-cookie') outgoing.setHeader(key, value);
      }
      const cookies = response.headers.getSetCookie();
      if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      outgoing.statusCode = 500;
      outgoing.setHeader('Content-Type', 'application/json');
      outgoing.end(JSON.stringify({ ok: false, error: { code: 'LOCAL_FIXTURE_ERROR', message: error.message } }));
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const init = await worker.fetch(new Request(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'gm', password: gmPassword })
    }), env);
    assert.equal(init.status, 401);
    const salt = randomBytes(16);
    sqlite.prepare(`INSERT INTO users (
      id,username,display_name,password_hash,password_salt,password_iterations,role,status,created_at,updated_at
    ) VALUES ('local-admin',?,'gm',?,?,100000,'admin','active',?,?)`)
      .run(`a_${createHash('sha256').update('gm').digest('hex').slice(0, 24)}`,
        pbkdf2Sync(gmPassword, salt, 100000, 32, 'sha256').toString('base64'), salt.toString('base64'), Date.now(), Date.now());

    // Playtests exercise cold databases without preparatory GM reads. The
    // free-action fixture alone seeds tables directly and needs its setup reads.
    const login = await worker.fetch(new Request(`${baseUrl}/api/admin/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'gm', password: gmPassword })
    }), env);
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    for (const path of component === 'free-action' ? ['/api/gm/bootstrap', '/api/gm/combat', '/api/gm/story', '/api/gm/world/runtime'] : []) {
      const warm = await worker.fetch(new Request(`${baseUrl}${path}`, { headers: { Cookie: cookie } }), env);
      assert.equal(warm.status, 200, await warm.text());
    }

    if(component === 'free-action') {
      async function call(path, session, method='GET', body, expected=200) {
        const res=await fetch(baseUrl+path,{method,headers:{Cookie:session||'', 'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
        const data=await res.json();
        assert.equal(res.status,expected,JSON.stringify(data));
        return {data,cookie:res.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')};
      }
      const player=await call('/api/auth/register','','POST',{username:'u_'+createHash('sha256').update('action player').digest('hex').slice(0,24),displayName:'Action Player',password:'dnd-key:1234'},201);
      const playerCookie=player.cookie;
      const me=await call('/api/auth/me',playerCookie);
      const owner=me.data.user.id;
      const conceptPath='/api/player/ability-concepts', gmConceptPath='/api/gm/ability-concepts';
      const conceptInput={name:'萬華鏡',targetPattern:'AREA'};
      await call(gmConceptPath,playerCookie,'GET',undefined,403);
      const preview=(await call(conceptPath+'/preview',playerCookie,'POST',conceptInput)).data.concept;
      assert.equal(preview.mode,'CLARIFY');assert.equal(preview.directions.length,2);
      const conceptBody={...conceptInput,clientRequestId:'fixture-concept-1',directionTitle:preview.directions[0].title,directionDescription:preview.directions[0].description};
      const concept=(await call(conceptPath,playerCookie,'POST',conceptBody,201)).data.concept;
      assert.equal((await call(conceptPath,playerCookie,'POST',conceptBody,201)).data.concept.id,concept.id);
      assert.equal((await call(gmConceptPath,cookie)).data.concepts[0].id,concept.id);
      await call(conceptPath+'/'+concept.id,playerCookie,'PATCH',{status:'REVIEWED',reviewNote:'not allowed'},400);
      await call(gmConceptPath+'/'+concept.id,cookie,'PATCH',{status:'REVIEWED',reviewNote:'Concept accepted for design, not granted'});
      assert.equal((await call(conceptPath,playerCookie)).data.concepts[0].status,'REVIEWED');
      await call(conceptPath+'/'+concept.id,playerCookie,'PATCH',{status:'CANCELLED'},409);
      const formalInput={name:'萬華鏡 GM 手動定義',attributeType:'LIGHT',rankCode:'1',targetPattern:'AREA',mpCost:2,descriptionZh:'GM manually authored fixture'};
      const privateAbility=(await call('/api/gm/abilities',cookie,'POST',{...formalInput,libraryVisibility:'PRIVATE'},201)).data.ability;
      const formal=(await call('/api/gm/abilities',cookie,'POST',formalInput,201)).data.ability;
      const linkConcept=gmConceptPath+'/'+concept.id;
      await call(linkConcept,playerCookie,'POST',{definitionId:formal.id},403);
      await call(linkConcept,cookie,'POST',{definitionId:privateAbility.id},409);
      const wrongTarget=(await call('/api/gm/abilities',cookie,'POST',{...formalInput,targetPattern:'SINGLE'},201)).data.ability;
      await call(linkConcept,cookie,'POST',{definitionId:wrongTarget.id},409);
      const linkedConcept=(await call(linkConcept,cookie,'POST',{definitionId:formal.id})).data.concept;
      assert.equal(linkedConcept.formalDefinition.id,formal.id);
      await call(linkConcept,cookie,'POST',{definitionId:formal.id});
      const otherFormal=(await call('/api/gm/abilities',cookie,'POST',{...formalInput,name:'另一能力'},201)).data.ability;
      await call(linkConcept,cookie,'POST',{definitionId:otherFormal.id},409);
      assert.equal((await call(conceptPath,playerCookie)).data.concepts[0].formalDefinition.name,formal.name);
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM character_acquired_abilities').get().n,0);
      await call('/api/gm/abilities/'+formal.id,cookie,'PATCH',{libraryVisibility:'PRIVATE'});
      const hiddenConcept=(await call(conceptPath,playerCookie)).data.concepts[0];
      assert.equal(hiddenConcept.formalDefinition,null);assert.equal(hiddenConcept.formalDefinitionLinked,true);


      sqlite.prepare("INSERT INTO characters(id,owner_user_id,name,status,created_at,updated_at) VALUES ('fixture-action',?,'Free Action Hero','active',?,?)").run(owner,Date.now(),Date.now());
      const path='/api/player/characters/fixture-action/free-actions';
      await call(path,'','GET',undefined,401);
      await call('/api/gm/free-actions',playerCookie,'GET',undefined,403);
      const body={declaration:'Inspect the ancient door',clientRequestId:'fixture-key-1',context:{fake:true}};
      const a=(await call(path,playerCookie,'POST',body,201)).data.action;
      const guidancePath='/api/gm/free-actions/'+a.id+'/guidance';
      await call(guidancePath,playerCookie,'GET',undefined,403);
      const guidance=(await call(guidancePath,cookie)).data;
      assert.equal(guidance.guidance.source,'LOCAL_RULE_HINTS');
      assert.equal(guidance.guidance.skills[0].key,'investigation');
      assert.equal(guidance.aiAvailable,false);
      await call(guidancePath,cookie,'POST',{useAI:false},400);
      const fallback=(await call(guidancePath,cookie,'POST',{useAI:true})).data;
      assert.equal(fallback.fallbackReason,'AI_NOT_CONFIGURED');
      assert.equal((await call(path,playerCookie)).data.actions[0].status,'PENDING');
      const duplicate=(await call(path,playerCookie,'POST',body,201)).data.action;
      assert.equal(duplicate.id,a.id);
      await call(path,playerCookie,'POST',{...body,declaration:'Different'},409);
      const queue=(await call('/api/gm/free-actions',cookie)).data.actions;
      assert.equal(queue.length,1);assert.equal(queue[0].context,null);
      sqlite.prepare("INSERT INTO character_skills(id,character_id,key,label,natural_value,created_at,updated_at) VALUES ('fixture-perception','fixture-action','perception','察覺',30,?,?)").run(Date.now(),Date.now());
      const gmChecks='/api/gm/characters/fixture-action/basic-skill-checks';

      const check=(await call(gmChecks,cookie,'POST',{skillKey:'perception',rawRoll:10,meaningfulReason:'Inspect door',context:{gmSecret:'hidden'}},201)).data.check;
      const link='/api/gm/free-actions/'+a.id+'/skill-checks';
      await call(link,playerCookie,'POST',{checkId:check.id},403);
      const linked=(await call(link,cookie,'POST',{checkId:check.id})).data.action;
      assert.equal(linked.checks[0].id,check.id);
      await call(link,cookie,'POST',{checkId:check.id});
      const linkedPlayer=(await call(path,playerCookie)).data.actions[0].checks;
      assert.equal(linkedPlayer.length,1);
      assert.equal(linkedPlayer[0].rawRoll,10);
      assert.equal(linkedPlayer[0].context,undefined);
      assert.equal(linkedPlayer[0].meaningfulReason,undefined);
      const playerChecks=(await call('/api/player/characters/fixture-action/basic-skill-checks',playerCookie)).data.checks;
      assert.equal(playerChecks[0].id,check.id);
      const second=(await call(path,playerCookie,'POST',{...body,clientRequestId:'fixture-key-other'},201)).data.action;
      await call('/api/gm/free-actions/'+second.id+'/skill-checks',cookie,'POST',{checkId:check.id},409);
      await call(path+'/'+second.id,playerCookie,'PATCH',{status:'CANCELLED'});
      sqlite.prepare("INSERT INTO characters(id,name,status,created_at,updated_at) VALUES ('fixture-opponent','Hidden opponent','active',?,?)").run(Date.now(),Date.now());
      sqlite.prepare("INSERT INTO character_skills(id,character_id,key,label,natural_value,created_at,updated_at) VALUES ('fixture-opponent-perception','fixture-opponent','perception','察覺',30,?,?)").run(Date.now(),Date.now());
      const opposition=(await call('/api/gm/basic-skill-opposed-checks',cookie,'POST',{
        source:{characterId:'fixture-action',skillKey:'perception',rawRoll:10},
        resistance:{characterId:'fixture-opponent',skillKey:'perception',rawRoll:10},
        meaningfulReason:'Opposed inspection',context:{secret:'hidden'}
      },201)).data.opposedCheck;
      await call(link,cookie,'POST',{checkId:opposition.resistance.id},409);
      const opposedLinked=(await call(link,cookie,'POST',{checkId:opposition.source.id})).data.action;
      assert.equal(opposedLinked.checks.find(c=>c.id===opposition.source.id).opposed.side,'SOURCE');
      const playerOpposition=(await call(path,playerCookie)).data.actions.find(r=>r.id===a.id).checks.find(c=>c.id===opposition.source.id);
      assert.equal(playerOpposition.opposed.resistancePriorityOnTie,true);
      assert.equal(playerOpposition.opposed.sourceStrictlyBreaksResistance,false);
      assert.equal(playerOpposition.opposed.side,'SOURCE');
      assert(!JSON.stringify(playerOpposition).includes('fixture-opponent'));
      assert(!JSON.stringify(playerOpposition).includes('hidden'));
      await call('/api/gm/free-actions/'+a.id,cookie,'PATCH',{status:'RESOLVED',narrative:'You notice a mark.'});
      await call(path+'/'+a.id,playerCookie,'PATCH',{status:'CANCELLED'},409);
      const history=(await call(path,playerCookie)).data.actions;
      const resolved=history.find(r=>r.id===a.id);
      assert.equal(resolved.narrative,'You notice a mark.');
      assert.equal(resolved.status,'RESOLVED');
      assert.equal(resolved.checks.length,2);
      assert.equal((await call('/api/gm/free-actions',cookie)).data.actions.length,0);
      // Seed real D1 runtime tables in the local fixture; the user declaration
      // must capture its own authoritative position, never client context.
      sqlite.exec(`
        INSERT INTO scenarios(id,name,created_by_user_id,created_at,updated_at) VALUES('fixture-scenario','Scenario','local-admin',1,1);
        INSERT INTO scenes(id,scenario_id,name,created_at,updated_at) VALUES('fixture-scene','fixture-scenario','Scene',1,1);
        INSERT INTO world_locations(id,name,created_by_user_id,created_at,updated_at) VALUES('fixture-location','Location','local-admin',1,1);
        INSERT INTO map_templates(id,location_id,name,width,height,created_by_user_id,created_at,updated_at) VALUES('fixture-template','fixture-location','Map',3,3,'local-admin',1,1);
        INSERT INTO scenario_runs(id,scenario_id,created_by_user_id,created_at,updated_at) VALUES('fixture-run','fixture-scenario','local-admin',1,1);
        INSERT INTO scene_runs(id,scenario_run_id,scene_id,created_at,updated_at) VALUES('fixture-scene-run','fixture-run','fixture-scene',1,1),('fixture-other-run','fixture-run','fixture-scene',1,1);
        INSERT INTO runtime_map_instances(id,scene_run_id,scenario_run_id,scene_id,location_id,map_template_id,source_map_version,map_name_snapshot,location_name_snapshot,width,height,created_at,updated_at)
          VALUES('fixture-map','fixture-scene-run','fixture-run','fixture-scene','fixture-location','fixture-template',1,'Map','Location',3,3,1,1),
          ('fixture-other-map','fixture-other-run','fixture-run','fixture-scene','fixture-location','fixture-template',1,'Other map','Location',3,3,1,1);
        INSERT INTO runtime_entity_positions(id,map_instance_id,entity_type,entity_id,x,y,placed_by_user_id,created_at,updated_at)
          VALUES('fixture-position','fixture-map','character','fixture-action',1,2,'local-admin',1,1);
      `);
      await call('/api/gm/story-events?sceneId=fixture-scene',cookie);
      const readinessPath='/api/gm/scenarios/fixture-scenario/readiness';
      await call(readinessPath,playerCookie,'GET',undefined,403);
      const notReady=(await call(readinessPath,cookie)).data.scenes[0];
      assert.equal(notReady.ready,false);
      assert(notReady.issues.some(i=>i.code==='MAP_REQUIRED'));
      sqlite.exec("INSERT INTO scene_map_bindings(scene_id,location_id,map_template_id,created_at,updated_at) VALUES('fixture-scene','fixture-location','fixture-template',1,1)");
      const ready=(await call(readinessPath,cookie)).data.scenes[0];
      assert.equal(ready.ready,true);
      assert(ready.issues.some(i=>i.code==='NO_CHARACTER_SPAWN'));
      assert(ready.issues.some(i=>i.code==='ACTIVE_RUNTIME'));
      await call(readinessPath,cookie,'POST',{},405);

      sqlite.exec(`INSERT INTO story_events(id,scene_id,name,trigger_type,created_by_user_id,created_at,updated_at)
          VALUES('fixture-event','fixture-scene','Hidden plot event','MANUAL','local-admin',1,1);
      `);
      const b=(await call(path,playerCookie,'POST',{...body,clientRequestId:'fixture-key-2'},201)).data.action;
      const joined=Date.now();
      sqlite.prepare("UPDATE runtime_entity_positions SET created_at=? WHERE id='fixture-position'").run(joined);
      sqlite.prepare("INSERT INTO runtime_story_narratives(id,scene_run_id,story_event_id,narrative_text,created_at) VALUES (?,?,'fixture-event',?,?)").run('journal-old','fixture-scene-run','Before joining',joined-1);
      sqlite.prepare("INSERT INTO runtime_story_narratives(id,scene_run_id,story_event_id,narrative_text,created_at) VALUES (?,?,'fixture-event',?,?)").run('journal-public','fixture-scene-run','The door opens',Date.now());
      sqlite.prepare("INSERT INTO runtime_story_narratives(id,scene_run_id,story_event_id,narrative_text,created_at) VALUES (?,?,'fixture-event',?,?)").run('journal-hidden','fixture-other-run','Hidden other scene',Date.now());
      const journalPath='/api/player/characters/fixture-action/journal';
      const journal=(await call(journalPath,playerCookie)).data.scenes;
      assert.equal(journal.length,1);assert.equal(journal[0].sceneRunId,'fixture-scene-run');
      assert.equal(journal[0].narratives[0].text,'The door opens');
      assert(!JSON.stringify(journal).includes('Hidden other scene'));
      assert(!JSON.stringify(journal).includes('Before joining'));
      assert(!JSON.stringify(journal).includes('fixture-event'));
      await call('/api/player/characters/fixture-opponent/journal',playerCookie,'GET',undefined,403);
      await call(journalPath,playerCookie,'POST',{},405);
      const pending=(await call('/api/gm/free-actions',cookie)).data.actions.find(r=>r.id===b.id);
      assert.equal(pending.context.mapInstanceId,'fixture-map');assert.equal(pending.context.x,1);
      const putStory=sqlite.prepare("INSERT INTO runtime_story_event_executions(id,story_event_id,scene_run_id,map_instance_id,status,trigger_type,effects_applied_json,activated_by_user_id,created_at) VALUES (?,'fixture-event',?,?,?,'MANUAL','[1]','local-admin',?)");
      putStory.run('fixture-good-exec','fixture-scene-run','fixture-map','applied',Date.now());
      putStory.run('fixture-old-exec','fixture-scene-run','fixture-map','applied',1);
      putStory.run('fixture-failed-exec','fixture-scene-run','fixture-map','failed',Date.now());
      putStory.run('fixture-other-exec','fixture-other-run','fixture-other-map','applied',Date.now());
      const storyPath='/api/gm/free-actions/'+b.id+'/story-executions';
      await call(storyPath,playerCookie,'GET',undefined,403);
      assert.deepEqual((await call(storyPath,cookie)).data.executions.map(x=>x.id),['fixture-good-exec']);
      for(const executionId of ['fixture-old-exec','fixture-failed-exec','fixture-other-exec'])await call(storyPath,cookie,'POST',{executionId},409);
      const storyLinked=(await call(storyPath,cookie,'POST',{executionId:'fixture-good-exec'})).data.action;
      assert.equal(storyLinked.storyLinks[0].eventName,'Hidden plot event');
      await call(storyPath,cookie,'POST',{executionId:'fixture-good-exec'});
      assert.equal((await call(storyPath,cookie)).data.executions.length,0);
      const playerStory=(await call(path,playerCookie)).data.actions.find(r=>r.id===b.id);
      assert.equal(playerStory.storyLinks,undefined);
      assert(!JSON.stringify(playerStory).includes('Hidden plot event'));
      await call(path+'/'+b.id,playerCookie,'PATCH',{status:'CANCELLED'});
      await call('/api/gm/free-actions/'+b.id,cookie,'PATCH',{status:'RESOLVED',narrative:'Too late'},409);
      const gmHistory=(await call('/api/gm/free-actions?history=1',cookie)).data.actions;
      assert.equal(gmHistory.find(r=>r.id===b.id).storyLinks.length,1);
      putStory.run('fixture-late-exec','fixture-scene-run','fixture-map','applied',Date.now());
      await call(storyPath,cookie,'POST',{executionId:'fixture-late-exec'},409);
      const runPath='/api/gm/world/runtime/scenario-runs/fixture-run/close';
      await call(runPath,playerCookie,'POST',{status:'completed'},403);
      await call(runPath,cookie,'POST',{status:'completed'},409);
      await call('/api/gm/world/runtime/maps/fixture-map/close',cookie,'POST',{completeScenarioRun:true},409);
      await call('/api/gm/world/runtime/maps/fixture-map/close',cookie,'POST',{completeScenarioRun:false});
      await call(runPath,cookie,'POST',{status:'completed'},409);
      await call('/api/gm/world/runtime/maps/fixture-other-map/close',cookie,'POST',{completeScenarioRun:false});
      const closed=(await call(runPath,cookie,'POST',{status:'completed'})).data.scenarioRun;
      assert.equal(closed.status,'completed');
      assert.equal((await call(runPath,cookie,'POST',{status:'completed'})).data.alreadyClosed,true);
      await call(runPath,cookie,'POST',{status:'aborted'},409);
      await call('/api/gm/world/runtime/scene-runs',cookie,'POST',{sceneId:'fixture-scene',scenarioRunId:'fixture-run'},409);
      assert.throws(()=>sqlite.exec("INSERT INTO scene_runs(id,scenario_run_id,scene_id,created_at,updated_at) VALUES('race-fixture','fixture-run','fixture-scene',1,1)"),/SCENARIO_RUN_INACTIVE/);
      const archivedJournal=(await call(journalPath,playerCookie)).data.scenes[0];
      assert.equal(archivedJournal.scenarioStatus,'completed');
      assert.equal(archivedJournal.sceneStatus,'completed');
      const direct=(await call(path,playerCookie,'POST',{declaration:'Direct check fixture',clientRequestId:'fixture-direct-roll-1'},201)).data.action;
      const directPath='/api/gm/free-actions/'+direct.id+'/roll-skill-check';
      const directRequest={skillKey:'perception',meaningfulReason:'GM confirmed direct check',totalModifier:0};
      await call(directPath,playerCookie,'POST',directRequest,403);
      assert.equal((await call(directPath,cookie)).data.skills[0].key,'perception');
      const directResults=await Promise.all([call(directPath,cookie,'POST',directRequest),call(directPath,cookie,'POST',directRequest)]);
      const rolled=directResults[0].data.action;
      assert.equal(directResults[1].data.action.checks[0].id,rolled.checks[0].id);
      assert.equal(rolled.checks.length,1);
      assert.equal((await call(directPath,cookie,'POST',directRequest)).data.action.checks[0].id,rolled.checks[0].id);
      await call(directPath,cookie,'POST',{...directRequest,totalModifier:1},409);
      await call('/api/gm/free-actions/'+direct.id,cookie,'PATCH',{status:'RESOLVED',narrative:'Direct check adjudicated'});
      assert.equal((await call(directPath,cookie,'POST',directRequest)).data.action.checks[0].id,rolled.checks[0].id);

      const cancelled=(await call(path,playerCookie,'POST',{declaration:'Cancelled check fixture',clientRequestId:'fixture-cancel-roll-1'},201)).data.action;
      await call(path+'/'+cancelled.id,playerCookie,'PATCH',{status:'CANCELLED'});
      await call('/api/gm/free-actions/'+cancelled.id+'/roll-skill-check',cookie,'POST',directRequest,409);

      const directOpp=(await call(path,playerCookie,'POST',{declaration:'Direct opposed fixture',clientRequestId:'fixture-direct-opp-1'},201)).data.action;
      const oppPath='/api/gm/free-actions/'+directOpp.id+'/roll-opposed-check';
      const oppBody={ownSide:'RESISTANCE',ownSkillKey:'perception',ownModifier:0,otherCharacterId:'fixture-opponent',otherSkillKey:'perception',otherModifier:0,meaningfulReason:'GM confirmed opposition'};
      await call(oppPath,playerCookie,'POST',oppBody,403);
      assert((await call(oppPath,cookie)).data.characters.some(c=>c.id==='fixture-opponent'));
      const pair=await Promise.all([call(oppPath,cookie,'POST',oppBody),call(oppPath,cookie,'POST',oppBody)]);
      const ownCheck=pair[0].data.action.checks[0];
      assert.equal(ownCheck.opposed.side,'RESISTANCE');
      assert.equal(pair[1].data.action.checks[0].id,ownCheck.id);
      const visible=(await call(path,playerCookie)).data.actions.find(a=>a.id===directOpp.id);
      assert.equal(visible.checks.length,1);assert(!JSON.stringify(visible).includes('fixture-opponent'));
      await call(oppPath,cookie,'POST',{...oppBody,ownSide:'SOURCE'},409);
      await call('/api/gm/free-actions/'+directOpp.id,cookie,'PATCH',{status:'RESOLVED',narrative:'Opposition adjudicated'});
      await call(oppPath,cookie,'POST',oppBody);
      console.log('Local Worker HTTP/SQLite free-action: passed');
      return;
    }
    const script = fileURLToPath(new URL(`../scripts/production-alpha-${component}-e2e.mjs`, import.meta.url));
    // Only local fixture credentials and an ephemeral loopback address are passed.
    // Do not inherit production execution configuration or real credentials.
    const { stdout } = await promisify(execFile)(process.execPath, [script], {
      env: { DND_ALPHA_EXECUTE: '1', DND_ALPHA_BASE_URL: baseUrl, DND_ALPHA_GM_USERNAME: 'gm', DND_ALPHA_GM_PASSWORD: gmPassword },
      timeout: 30000
    });
    const result = JSON.parse(stdout);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.notEqual(result.mode, 'plan-only');
    assert(requests > 15, `${component} must exercise the real HTTP flow`);
    console.log(`Local Worker HTTP/SQLite ${component}: passed (${requests} requests)`);
  } finally {
    await new Promise(resolve => server.close(resolve));
    sqlite.close();
  }
}

const components = [
  'story-interact-object', 'scene-transition', 'story-combat', 'story-boss',
  'runtime-resolution', 'scene-transition-authoring', 'story-object-state', 'combat', 'free-action'
];
if (process.argv[2]) {
  assert(components.includes(process.argv[2]));
  try { await testComponent(process.argv[2]); }
  catch (error) {
    console.error(process.argv[2], error.stdout, error.stderr);
    throw error;
  }
} else {
  // Each component gets a fresh process and fixture so Worker schema caches
  // cannot accidentally refer to the previous in-memory database.
  for (const component of components) {
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), component], { timeout: 45000 });
      console.log(stdout.trim());
    } catch (error) {
      console.error(error.stdout, error.stderr);
      throw error;
    }
  }
}
