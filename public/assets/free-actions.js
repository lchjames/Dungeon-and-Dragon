const player = document.querySelector('#player-free-actions');
const gm = document.querySelector('#gm-free-actions');
const root = player || gm;
const selected = () => document.querySelector('.character-card.selected')?.dataset.characterId || '';
const endpoint = id => gm ? '/api/gm/free-actions' : '/api/player/characters/'+encodeURIComponent(id)+'/free-actions';
const el = (tag, text = '') => { const node=document.createElement(tag); node.textContent=text; return node; };
let epoch=0, current='', submitting=false, retry=null;
async function api(url, method='GET', body) {
  const res=await fetch(url,{method,headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
  const data=await res.json();
  if(!res.ok) throw new Error(data.error?.message || '行動請求失敗');
  return data;
}
function checkText(c){return c.skillLabel+' · D100 '+c.rawRoll+' / '+c.effectiveSkillValue+' · '+(c.passed?'成功':'失敗')+(c.opposed?' · 對抗檢定 '+(c.opposed.side==='SOURCE'?'發動方':'抵抗方')+' · '+(c.opposed.sourceStrictlyBreaksResistance?'突破抵抗':c.opposed.resistancePriorityOnTie?'平手，抵抗方優先':'未突破抵抗'):'')+(c.extremeResult!=='NONE'?' · '+c.extremeResult:'')+((c.growthStatus||c.growthEligibility?.status)==='PENDING_BALANCE'?' · 成長資格待規則確認':'');}
const status = root.querySelector('[data-action-status]');
const list = root.querySelector('[data-action-list]');
async function refresh() {
  const id=selected(), ticket=++epoch;
  if(player && !id){root.hidden=true;current='';retry=null;return;}
  root.hidden=false;
  if(player && current!==id){current=id;root.querySelector('textarea').value='';retry=null;list.replaceChildren();root.querySelector('[data-check-history]').replaceChildren();}
  try{
    const data=await api(endpoint(id)+(gm&&root.querySelector('[data-action-history]').checked?'?history=1':''));
    if(ticket!==epoch || (player && selected()!==id))return;
    list.replaceChildren();
    status.textContent='';
    for(const action of data.actions){
      const item=el('article');item.className='panel';
      item.append(el('strong',action.characterName+' · '+action.status),el('p',action.declaration));
      if(action.context)item.append(el('p',action.context.mapName+' ('+action.context.x+', '+action.context.y+')'));
      if(action.narrative)item.append(el('p',action.narrative));
      for(const link of action.storyLinks||[])item.append(el('p','GM 劇情記錄：'+link.eventName+' · '+new Date(link.executionCreatedAt).toLocaleString()));
      if(gm && action.status==='PENDING' && action.context){
        const loadStory=el('button','連結已完成劇情');loadStory.type='button';loadStory.className='button button-small';
        loadStory.onclick=async()=>{
          loadStory.disabled=true;
          try{
            const url='/api/gm/free-actions/'+encodeURIComponent(action.id)+'/story-executions';
            const {executions}=await api(url);
            if(!executions.length){status.textContent='這個場景暫時沒有宣告後已完成的劇情記錄。';loadStory.disabled=false;return;}
            const select=el('select');select.className='input';
            for(const exec of executions){const opt=el('option',exec.eventName+' · '+new Date(exec.createdAt).toLocaleString());opt.value=exec.id;select.append(opt);}
            const attach=el('button','確認連結（GM 私有）');attach.type='button';attach.className='button button-small';
            attach.onclick=async()=>{attach.disabled=true;try{await api(url,'POST',{executionId:select.value});await refresh();}catch(e){status.textContent=e.message;attach.disabled=false;}};
            loadStory.after(select,attach);
          }catch(e){status.textContent=e.message;loadStory.disabled=false;}
        };
        item.append(loadStory);
      }
      for(const check of action.checks||[])item.append(el('p',checkText(check)));
      if(gm && action.status==='PENDING'){
        const guide=el('button','GM 裁決輔助');guide.type='button';guide.className='button button-small';
        const guidanceBox=el('div');guidanceBox.setAttribute('aria-live','polite');
        const routeLabels={BASIC_SKILL:'基本技能檢定',OPPOSED_D100:'對抗 D100',STORY:'劇情／物件',EXISTING_COMBAT_OR_ABILITY:'現有戰鬥／能力工具',NARRATIVE_ONLY:'純敘事',CLARIFY:'先澄清'};
        function renderGuidance(data){
          const g=data.guidance;
          guidanceBox.replaceChildren(el('strong',(g.source==='AI_ADVISORY'?'AI 候選建議':'本地規則提示（非 AI）')+' · '+routeLabels[g.route]),el('p',g.interpretation),
            el('p','候選技能：'+(g.skills.map(x=>x.label).join('、')||'由 GM 決定')), ...g.questions.map(q=>el('p','• '+q)),el('p',g.review));
          if(data.fallbackReason)guidanceBox.append(el('p','AI 未能提供有效建議，已保留本地提示。'));
          if(data.aiAvailable&&g.source!=='AI_ADVISORY'){
            const ai=el('button','使用已啟用 AI 解讀');ai.type='button';ai.className='button button-small';
            ai.onclick=async()=>{ai.disabled=true;try{renderGuidance(await api('/api/gm/free-actions/'+encodeURIComponent(action.id)+'/guidance','POST',{useAI:true}));}catch(e){status.textContent=e.message;ai.disabled=false;}};
            guidanceBox.append(el('p','按此只會傳送玩家的行動描述予已設定的模型，不會執行裁決。'),ai);
          }else if(!data.aiAvailable)guidanceBox.append(el('p','AI 未啟用，真人 GM 可繼續使用本地提示。'));
        }
        guide.onclick=async()=>{guide.disabled=true;try{renderGuidance(await api('/api/gm/free-actions/'+encodeURIComponent(action.id)+'/guidance'));}catch(e){status.textContent=e.message;}finally{guide.disabled=false;}};
        item.append(guide,guidanceBox);
        const roll=el('button','直接進行正式 D100 檢定');roll.type='button';roll.className='button button-small';
        roll.onclick=async()=>{
          roll.disabled=true;
          try{
            const url='/api/gm/free-actions/'+encodeURIComponent(action.id)+'/roll-skill-check';
            const {skills}=await api(url);
            if(!skills.length){status.textContent='角色未有可用的基本技能。';roll.disabled=false;return;}
            const select=el('select');select.className='input';select.setAttribute('aria-label','檢定技能');
            for(const skill of skills){const option=el('option',skill.label+' · '+skill.naturalValue);option.value=skill.key;select.append(option);}
            const reason=el('textarea');reason.className='textarea';reason.maxLength=1000;reason.placeholder='GM 確認檢定理由';
            const modifier=el('input');modifier.type='number';modifier.value='0';modifier.step='1';modifier.setAttribute('aria-label','總修正值');
            const confirm=el('button','確認技能並擲 D100');confirm.type='button';confirm.className='button button-small';
            confirm.onclick=async()=>{confirm.disabled=true;try{await api(url,'POST',{skillKey:select.value,meaningfulReason:reason.value,totalModifier:Number(modifier.value)});await refresh();}catch(e){status.textContent=e.message;confirm.disabled=false;}};
            roll.after(select,reason,modifier,confirm);
          }catch(e){status.textContent=e.message;roll.disabled=false;}
        };
        item.append(roll);
        const opposedRoll=el('button','直接進行對抗 D100');opposedRoll.type='button';opposedRoll.className='button button-small';
        opposedRoll.onclick=async()=>{
          opposedRoll.disabled=true;
          try{
            const url='/api/gm/free-actions/'+encodeURIComponent(action.id)+'/roll-opposed-check';
            const {skills,characters}=await api(url);
            if(!skills.length||!characters.length){status.textContent='沒有可配對的角色或技能。';opposedRoll.disabled=false;return;}
            const selectFor=(choices,label)=>{const select=el('select');select.className='input';select.setAttribute('aria-label',label);for(const [value,text] of choices){const option=el('option',text);option.value=value;select.append(option);}return select;};
            const ownSide=selectFor([['SOURCE','本角色為發動方'],['RESISTANCE','本角色為抵抗方']],'本角色一方');
            const ownSkill=selectFor(skills.map(x=>[x.key,x.label+' · '+x.naturalValue]),'本角色技能');
            const other=selectFor(characters.map(x=>[x.id,x.name]),'對手角色');
            const otherSkill=selectFor([],'對手技能');
            const modifier=label=>{const i=el('input');i.type='number';i.value='0';i.step='1';i.setAttribute('aria-label',label);return i;};
            const ownMod=modifier('本角色修正'),otherMod=modifier('對手修正');
            const reason=el('textarea');reason.maxLength=1000;reason.placeholder='GM 確認對抗理由';
            const confirm=el('button','確認雙方並擲 D100');confirm.type='button';confirm.className='button button-small';
            let version=0;
            const load=async()=>{const v=++version;confirm.disabled=true;otherSkill.replaceChildren();try{const data=await api('/api/gm/characters/'+encodeURIComponent(other.value)+'/basic-skill-checks?limit=1');if(v!==version)return;for(const s of data.skills){const o=el('option',s.label+' · '+s.naturalValue);o.value=s.key;otherSkill.append(o);}confirm.disabled=!data.skills.length;}catch(e){if(v===version)status.textContent=e.message;}};
            other.onchange=load;
            confirm.onclick=async()=>{confirm.disabled=true;try{await api(url,'POST',{ownSide:ownSide.value,ownSkillKey:ownSkill.value,ownModifier:Number(ownMod.value),otherCharacterId:other.value,otherSkillKey:otherSkill.value,otherModifier:Number(otherMod.value),meaningfulReason:reason.value});await refresh();}catch(e){status.textContent=e.message;confirm.disabled=false;}};
            opposedRoll.after(ownSide,ownSkill,ownMod,other,otherSkill,otherMod,reason,confirm);await load();
          }catch(e){status.textContent=e.message;opposedRoll.disabled=false;}
        };
        item.append(opposedRoll);


        const load=el('button','連結正式技能檢定');load.type='button';load.className='button button-small';
        load.onclick=async()=>{
          load.disabled=true;
          try{
            const [{checks},{checks:opposedChecks}]=await Promise.all([
              api('/api/gm/characters/'+encodeURIComponent(action.characterId)+'/basic-skill-checks?limit=100'),
              api('/api/gm/basic-skill-opposed-checks?characterId='+encodeURIComponent(action.characterId)+'&limit=100')
            ]);
            const opposedBySide=new Map();
            for(const o of opposedChecks){
              for(const [side,c] of [['SOURCE',o.source],['RESISTANCE',o.resistance]]){
                opposedBySide.set(c.id,{side,sourceStrictlyBreaksResistance:o.sourceStrictlyBreaksResistance,resistancePriorityOnTie:o.resistancePriorityOnTie});
              }
            }
            for(const c of checks)if(opposedBySide.has(c.id))c.opposed=opposedBySide.get(c.id);
            const options=checks.filter(c=>c.createdAt>=action.createdAt && !action.checks.some(x=>x.id===c.id));
            const select=el('select');select.className='input';
            for(const c of options){const option=el('option',checkText(c)+' · '+c.meaningfulReason);option.value=c.id;select.append(option);}
            if(!options.length){status.textContent='請先使用 GM Character 的 Basic Skill D100 工具記錄正式檢定。';load.disabled=false;return;}
            const attach=el('button','確認連結');attach.type='button';attach.className='button button-small';
            attach.onclick=async()=>{attach.disabled=true;try{
              await api('/api/gm/free-actions/'+encodeURIComponent(action.id)+'/skill-checks','POST',{checkId:select.value});await refresh();
            }catch(e){status.textContent=e.message;attach.disabled=false;}};
            load.after(select,attach);
          }catch(e){status.textContent=e.message;load.disabled=false;}
        };
        item.append(load);
      }
      if(action.status==='PENDING'){
        const note=gm?el('textarea'):null;
        if(note){note.className='textarea';note.maxLength=2000;note.placeholder='玩家可見的裁決';item.append(note);}
        for(const decision of gm?['RESOLVED','REJECTED']:['CANCELLED']){
          const button=el('button',({RESOLVED:'完成裁決',REJECTED:'拒絕',CANCELLED:'撤回'})[decision]);
          button.type='button';button.className='button button-small';
          button.onclick=async()=>{
            if(player && selected()!==id)return;
            button.disabled=true;
            try{await api(endpoint(id)+'/'+encodeURIComponent(action.id),'PATCH',{status:decision,...(note?{narrative:note.value}:{})});await refresh();}
            catch(e){status.textContent=e.message;button.disabled=false;}
          };
          item.append(button);
        }
      }
      list.append(item);
    }
    if(!data.actions.length)list.append(el('p','暫時沒有行動。'));
    if(player){
      const history=root.querySelector('[data-check-history]');
      history.replaceChildren(el('p','載入中…'));
      try{
        const {checks}=await api('/api/player/characters/'+encodeURIComponent(id)+'/basic-skill-checks?limit=30');
        if(ticket!==epoch||selected()!==id)return;
        history.replaceChildren(...(checks.length?checks.map(c=>el('p',new Date(c.createdAt).toLocaleString()+' · '+checkText(c))):[el('p','暫時沒有正式技能檢定。')]));
      }catch(e){if(ticket===epoch)history.replaceChildren(el('p',e.message));}
    }
  }catch(e){if(ticket===epoch)status.textContent=e.message;}
}
root.querySelector('[data-action-refresh]').onclick=refresh;
if(player){
  const form=root.querySelector('form'), input=form.querySelector('textarea'), button=form.querySelector('button');
  form.onsubmit=async e=>{
    e.preventDefault();
    const id=selected(), declaration=input.value.trim();
    if(!id||!declaration||submitting)return;
    if(!retry||retry.id!==id||retry.declaration!==declaration)retry={id,declaration,key:crypto.randomUUID()};
    submitting=true;button.disabled=true;
    try{await api(endpoint(id),'POST',{declaration,clientRequestId:retry.key});if(selected()===id){input.value='';retry=null;}await refresh();}
    catch(e){status.textContent=e.message;}
    finally{submitting=false;button.disabled=false;}
  };
  new MutationObserver(()=>{if(selected()!==current)refresh();}).observe(document.querySelector('#character-list'),{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
}else{
  root.querySelector('[data-action-history]').onchange=refresh;
  new MutationObserver(()=>{if(!document.querySelector('#gm-content').classList.contains('hidden'))refresh();}).observe(document.querySelector('#gm-content'),{attributes:true,attributeFilter:['class']});
}
if(player||!document.querySelector('#gm-content').classList.contains('hidden'))refresh();
