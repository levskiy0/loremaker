// Desktop IPC and authenticated loopback preview share the same renderer.
function connectPreview(){
  if(location.protocol!=='http:'||location.hostname!=='127.0.0.1'||location.pathname!=='/studio/')return null;
  const key='lore-preview';
  if(location.hash){
    sessionStorage.setItem(key,location.hash.slice(1));
    history.replaceState(null,'',location.pathname);
  }
  const token=sessionStorage.getItem(key);
  const headers={Authorization:'Bearer '+token};
  async function request(payload){
    const init=payload?{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(payload)}:{headers};
    const response=await fetch('/api/project',init);
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Сервер проекта недоступен.');
    return data;
  }
  return {
    load:()=>request(),save:request,
    async onChange(refresh){
      while(true){
        try{
          const response=await fetch('/api/events',{headers});
          if(!response.ok||!response.body)return;
          const reader=response.body.getReader();
          while(!(await reader.read()).done)refresh();
        }catch{}
        await new Promise(resolve=>setTimeout(resolve,2500));
      }
    }
  };
}

const desktop=window.loreDesktop;
const host=desktop||connectPreview();
let activeProject=null, refreshing=false, lastWarning='';
function pendingFiles(){
  return activeProject?ProjectFS.plan(activeProject.base,Lore.pack(world)):null;
}
function isDirty(){
  if(!world)return false;
  const diff=pendingFiles();
  return !diff||!!(diff.write.length+diff.remove.length);
}
function applySnapshot(data,preserve=false){
  const next=Lore.unpack(new Map(data.files));
  let state={};
  if(preserve&&world){
    const old=graph.current();
    const target=world.objects[old.index].id;
    state={...old,index:Math.max(0,next.objects.findIndex(o=>o.id===target))};
    const tab=game.state();
    if(tab&&next.games.length){
      state=tab.quest&&!Lore.byId(next.quests,tab.quest)?{view:'quests'}:tab;
    }
  }
  activeProject={name:data.name,revision:data.revision,base:Lore.pack(next)};
  lastWarning='';
  boot(next,state);
}
function hostStatus(){
  if(!host)return;
  const diff=pendingFiles();
  const count=diff?diff.write.length+diff.remove.length:0;
  $('folderStatus').textContent=activeProject?
    activeProject.name+' · '+(count?'изменено файлов — '+count:'сохранено'):'Новый проект · черновик';
  $('projectButton').classList.toggle('hasChanges',isDirty());
  desktop?.dirty(isDirty());
  $('reloadProject').hidden=!activeProject;
  $('reloadProject').onclick=async()=>{
    if(isDirty()&&!confirm('Перечитать папку и отказаться от локальных правок?'))return;
    try{applySnapshot(await host.load(),true)}catch(err){fail(err)}
  };
  for(const id of ['openFile','newProject','restoreDemo','saveAs'])$(id).hidden=!desktop;
  $('importCopy').hidden=true;
  $('openBrowser').hidden=$('mcpConfig').hidden=!desktop||!activeProject;
  $('openBrowser').onclick=async()=>{
    try{
      if(isDirty()&&!await saveHosted(false))return;
      await desktop.browser();
    }catch(err){fail(err)}
  };
  $('mcpConfig').onclick=async()=>{
    try{
      const config=await desktop.mcp();
      modal('Подключить MCP','<p>Локальный сервер stdio читает сохранённые файлы этой папки. Закрывать LORE после подключения можно.</p>'+
        '<textarea readonly rows="10" aria-label="Конфигурация MCP" id="mcpText"></textarea>'+
        '<button type="button" class="btn primary" id="copyConfig">Скопировать JSON</button>');
      $('mcpText').value=JSON.stringify(config,null,2);
      $('copyConfig').onclick=async()=>{
        $('mcpText').select();
        try{await navigator.clipboard.writeText($('mcpText').value);$('copyConfig').textContent='Скопировано'}
        catch{$('copyConfig').textContent=document.execCommand('copy')?'Скопировано':'Нажми ⌘ C или Ctrl C'}
      };
    }catch(err){fail(err)}
  };
}
async function saveHosted(as){
  if(writing)return false;
  const moves=as?[]:pendingFiles()?.remove||[];
  if(moves.length&&!confirm('Переместить объекты? Старые версии этих файлов будут удалены после записи.\n'+moves.join('\n')))return false;
  const main=document.querySelector('main');
  writing=main.inert=true;
  try{
    const payload={files:[...Lore.pack(world)],revision:activeProject?.revision,moves};
    const data=await (as||!activeProject?desktop.saveAs(payload):host.save(payload));
    if(!data)return false;
    activeProject={name:data.name,revision:data.revision,base:Lore.pack(Lore.unpack(new Map(data.files)))};
    lastWarning='';hostStatus();notice('Проект сохранён · '+data.name);return true;
  }catch(err){fail(err);return false}
  finally{writing=main.inert=false}
}
async function startHosted(){
  function warn(msg){
    if(lastWarning!==msg){lastWarning=msg;notice(msg)}
  }
  async function refresh(){
    if(!activeProject||refreshing||writing||dialog.open||document.hidden)return;
    refreshing=true;
    const original=activeProject;
    try{
      const data=await host.load();
      if(original!==activeProject||data.revision===original.revision||writing||dialog.open)return;
      if(isDirty()){warn('Есть внешние правки. Сохрани копию или перечитай папку.');return}
      applySnapshot(data,true);notice('Прочитаны изменения с диска');
    }catch(err){warn(err.message)}
    finally{refreshing=false}
  }
  try{applySnapshot(await host.load())}
  catch(err){
    if(desktop){boot(exampleWorld());fail(err)}
    else{
      document.querySelector('main').textContent='LORE · '+err.message+' Открой исходную ссылку из терминала.';
      return;
    }
  }
  host.onChange(refresh);
  document.addEventListener('visibilitychange',refresh);
  dialog.addEventListener('close',refresh);
  if(desktop)desktop.onCommand(id=>{if(!dialog.open&&!writing&&!$(id)?.hidden)$(id)?.click()});
  else window.addEventListener('beforeunload',e=>{if(isDirty()){e.preventDefault();e.returnValue=true}});
}
