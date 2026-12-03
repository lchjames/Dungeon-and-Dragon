async function hasTables(env,names){
  const row=await env.DB.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ("+names.map(()=>'?').join(',')+")").bind(...names).first();
  return Number(row?.n)===names.length;
}
export async function handlePlayerJournal(request,env,h){
  const match=new URL(request.url).pathname.match(/^\/api\/player\/characters\/([^/]+)\/journal$/);
  if(!match)return null;
  const user=await h.requireUser(request,env);
  const id=decodeURIComponent(match[1]);
  await h.requireCharacter(env,id,user,false);
  if(request.method!=='GET')return h.json({ok:false,error:{code:'METHOD_NOT_ALLOWED',message:'Journal is read-only.'}},405);
  if(!await hasTables(env,['runtime_entity_positions','runtime_map_instances','scene_runs','scenario_runs','scenes','scenarios']))return h.json({ok:true,scenes:[]});
  // Only actual retained character placements qualify. Scenario membership
  // alone does not reveal other scenes, future plot, or hidden encounters.
  const {results:rows}=await env.DB.prepare(`SELECT m.scene_run_id AS sceneRunId,s.name AS sceneName,sc.name AS scenarioName,
    sr.status AS sceneStatus,run.status AS scenarioStatus,m.map_name_snapshot AS mapName,
    p.created_at AS joinedAt,sr.completed_at AS completedAt,m.status AS mapStatus
    FROM runtime_entity_positions p JOIN runtime_map_instances m ON m.id=p.map_instance_id
    JOIN scene_runs sr ON sr.id=m.scene_run_id JOIN scenario_runs run ON run.id=sr.scenario_run_id
    JOIN scenes s ON s.id=sr.scene_id JOIN scenarios sc ON sc.id=run.scenario_id
    WHERE p.entity_type='character' AND p.entity_id=?
    ORDER BY p.created_at DESC,m.id DESC LIMIT 50`).bind(id).all();
  const story=await hasTables(env,['runtime_story_narratives']);
  const encounter=await hasTables(env,['runtime_encounter_states','runtime_encounter_participants']);
  const scenes=[];
  // Bound per-scene read work to avoid D1 subrequest limits on large histories.
  for(let offset=0;offset<rows.length;offset+=20){
    const chunk=rows.slice(offset,offset+20), ids=chunk.map(r=>r.sceneRunId), placeholders=ids.map(()=>'?').join(',');
    const narratives=story?(await env.DB.prepare(`SELECT n.id,n.scene_run_id AS sceneRunId,n.narrative_text AS text,n.created_at AS createdAt
      FROM runtime_story_narratives n JOIN (
        SELECT p.map_instance_id,p.created_at FROM runtime_entity_positions p WHERE p.entity_type='character' AND p.entity_id=?
      ) p JOIN runtime_map_instances m ON m.id=p.map_instance_id AND m.scene_run_id=n.scene_run_id
      WHERE n.scene_run_id IN (${placeholders}) AND n.created_at>=p.created_at
      ORDER BY n.created_at DESC,n.id DESC LIMIT 300`).bind(id,...ids).all()).results:[];
    const encounters=encounter?(await env.DB.prepare(`SELECT e.scene_run_id AS sceneRunId,e.status,count(*) AS count
      FROM runtime_encounter_states e JOIN runtime_encounter_participants p ON p.scene_run_id=e.scene_run_id AND p.encounter_id=e.encounter_id
      WHERE p.entity_type='character' AND p.entity_id=? AND e.status IN ('active','resolved')
      AND e.scene_run_id IN (${placeholders}) GROUP BY e.scene_run_id,e.status`).bind(id,...ids).all()).results:[];
    for(const row of chunk)scenes.push({...row,narratives:narratives.filter(x=>x.sceneRunId===row.sceneRunId).slice(0,30).map(({id,text,createdAt})=>({id,text,createdAt})),
      encounters:encounters.filter(x=>x.sceneRunId===row.sceneRunId).map(({status,count})=>({status,count:Number(count)}))});
  }
  return h.json({ok:true,scenes});
}
