import { listCanonicalBasicSkills, resolveAndRecordBasicSkillCheck } from './basic-skill-check-authority.js';
import { getActionGuidance } from './gm-action-guidance.js';
import { ensureOpposedD100Authority, resolveAndRecordOpposedD100 } from './opposed-d100-authority.js';
const schema = "CREATE TABLE IF NOT EXISTS free_action_requests (\n  id TEXT PRIMARY KEY,\n  character_id TEXT NOT NULL REFERENCES characters(id),\n  owner_user_id TEXT NOT NULL REFERENCES users(id),\n  client_request_id TEXT NOT NULL,\n  declaration TEXT NOT NULL,\n  context_json TEXT NOT NULL DEFAULT 'null',\n  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RESOLVED','REJECTED','CANCELLED')),\n  narrative TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL,\n  decided_at INTEGER,\n  decided_by_user_id TEXT REFERENCES users(id),\n  UNIQUE(character_id,client_request_id)\n);\nCREATE INDEX IF NOT EXISTS idx_free_action_queue ON free_action_requests(status,created_at);".split(";").map(s => s.trim()).filter(Boolean);
async function ensure(env) {
  for (const sql of schema) await env.DB.prepare(sql).run();
}
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status, code: 'FREE_ACTION_ERROR' });
}
async function views(env,rows,gm) {
  const grouped=new Map(), storyGrouped=new Map();
  for(let offset=0;offset<rows.length;offset+=50){
    const ids=rows.slice(offset,offset+50).map(row=>row.id);
    const {results:checks}=await env.DB.prepare(`SELECT l.action_id AS actionId,c.id,c.skill_label AS skillLabel,c.raw_roll AS rawRoll,
      c.effective_skill_value AS effectiveSkillValue,c.passed,c.extreme_result AS extremeResult,c.created_at AS createdAt,g.growth_status AS growthStatus,
      CASE WHEN os.id IS NOT NULL THEN 'SOURCE' WHEN ors.id IS NOT NULL THEN 'RESISTANCE' END AS opposedSide,
      COALESCE(os.source_strictly_breaks_resistance,ors.source_strictly_breaks_resistance) AS sourceBreaksResistance,
      COALESCE(os.resistance_priority_on_tie,ors.resistance_priority_on_tie) AS resistancePriorityOnTie
      FROM free_action_skill_checks l JOIN character_skill_check_log c ON c.id=l.check_id
      LEFT JOIN character_skill_growth_eligibility_log g ON g.skill_check_id=c.id
      LEFT JOIN basic_skill_opposed_check_log os ON os.source_check_id=c.id
      LEFT JOIN basic_skill_opposed_check_log ors ON ors.resistance_check_id=c.id
      WHERE l.action_id IN (${ids.map(()=>'?').join(',')}) ORDER BY l.linked_at,c.id`).bind(...ids).all();
    if(gm){
      const {results:links}=await env.DB.prepare(`SELECT action_id AS actionId,execution_id AS executionId,event_name_snapshot AS eventName,
        execution_created_at AS executionCreatedAt,linked_at AS linkedAt FROM free_action_story_links
        WHERE action_id IN (${ids.map(()=>'?').join(',')}) ORDER BY linked_at,execution_id`).bind(...ids).all();
      for(const {actionId,...link} of links){
        if(!storyGrouped.has(actionId))storyGrouped.set(actionId,[]);
        storyGrouped.get(actionId).push(link);
      }
    }
    for(const {actionId,...check} of checks){
      if(!grouped.has(actionId))grouped.set(actionId,[]);
      const {opposedSide,sourceBreaksResistance,resistancePriorityOnTie,...safeCheck}=check;
      grouped.get(actionId).push({...safeCheck,passed:Boolean(check.passed),...(opposedSide?{opposed:{
        side:opposedSide,sourceStrictlyBreaksResistance:Boolean(sourceBreaksResistance),
        resistancePriorityOnTie:Boolean(resistancePriorityOnTie)
      }}:{})});
    }
  }
  return rows.map(row=>({id:row.id,characterId:row.character_id,characterName:row.character_name,
    declaration:row.declaration,status:row.status,narrative:row.narrative,
    createdAt:row.created_at,decidedAt:row.decided_at,checks:grouped.get(row.id)||[],
    ...(gm?{context:JSON.parse(row.context_json),storyLinks:storyGrouped.get(row.id)||[]}:{})}));
}
async function view(env,row,gm){return (await views(env,[row],gm))[0];}
async function mapContext(env, id) {
  const exists = await env.DB.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('runtime_entity_positions','runtime_map_instances','scene_runs')").first();
  if (exists.n !== 3) return null;
  const { results } = await env.DB.prepare(`SELECT m.id AS mapInstanceId,m.scene_run_id AS sceneRunId,m.scene_id AS sceneId,
    m.map_name_snapshot AS mapName,m.location_name_snapshot AS locationName,p.x,p.y
    FROM runtime_entity_positions p JOIN runtime_map_instances m ON m.id=p.map_instance_id
    JOIN scene_runs s ON s.id=m.scene_run_id
    WHERE p.entity_type='character' AND p.entity_id=? AND m.status='active' AND s.status='active' LIMIT 2`).bind(id).all();
  return results.length === 1 ? results[0] : null;
}
export async function handleFreeAction(request, env, helpers) {
  const path = new URL(request.url).pathname;
  const player = path.match(/^\/api\/player\/characters\/([^/]+)\/free-actions(?:\/([^/]+))?$/);
  const gm = path.match(/^\/api\/gm\/free-actions(?:\/([^/]+)(?:\/(?:skill-checks|story-executions|guidance|roll-skill-check|roll-opposed-check))?)?$/);
  if (!player && !gm) return null;
  const { requireUser, requireGM, requireCharacter, assertCharacterUnlocked, readBody, validOrigin, json } = helpers;
  const user = gm ? await requireGM(request, env) : await requireUser(request, env);
  const characterId = player ? decodeURIComponent(player[1]) : null;
  const id = player?.[2] || gm?.[1];
  const character = player ? await requireCharacter(env, characterId, user) : null;
  if (request.method !== 'GET' && !validOrigin(request)) fail('來源驗證失敗。', 403);
  await ensure(env);
  await ensureOpposedD100Authority(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS free_action_skill_checks (
    action_id TEXT NOT NULL REFERENCES free_action_requests(id),
    check_id TEXT NOT NULL UNIQUE REFERENCES character_skill_check_log(id),
    linked_by_user_id TEXT NOT NULL REFERENCES users(id),
    linked_at INTEGER NOT NULL,
    PRIMARY KEY(action_id,check_id)
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS free_action_story_links (
    action_id TEXT NOT NULL REFERENCES free_action_requests(id),execution_id TEXT NOT NULL,event_name_snapshot TEXT NOT NULL,
    execution_created_at INTEGER NOT NULL,linked_by_user_id TEXT NOT NULL REFERENCES users(id),linked_at INTEGER NOT NULL,
    PRIMARY KEY(action_id,execution_id)
  )`).run();
  await env.DB.prepare(`CREATE TRIGGER IF NOT EXISTS trg_free_action_check_pending
    BEFORE INSERT ON free_action_skill_checks WHEN NOT EXISTS(
      SELECT 1 FROM free_action_requests a JOIN character_skill_check_log c ON c.character_id=a.character_id
      WHERE a.id=NEW.action_id AND c.id=NEW.check_id AND a.status='PENDING' AND c.created_at>=a.created_at)
    BEGIN SELECT RAISE(ABORT,'FREE_ACTION_CHECK_NOT_PENDING'); END`).run();
  const base = 'SELECT a.*,c.name AS character_name FROM free_action_requests a JOIN characters c ON c.id=a.character_id';
  if (request.method === 'GET' && !id) {
    const history=gm && new URL(request.url).searchParams.get('history')==='1';
    const {results} = gm
      ? await env.DB.prepare(base+(history?" WHERE a.status<>'PENDING' ORDER BY a.decided_at DESC LIMIT 200":" WHERE a.status='PENDING' ORDER BY a.created_at ASC LIMIT 200")).all()
      : await env.DB.prepare(base+' WHERE a.character_id=? AND a.owner_user_id=? ORDER BY a.created_at DESC LIMIT 100').bind(characterId,user.id).all();
    return json({ok:true, actions:await views(env,results,!!gm)});
  }
  if (player && request.method === 'POST' && !id) {
    const body = await readBody(request);
    const declaration = typeof body?.declaration === 'string' ? body.declaration.trim() : '';
    const key = typeof body?.clientRequestId === 'string' ? body.clientRequestId : '';
    if (!declaration || declaration.length > 2000 || !/^[a-zA-Z0-9_-]{8,100}$/.test(key)) fail('請提供有效行動及 Request ID。');
    const lookup = () => env.DB.prepare(base+' WHERE a.character_id=? AND a.client_request_id=? AND a.owner_user_id=?').bind(characterId,key,user.id).first();
    let row = await lookup();
    if (!row) {
      if (character.status !== 'active') fail('只可使用 Active Character。',409);
      await assertCharacterUnlocked(env,characterId);
      const context = await mapContext(env,characterId);
      await env.DB.prepare(`INSERT INTO free_action_requests(id,character_id,owner_user_id,client_request_id,declaration,context_json,created_at)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(character_id,client_request_id) DO NOTHING`).bind(crypto.randomUUID(),characterId,user.id,key,declaration,JSON.stringify(context),Date.now()).run();
      row = await lookup();
    }
    if (!row || row.declaration !== declaration) fail('Request ID 已用於另一個行動。',409);
    return json({ok:true,action:await view(env,row,false)},201);
  }
  if(gm && id && path.endsWith('/guidance')){
    const row=await env.DB.prepare(base+' WHERE a.id=?').bind(id).first();
    if(!row)fail('找不到行動。',404);
    if(row.status!=='PENDING')fail('只可輔助待處理行動。',409);
    if(request.method==='GET')return json({ok:true,...await getActionGuidance(env,row.declaration)});
    if(request.method!=='POST')fail('不支援此方法。',405);
    const body=await readBody(request);
    if(body?.useAI!==true)fail('AI 解讀需要 GM 明確選擇。');
    return json({ok:true,...await getActionGuidance(env,row.declaration,{useAI:true})});
  }
  if(gm && id && path.endsWith('/story-executions')){
    const row=await env.DB.prepare(base+' WHERE a.id=?').bind(id).first();
    if(!row)fail('找不到行動。',404);
    const tables=await env.DB.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ('runtime_story_event_executions','story_events')").first();
    const context=JSON.parse(row.context_json);
    if(request.method==='GET'){
      if(tables.n!==2||!context||row.status!=='PENDING')return json({ok:true,executions:[]});
      const {results}=await env.DB.prepare(`SELECT e.id,e.created_at AS createdAt,s.name AS eventName
        FROM runtime_story_event_executions e JOIN story_events s ON s.id=e.story_event_id
        WHERE e.scene_run_id=? AND e.map_instance_id=? AND e.status='applied' AND e.created_at>=?
        AND NOT EXISTS(SELECT 1 FROM free_action_story_links l WHERE l.action_id=? AND l.execution_id=e.id)
        ORDER BY e.created_at DESC,e.id DESC LIMIT 100`).bind(context.sceneRunId,context.mapInstanceId,row.created_at,id).all();
      return json({ok:true,executions:results});
    }
    if(request.method!=='POST')fail('不支援此方法。',405);
    const body=await readBody(request);
    const executionId=typeof body?.executionId==='string'?body.executionId:'';
    if(!executionId||executionId.length>120)fail('請選擇已完成的劇情事件。');
    const lookup=()=>env.DB.prepare('SELECT execution_id FROM free_action_story_links WHERE action_id=? AND execution_id=?').bind(id,executionId).first();
    let linked=await lookup();
    if(!linked&&tables.n===2&&context){
      await env.DB.prepare(`INSERT INTO free_action_story_links(action_id,execution_id,event_name_snapshot,execution_created_at,linked_by_user_id,linked_at)
        SELECT a.id,e.id,s.name,e.created_at,?,? FROM free_action_requests a
        JOIN runtime_story_event_executions e ON e.scene_run_id=json_extract(a.context_json,'$.sceneRunId')
          AND e.map_instance_id=json_extract(a.context_json,'$.mapInstanceId')
        JOIN story_events s ON s.id=e.story_event_id
        WHERE a.id=? AND e.id=? AND a.status='PENDING' AND e.status='applied' AND e.created_at>=a.created_at
        ON CONFLICT(action_id,execution_id) DO NOTHING`).bind(user.id,Date.now(),id,executionId).run();
      linked=await lookup();
    }
    if(!linked)fail('只可連結宣告後、同一場景及地圖已完成的劇情事件。',409);
    const latest=await env.DB.prepare(base+' WHERE a.id=?').bind(id).first();
    return json({ok:true,action:await view(env,latest,true)});
  }
  if(gm && id && path.endsWith('/roll-opposed-check')){
    const lookup=()=>env.DB.prepare(base+' WHERE a.id=?').bind(id).first();
    const row=await lookup();
    if(!row)fail('找不到行動。',404);
    if(request.method==='GET'){
      if(row.status!=='PENDING')fail('只可處理待裁決行動。',409);
      const {results:characters}=await env.DB.prepare("SELECT id,name FROM characters WHERE status='active' AND id<>? ORDER BY name,id LIMIT 200").bind(row.character_id).all();
      return json({ok:true,skills:await listCanonicalBasicSkills(env,row.character_id),characters});
    }
    if(request.method!=='POST')fail('不支援此方法。',405);
    const body=await readBody(request),other=body?.otherCharacterId,ownSide=body?.ownSide;
    if(typeof other!=='string'||!other||other===row.character_id||!['SOURCE','RESISTANCE'].includes(ownSide))fail('請選擇另一角色及發動／抵抗方。');
    const reason=typeof body?.meaningfulReason==='string'?body.meaningfulReason.trim().normalize('NFKC'):'';
    const own={characterId:row.character_id,skillKey:body?.ownSkillKey,totalModifier:Number(body?.ownModifier??0)};
    const opponent={characterId:other,skillKey:body?.otherSkillKey,totalModifier:Number(body?.otherModifier??0)};
    if(!reason||reason.length>1000||[own,opponent].some(x=>typeof x.skillKey!=='string'||!x.skillKey||!Number.isSafeInteger(x.totalModifier)||Math.abs(x.totalModifier)>10000))fail('請確認雙方技能、理由與整數修正。');
    const source=ownSide==='SOURCE'?own:opponent,resistance=ownSide==='SOURCE'?opponent:own;
    const opposedId='opposed_d100_free_'+id;
    const prior=()=>env.DB.prepare(`SELECT o.meaningful_reason,o.source_character_id,o.resistance_character_id,
      s.skill_key as source_skill,s.total_modifier as source_mod,r.skill_key as resistance_skill,r.total_modifier as resistance_mod
      FROM basic_skill_opposed_check_log o JOIN character_skill_check_log s ON s.id=o.source_check_id
      JOIN character_skill_check_log r ON r.id=o.resistance_check_id
      JOIN free_action_skill_checks l ON l.action_id=? AND (l.check_id=o.source_check_id OR l.check_id=o.resistance_check_id)
      WHERE o.id=?`).bind(id,opposedId).first();
    let existing=await prior();
    if(!existing){
      if(row.status!=='PENDING')fail('行動已處理。',409);
      for(const who of [own,opponent]){
        const character=await requireCharacter(env,who.characterId,user,true);
        if(character.status!=='active')fail('只可使用 Active Character。',409);
        await assertCharacterUnlocked(env,who.characterId);
      }
      try{
        await resolveAndRecordOpposedD100(env,{source,resistance,meaningfulReason:reason,context:{freeActionId:id}},user.id,{
          opposedId,linkStatement:(sid,rid,now)=>env.DB.prepare('INSERT INTO free_action_skill_checks(action_id,check_id,linked_by_user_id,linked_at) VALUES(?,?,?,?)').bind(id,ownSide==='SOURCE'?sid:rid,user.id,now)
        });
      }catch(error){
        if(!await prior()){
          if(String(error?.message).includes('FREE_ACTION_CHECK_NOT_PENDING'))fail('行動已處理。',409);
          throw error;
        }
      }
      existing=await prior();
    }
    if(!existing||existing.meaningful_reason!==reason||existing.source_character_id!==source.characterId||existing.resistance_character_id!==resistance.characterId||existing.source_skill!==source.skillKey||existing.resistance_skill!==resistance.skillKey||Number(existing.source_mod)!==source.totalModifier||Number(existing.resistance_mod)!==resistance.totalModifier)fail('此宣告已有不同的直接對抗檢定。',409);
    return json({ok:true,action:await view(env,await lookup(),true)});
  }
  if(gm && id && path.endsWith('/roll-skill-check')){
    const lookup=()=>env.DB.prepare(base+' WHERE a.id=?').bind(id).first();
    const row=await lookup();
    if(!row)fail('找不到行動。',404);
    if(request.method==='GET'){
      if(row.status!=='PENDING')fail('只可處理待裁決行動。',409);
      return json({ok:true,skills:await listCanonicalBasicSkills(env,row.character_id)});
    }
    if(request.method!=='POST')fail('不支援此方法。',405);
    const body=await readBody(request),skillKey=body?.skillKey,reason=typeof body?.meaningfulReason==='string'?body.meaningfulReason.trim().normalize('NFKC'):'',modifier=Number(body?.totalModifier??0);
    if(typeof skillKey!=='string'||!reason||reason.length>1000||!Number.isSafeInteger(modifier)||modifier < -10000||modifier > 10000)fail('請確認技能、理由與整數修正值。');
    const checkId='skill_check_free_'+id;
    const prior=()=>env.DB.prepare(`SELECT c.skill_key,c.meaningful_reason,c.total_modifier FROM character_skill_check_log c
      JOIN free_action_skill_checks l ON l.check_id=c.id WHERE c.id=? AND l.action_id=?`).bind(checkId,id).first();
    let existing=await prior();
    if(!existing){
      if(row.status!=='PENDING')fail('行動已處理。',409);
      const character=await requireCharacter(env,row.character_id,user,true);
      if(character.status!=='active')fail('只可使用 Active Character。',409);
      await assertCharacterUnlocked(env,row.character_id);
      try{
        await resolveAndRecordBasicSkillCheck(env,row.character_id,{skillKey,meaningfulReason:reason,totalModifier:modifier,context:{freeActionId:id}},user.id,{
          checkId,linkStatement:(cid,now)=>env.DB.prepare('INSERT INTO free_action_skill_checks(action_id,check_id,linked_by_user_id,linked_at) VALUES(?,?,?,?)').bind(id,cid,user.id,now)
        });
      }catch(error){
        if(!await prior()){
          if(String(error?.message).includes('FREE_ACTION_CHECK_NOT_PENDING'))fail('行動已處理。',409);
          throw error;
        }
      }
      existing=await prior();
    }
    if(!existing||existing.skill_key!==skillKey||existing.meaningful_reason!==reason||Number(existing.total_modifier)!==modifier)fail('此宣告已有不同的直接檢定；請使用正式檢定工具另作檢定。',409);
    return json({ok:true,action:await view(env,await lookup(),true)});
  }
  if (gm && id && path.endsWith('/skill-checks')) {
    if (request.method !== 'POST') fail('不支援此方法。',405);
    const body = await readBody(request);
    const checkId = typeof body?.checkId === 'string' ? body.checkId : '';
    if (!checkId || checkId.length>120) fail('請選擇正式技能檢定。');
    const lookup = () => env.DB.prepare('SELECT action_id FROM free_action_skill_checks WHERE check_id=?').bind(checkId).first();
    let prior = await lookup();
    if (!prior) {
      await env.DB.prepare(`INSERT INTO free_action_skill_checks(action_id,check_id,linked_by_user_id,linked_at)
        SELECT a.id,c.id,?,? FROM free_action_requests a JOIN character_skill_check_log c ON c.character_id=a.character_id
        WHERE a.id=? AND c.id=? AND c.created_at>=a.created_at AND a.status='PENDING'
        ON CONFLICT(check_id) DO NOTHING`).bind(user.id,Date.now(),id,checkId).run();
      prior = await lookup();
    }
    if (prior?.action_id!==id) fail('只可連結同一角色、宣告後已記錄且未被其他行動使用的正式檢定。',409);
    const row=await env.DB.prepare(base+' WHERE a.id=?').bind(id).first();
    return json({ok:true,action:await view(env,row,true)});
  }
  if (id && request.method === 'PATCH') {
    const body = await readBody(request);
    const status = body?.status;
    const narrative = gm && typeof body?.narrative === 'string' ? body.narrative.trim() : '';
    if (gm ? !['RESOLVED','REJECTED'].includes(status) || !narrative || narrative.length > 2000 : status !== 'CANCELLED') fail('無效的決定。');
    const scope = gm ? [] : [characterId,user.id];
    const where = 'a.id=?'+(gm?'':' AND a.character_id=? AND a.owner_user_id=?');
    const lookup = () => env.DB.prepare(base+' WHERE '+where).bind(id,...scope).first();
    let row = await lookup();
    if (!row) fail('找不到行動。',404);
    await env.DB.prepare("UPDATE free_action_requests AS a SET status=?,narrative=?,decided_at=?,decided_by_user_id=? WHERE "+where+" AND status='PENDING'").bind(status,narrative,Date.now(),user.id,id,...scope).run();
    row = await lookup();
    if(row.status!==status || row.narrative!==narrative || row.decided_by_user_id!==user.id) fail('行動已由另一方處理。',409);
    return json({ok:true,action:await view(env,row,!!gm)});
  }
  fail('不支援此方法。',405);
}
