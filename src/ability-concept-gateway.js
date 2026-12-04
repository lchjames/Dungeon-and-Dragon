import { ensureAbilityAuthority } from './ability-authority.js';
import { normalizeConcept,proposeConcept,playerAiAvailable } from './ability-concept.js';
const schema="CREATE TABLE IF NOT EXISTS ability_concept_requests (\n  id TEXT PRIMARY KEY,\n  owner_user_id TEXT NOT NULL REFERENCES users(id),\n  client_request_id TEXT NOT NULL,\n  name TEXT NOT NULL,\n  target_pattern TEXT NOT NULL,\n  direction_title TEXT NOT NULL,\n  direction_description TEXT NOT NULL,\n  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','REVIEWED','REJECTED','CANCELLED')),\n  review_note TEXT NOT NULL DEFAULT '',\n  created_at INTEGER NOT NULL,\n  reviewed_at INTEGER,\n  reviewed_by_user_id TEXT REFERENCES users(id),\n  UNIQUE(owner_user_id,client_request_id)\n);\nCREATE INDEX IF NOT EXISTS idx_ability_concept_queue ON ability_concept_requests(status,created_at);\nCREATE TABLE IF NOT EXISTS ability_concept_ai_usage (\n  user_id TEXT NOT NULL REFERENCES users(id),\n  day_key TEXT NOT NULL,\n  requests INTEGER NOT NULL,\n  PRIMARY KEY(user_id,day_key)\n);\n".split(';').map(s=>s.trim()).filter(Boolean);
function fail(message,status=400){throw Object.assign(new Error(message),{status,code:'ABILITY_CONCEPT_ERROR'});}
function view(r,gm){return {formalDefinitionLinked:!!r.linked_id,formalDefinition:r.visible_definition_id?{id:r.visible_definition_id,name:r.definition_name,rankCode:r.definition_rank}:null,id:r.id,name:r.name,targetPattern:r.target_pattern,directionTitle:r.direction_title,directionDescription:r.direction_description,status:r.status,reviewNote:r.review_note,createdAt:r.created_at,reviewedAt:r.reviewed_at,...(gm?{playerName:r.player_name}:{})};}
export async function handleAbilityConcept(request,env,h){
  const path=new URL(request.url).pathname;
  const player=path.match(/^\/api\/player\/ability-concepts(?:\/([^/]+))?$/);
  const gm=path.match(/^\/api\/gm\/ability-concepts(?:\/([^/]+))?$/);
  if(!player&&!gm)return null;
  const user=gm?await h.requireGM(request,env):await h.requireUser(request,env);
  if(request.method!=='GET'&&!h.validOrigin(request))fail('來源驗證失敗。',403);
  for(const sql of schema)await env.DB.prepare(sql).run();
  await ensureAbilityAuthority(env);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS ability_concept_definition_links (
    concept_id TEXT PRIMARY KEY REFERENCES ability_concept_requests(id),
    definition_id TEXT NOT NULL REFERENCES ability_definitions(id),
    linked_by_user_id TEXT NOT NULL REFERENCES users(id),
    linked_at INTEGER NOT NULL
  )`).run();
  const id=player?.[1]||gm?.[1];
  const base=`SELECT r.*,u.display_name AS player_name,l.concept_id AS linked_id,
    d.id AS visible_definition_id,d.canonical_name_zh AS definition_name,d.rank_code AS definition_rank
    FROM ability_concept_requests r JOIN users u ON u.id=r.owner_user_id
    LEFT JOIN ability_concept_definition_links l ON l.concept_id=r.id
    LEFT JOIN ability_definitions d ON d.id=l.definition_id AND ( ${gm?"1=1":"d.status='active' AND d.library_visibility='CAMPAIGN'"} )`;
  if(player&&id==='preview'&&request.method==='POST'){
    const body=await h.readBody(request),input=normalizeConcept(body);
    if(body?.useAI===true&&playerAiAvailable(env)){
      // Cap provider invocations per account per UTC day; disabled by default.
      const day=new Date().toISOString().slice(0,10);
      const result=await env.DB.prepare(`INSERT INTO ability_concept_ai_usage(user_id,day_key,requests) VALUES(?,?,1)
        ON CONFLICT(user_id,day_key) DO UPDATE SET requests=requests+1 WHERE requests<5`).bind(user.id,day).run();
      if(!result.meta.changes)fail('今日 AI 概念預覽已達上限，仍可使用手動預覽。',429);
    }
    return h.json({ok:true,concept:await proposeConcept(env,input,body?.useAI===true)});
  }
  if(!id&&request.method==='GET'){
    const {results}=gm?await env.DB.prepare(base+" ORDER BY CASE WHEN r.status='PENDING' THEN 0 ELSE 1 END,r.created_at DESC LIMIT 200").all():
      await env.DB.prepare(base+' WHERE r.owner_user_id=? ORDER BY r.created_at DESC LIMIT 100').bind(user.id).all();
    return h.json({ok:true,concepts:results.map(r=>view(r,!!gm))});
  }
  if(player&&!id&&request.method==='POST'){
    const body=await h.readBody(request),input=normalizeConcept(body);
    const key=body?.clientRequestId,title=body?.directionTitle,description=body?.directionDescription;
    if(typeof key!=='string'||!/^[a-zA-Z0-9_-]{8,100}$/.test(key)||typeof title!=='string'||!title.trim()||title.length>100||typeof description!=='string'||!description.trim()||description.length>500)fail('請確認概念方向。');
    const lookup=()=>env.DB.prepare(base+' WHERE r.owner_user_id=? AND r.client_request_id=?').bind(user.id,key).first();
    await env.DB.prepare(`INSERT INTO ability_concept_requests(id,owner_user_id,client_request_id,name,target_pattern,direction_title,direction_description,created_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(owner_user_id,client_request_id) DO NOTHING`).bind(crypto.randomUUID(),user.id,key,input.name,input.targetPattern,title.trim(),description.trim(),Date.now()).run();
    const row=await lookup();
    if(row.name!==input.name||row.target_pattern!==input.targetPattern||row.direction_title!==title.trim()||row.direction_description!==description.trim())fail('Request ID 已用於另一個概念。',409);
    return h.json({ok:true,concept:view(row,false)},201);
  }
  if(gm&&id&&id!=='preview'&&request.method==='POST'){
    const body=await h.readBody(request),definitionId=body?.definitionId;
    if(typeof definitionId!=='string'||!definitionId||definitionId.length>200)fail('請選擇正式能力定義。');
    const lookup=()=>env.DB.prepare(base+' WHERE r.id=?').bind(id).first();
    const row=await lookup();
    if(!row)fail('找不到概念。',404);
    if(row.status!=='REVIEWED')fail('先完成概念審閱。',409);
    await env.DB.prepare(`INSERT INTO ability_concept_definition_links(concept_id,definition_id,linked_by_user_id,linked_at)
      SELECT r.id,d.id,?,? FROM ability_concept_requests r JOIN ability_definitions d
      ON d.id=? AND d.target_pattern=r.target_pattern
      JOIN ability_resource_profiles rp ON rp.ability_definition_id=d.id
      WHERE r.id=? AND r.status='REVIEWED' AND d.status='active' AND d.library_visibility='CAMPAIGN'
      AND d.classification_status='CLASSIFIED'
      ON CONFLICT(concept_id) DO NOTHING`).bind(user.id,Date.now(),definitionId,id).run();
    const linked=await lookup();
    if(linked.visible_definition_id!==definitionId)fail('定義不符合目標模式、未啟用／公開，或概念已連結其他定義。',409);
    return h.json({ok:true,concept:view(linked,true)});
  }
  if(id&&id!=='preview'&&request.method==='PATCH'){
    const body=await h.readBody(request),status=body?.status,note=gm&&typeof body?.reviewNote==='string'?body.reviewNote.trim():'';
    if(gm?(!['REVIEWED','REJECTED'].includes(status)||!note||note.length>1000):status!=='CANCELLED')fail('無效的概念審閱。');
    const scope=gm?[]:[user.id],where='r.id=?'+(gm?'':' AND r.owner_user_id=?');
    const lookup=()=>env.DB.prepare(base+' WHERE '+where).bind(id,...scope).first();
    if(!await lookup())fail('找不到概念。',404);
    await env.DB.prepare("UPDATE ability_concept_requests AS r SET status=?,review_note=?,reviewed_at=?,reviewed_by_user_id=? WHERE "+where+" AND status='PENDING'").bind(status,note,Date.now(),user.id,id,...scope).run();
    const row=await lookup();
    if(row.status!==status||row.review_note!==note||row.reviewed_by_user_id!==user.id)fail('概念已處理。',409);
    return h.json({ok:true,concept:view(row,!!gm)});
  }
  fail('不支援此方法。',405);
}
