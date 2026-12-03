const panel=document.querySelector('#player-journal');
const list=panel.querySelector('[data-journal-list]');
const status=panel.querySelector('[data-journal-status]');
const selected=()=>document.querySelector('.character-card.selected')?.dataset.characterId||'';
const el=(tag,text='')=>{const node=document.createElement(tag);node.textContent=text;return node;};
const labels={active:'進行中',completed:'已完成',aborted:'已中止',resolved:'已解決'};
let seq=0,current='';
async function refresh(){
  const id=selected(),ticket=++seq;
  if(id!==current){current=id;list.replaceChildren();}
  if(!id)return;
  status.textContent='載入冒險記錄…';
  try{
    const res=await fetch('/api/player/characters/'+encodeURIComponent(id)+'/journal');
    const data=await res.json();if(!res.ok)throw new Error(data.error?.message||'讀取失敗');
    if(ticket!==seq||selected()!==id)return;
    list.replaceChildren();
    for(const s of data.scenes){
      const item=el('article');item.className='panel';
      item.append(el('h4',s.scenarioName+' / '+s.sceneName),el('p',s.mapName+' · '+labels[s.sceneStatus]+' · 冒險：'+labels[s.scenarioStatus]),
        el('p','加入：'+new Date(s.joinedAt).toLocaleString()));
      for(const encounter of s.encounters)item.append(el('p','本人參與的遭遇：'+labels[encounter.status]+' '+encounter.count+' 場'));
      for(const n of [...s.narratives].reverse())item.append(el('p',new Date(n.createdAt).toLocaleString()+' · '+n.text));
      if(!s.narratives.length)item.append(el('p','暫時沒有公開劇情記錄。'));
      list.append(item);
    }
    if(!data.scenes.length)list.append(el('p','尚未進入任何冒險場景。'));
    status.textContent='';
  }catch(e){if(ticket===seq){list.replaceChildren();status.textContent=e.message;}}
}
panel.querySelector('[data-journal-refresh]').onclick=refresh;
document.querySelector('[data-tab="journal"]').addEventListener('click',refresh);
new MutationObserver(()=>{if(selected()!==current){seq++;list.replaceChildren();status.textContent='';if(!panel.closest('.tab-panel').classList.contains('hidden'))refresh();else current=selected();}}).observe(document.querySelector('#character-list'),{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
