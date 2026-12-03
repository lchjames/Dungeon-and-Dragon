async function tables(env,names){
  const row=await env.DB.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name IN ("+names.map(()=>'?').join(',')+")").bind(...names).first();
  return Number(row?.n)===names.length;
}
export async function handleScenarioReadiness(request,env,h){
  const match=new URL(request.url).pathname.match(/^\/api\/gm\/scenarios\/([^/]+)\/readiness$/);
  if(!match)return null;
  await h.requireGM(request,env);
  if(request.method!=='GET')return h.json({ok:false,error:{code:'METHOD_NOT_ALLOWED',message:'Readiness is read-only.'}},405);
  const id=decodeURIComponent(match[1]);
  const exists=await tables(env,['scenarios','scenes']);
  const scenario=exists?await env.DB.prepare('SELECT id,name,status FROM scenarios WHERE id=?').bind(id).first():null;
  if(!scenario)return h.json({ok:false,error:{code:'SCENARIO_NOT_FOUND',message:'找不到 Scenario。'}},404);
  const hasMaps=await tables(env,['scene_map_bindings','map_templates','world_locations','map_spawn_points']);
  const hasRuntime=await tables(env,['runtime_map_instances','scene_runs']);
  const hasEncounters=await tables(env,['encounters','encounter_participants']);
  const {results}=await env.DB.prepare(`SELECT s.id,s.name,s.status,
    ${hasMaps?`b.map_template_id AS mapId,m.name AS mapName,m.status AS mapStatus,l.status AS locationStatus,b.scene_config_json AS config,
    (SELECT count(*) FROM map_spawn_points p WHERE p.map_template_id=b.map_template_id AND p.spawn_type IN ('any','character')
      AND COALESCE(json_extract(b.scene_config_json,'$.spawnEnabled."'||p.id||'"'),1)<>0) AS characterSpawns`:'NULL AS mapId'}
    ,${hasRuntime?`(SELECT count(*) FROM runtime_map_instances r JOIN scene_runs sr ON sr.id=r.scene_run_id WHERE r.scene_id=s.id AND r.status='active' AND sr.status='active')`:'0'} AS activeRuns
    ,${hasEncounters?`(SELECT count(*) FROM encounters e WHERE e.scene_id=s.id AND e.status IN ('planned','active') AND NOT EXISTS
      (SELECT 1 FROM encounter_participants ep WHERE ep.encounter_id=e.id AND ep.entity_type='character'))`:'0'} AS encountersWithoutCharacters
    FROM scenes s ${hasMaps?'LEFT JOIN scene_map_bindings b ON b.scene_id=s.id LEFT JOIN map_templates m ON m.id=b.map_template_id LEFT JOIN world_locations l ON l.id=b.location_id':''}
    WHERE s.scenario_id=? ORDER BY s.sort_order,s.id`).bind(id).all();
  const scenes=results.map(s=>{
    const issues=[];
    const add=(severity,code,message,target)=>issues.push({severity,code,message,target});
    if(!s.mapId||!s.mapName)add('BLOCKER','MAP_REQUIRED','尚未綁定 Structured Map。','WORLD_MAP');
    else if(s.mapStatus!=='active'||s.locationStatus!=='active')add('BLOCKER','MAP_INACTIVE','Location 或 Map Template 已停用。','WORLD_MAP');
    else if(!Number(s.characterSpawns))add('WARNING','NO_CHARACTER_SPAWN','未有啟用的角色出生點；仍可由 GM 手動放置。','WORLD_MAP');
    if(s.status!=='active')add('WARNING','SCENE_NOT_ACTIVE','場景狀態不是 active；開場前確認是否為預定入口。','STORY');
    if(Number(s.activeRuns))add('WARNING','ACTIVE_RUNTIME','已有運行中的 Scene Runtime，避免重複開場。','WORLD_MAP');
    if(Number(s.encountersWithoutCharacters))add('WARNING','ENCOUNTER_PARTICIPANTS','有遭遇未預先配置角色；若由故事動態加入則可忽略。','STORY');
    return {id:s.id,name:s.name,status:s.status,mapName:s.mapName||null,activeRuns:Number(s.activeRuns),issues,ready:!issues.some(i=>i.severity==='BLOCKER')};
  });
  const issues=[];
  if(scenario.status!=='active')issues.push({severity:'WARNING',code:'SCENARIO_NOT_ACTIVE',message:'Scenario 不是 active；先確認是否應開始。',target:'STORY'});
  if(!scenes.length)issues.push({severity:'BLOCKER',code:'NO_SCENES',message:'請建立至少一個 Scene。',target:'STORY'});
  return h.json({ok:true,scenario,issues,scenes});
}
