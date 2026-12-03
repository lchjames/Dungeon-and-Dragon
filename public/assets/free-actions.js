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
const status = root.querySelector('[data-action-status]');
const list = root.querySelector('[data-action-list]');
async function refresh() {
  const id=selected(), ticket=++epoch;
  if(player && !id){root.hidden=true;current='';retry=null;return;}
  root.hidden=false;
  if(player && current!==id){current=id;root.querySelector('textarea').value='';retry=null;list.replaceChildren();}
  try{
    const data=await api(endpoint(id));
    if(ticket!==epoch || (player && selected()!==id))return;
    list.replaceChildren();
    status.textContent='';
    for(const action of data.actions){
      const item=el('article');item.className='panel';
      item.append(el('strong',action.characterName+' · '+action.status),el('p',action.declaration));
      if(action.context)item.append(el('p',action.context.mapName+' ('+action.context.x+', '+action.context.y+')'));
      if(action.narrative)item.append(el('p',action.narrative));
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
  new MutationObserver(()=>{if(!document.querySelector('#gm-content').classList.contains('hidden'))refresh();}).observe(document.querySelector('#gm-content'),{attributes:true,attributeFilter:['class']});
}
if(player||!document.querySelector('#gm-content').classList.contains('hidden'))refresh();
