const player=document.querySelector('#player-ability-concepts');
const gm=document.querySelector('#gm-ability-concepts');
const root=player||gm;
const endpoint=gm?'/api/gm/ability-concepts':'/api/player/ability-concepts';
const el=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node;};
const status=root.querySelector('[data-concept-status]'),list=root.querySelector('[data-concept-list]');
async function api(path,method='GET',body){
  const res=await fetch(path,{method,headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
  const data=await res.json();if(!res.ok)throw new Error(data.error?.message||'概念處理失敗');return data;
}
const labels={SELF:'自身',SINGLE:'單體',MULTI_TARGET:'多目標',AREA:'範圍',LINE:'直線',CONE:'錐形'};
let epoch=0;
async function refresh(){
  const ticket=++epoch;
  try{
    const {concepts}=await api(endpoint);
    if(ticket!==epoch)return;
    list.replaceChildren();
    for(const c of concepts){
      const item=el('article');item.className='stack-item';
      const content=el('div');
      content.append(el('strong',c.name+' · '+labels[c.targetPattern]+' · '+c.status),el('p',c.directionTitle+'：'+c.directionDescription));
      if(gm)content.append(el('p','玩家：'+c.playerName));
      if(c.reviewNote)content.append(el('p',c.reviewNote));
      if(c.formalDefinitionLinked)content.append(el('p',c.formalDefinition?'已連結正式能力：'+c.formalDefinition.name+' · Rank '+c.formalDefinition.rankCode+'（不代表角色已學習）':'已連結正式定義，目前未公開。'));
      if(gm&&c.status==='REVIEWED'&&!c.formalDefinitionLinked){
        const button=el('button','選擇已建立的正式能力定義');button.type='button';button.className='button button-small';
        button.onclick=async()=>{button.disabled=true;try{
          const {abilities}=await api('/api/gm/abilities?includeInactive=0');
          const eligible=abilities.filter(a=>a.status==='active'&&a.libraryVisibility==='CAMPAIGN'&&a.classificationStatus==='CLASSIFIED'&&a.targetPattern===c.targetPattern&&a.resourceProfileStatus==='APPROVED');
          if(!eligible.length){status.textContent='先在 GM 能力管理建立相同目標模式的公開正式能力。';button.disabled=false;return;}
          const select=el('select');select.className='input';
          for(const a of eligible){const option=el('option',a.name+' · Rank '+a.rankCode);option.value=a.id;select.append(option);}
          const confirm=el('button','確認連結（不授予角色）');confirm.type='button';confirm.className='button button-small';
          confirm.onclick=async()=>{confirm.disabled=true;try{await api(endpoint+'/'+encodeURIComponent(c.id),'POST',{definitionId:select.value});await refresh();}catch(e){status.textContent=e.message;confirm.disabled=false;}};
          content.append(select,confirm);
        }catch(e){status.textContent=e.message;button.disabled=false;}};
        content.append(button);
      }
      if(c.status==='PENDING'){
        const note=gm?el('textarea'):null;
        if(note){note.className='textarea';note.maxLength=1000;note.placeholder='概念審閱意見（不是正式能力批准）';content.append(note);}
        for(const s of gm?['REVIEWED','REJECTED']:['CANCELLED']){
          const button=el('button',({REVIEWED:'完成概念審閱',REJECTED:'拒絕概念',CANCELLED:'撤回'})[s]);button.type='button';button.className='button button-small';
          button.onclick=async()=>{button.disabled=true;try{await api(endpoint+'/'+encodeURIComponent(c.id),'PATCH',{status:s,...(note?{reviewNote:note.value}:{})});await refresh();}catch(e){status.textContent=e.message;button.disabled=false;}};
          content.append(button);
        }
      }
      item.append(content);list.append(item);
    }
    if(!concepts.length)list.append(el('p','暫時沒有概念。'));
  }catch(e){if(ticket===epoch)status.textContent=e.message;}
}
root.querySelector('[data-concept-refresh]').onclick=refresh;
if(player){
  const form=root.querySelector('form'),panel=root.querySelector('[data-concept-choices]');
  let revision=0;
  const input=()=>({name:form.elements.name.value.trim(),targetPattern:form.elements.targetPattern.value});
  const invalidate=()=>{revision++;panel.replaceChildren();};
  form.addEventListener('input',invalidate);
  async function preview(useAI=false){
    const body=input(),ticket=++revision;
    panel.replaceChildren(el('p','載入方向…'));
    try{
      const {concept}=await api(endpoint+'/preview','POST',{...body,useAI});
      if(ticket!==revision)return;
      panel.replaceChildren(el('p',concept.source==='AI_ADVISORY'?'AI 概念方向（非正式數值）':concept.source==='LOCAL_EXAMPLE'?'本地規則範例（非 AI）':'手動概念（非 AI）'));
      if(concept.mode==='CLARIFY')panel.append(el('p','選擇最接近你原意的方向。'));
      if(concept.fallbackReason)panel.append(el('p','AI 無法使用，已保留手動概念。'));
      if(concept.aiAvailable&&concept.source!=='AI_ADVISORY'){
        const ai=el('button','用 AI 解讀名稱');ai.type='button';ai.className='button button-small';ai.onclick=()=>preview(true);panel.append(ai);
      }
      for(const d of concept.directions){
        const card=el('div');card.className='panel';
        card.append(el('strong',d.title),el('p',d.description));
        const submit=el('button','確認方向並提交 GM 概念審閱');submit.type='button';submit.className='button button-small';
        const key=crypto.randomUUID();
        submit.onclick=async()=>{
          if(ticket!==revision)return;
          panel.querySelectorAll('button').forEach(b=>b.disabled=true);
          try{await api(endpoint,'POST',{...body,clientRequestId:key,directionTitle:d.title,directionDescription:d.description});
            if(ticket===revision){form.reset();invalidate();status.textContent='概念已提交；尚未成為正式能力。';}
            await refresh();
          }catch(e){status.textContent=e.message;if(ticket===revision)panel.querySelectorAll('button').forEach(b=>b.disabled=false);}
        };
        card.append(submit);panel.append(card);
      }
    }catch(e){if(ticket===revision)panel.replaceChildren(el('p',e.message));}
  }
  form.onsubmit=e=>{e.preventDefault();preview();};
  const tab=document.querySelector('[data-tab="abilities"]');tab?.addEventListener('click',refresh);
}else{
  new MutationObserver(()=>{if(!document.querySelector('#gm-content').classList.contains('hidden'))refresh();}).observe(document.querySelector('#gm-content'),{attributes:true,attributeFilter:['class']});
  if(!document.querySelector('#gm-content').classList.contains('hidden'))refresh();
}
