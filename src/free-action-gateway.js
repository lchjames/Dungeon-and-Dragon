import { ensureOpposedD100Authority } from './opposed-d100-authority.js';
const schema = "CREATE TABLE IF NOT EXISTS free_action_requests (\n  id TEXT PRIMARY KEY,\n  character_id TEXT NOT NULL REFERENCES characters(id),\n  owner_user_id TEXT NOT NULL REFERENCES users(id),\n  client_request_id TEXT NOT NULL,\n  declaration TEXT NOT NULL,\n  context_json TEXT NOT NULL DEFAULT 'null',\n  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','RESOLVED','REJECTED','CANCELLED')),\n  narrative TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL,\n  decided_at INTEGER,\n  decided_by_user_id TEXT REFERENCES users(id),\n  UNIQUE(character_id,client_request_id)\n);\nCREATE INDEX IF NOT EXISTS idx_free_action_queue ON free_action_requests(status,created_at);".split(";").map(s => s.trim()).filter(Boolean);
async function ensure(env) {
  for (const sql of schema) await env.DB.prepare(sql).run();
}
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status, code: 'FREE_ACTION_ERROR' });
}
async function views(env,rows,gm) {
  const grouped=new Map();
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
    ...(gm?{context:JSON.parse(row.context_json)}:{})}));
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
  const gm = path.match(/^\/api\/gm\/free-actions(?:\/([^/]+)(?:\/skill-checks)?)?$/);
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
  const base = 'SELECT a.*,c.name AS character_name FROM free_action_requests a JOIN characters c ON c.id=a.character_id';
  if (request.method === 'GET' && !id) {
    const {results} = gm
      ? await env.DB.prepare(base+" WHERE a.status='PENDING' ORDER BY a.created_at ASC LIMIT 200").all()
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
