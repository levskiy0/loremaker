// Desktop IPC and authenticated loopback preview share the same renderer.
// Translate known v1 diagnostics at display time. Keep host responses and authored names intact.
function projectError(error){
  const message=error.message.replace(/^Error invoking remote method 'project:[^']+': Error: /,'');
  return message
    .replace(/^Проект слишком большой\.$/,'The selected project is too large to import.')
    .replace(/^Повтор пути (.+)$/,'Duplicate project file path “$1”.')
    .replace(/^Цикл или неизвестная категория «(.+)»\.$/,'Category cycle at “$1”.')
    .replace(/^Цикл зависимостей у «(.+)»\.$/,'Dependency cycle at “$1”.')
    .replace(/^Проект изменён на диске\. Сохрани локальную копию или перечитай проект\.$/,
      'The project changed on disk. Save a copy or reload the folder.')
    .replace(/^(.+) уже изменён на диске\. Сохрани копию и открой папку заново\.$/,
      '$1 changed on disk. Save a copy and reopen the folder.')
    .replace(/^В папке изменён (.+)\. Сохрани копию или перечитай проект\.$/,
      '$1 changed on disk. Save a copy or reload the folder.')
    .replace(/^На диске исчез (.+)\. Сохрани проект в новую папку\.$/,
      '$1 was removed from disk. Save the project to a new folder.');
}
function connectPreview(){
  if(location.protocol!=='http:'||location.hostname!=='127.0.0.1'||!['/studio/','/studio/index.html'].includes(location.pathname))return null;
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
    if(!response.ok)throw Error(data.error||'Project server unavailable.');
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
let activeProject=null, refreshing=false, lastWarning='', columnInput=0;
function pendingFiles(){
  return activeProject?ProjectFS.plan(activeProject.base,Lore.pack(world)):null;
}
function isDirty(){
  if(!world)return false;
  if(pendingColumn()||pendingArticle())return true;
  const diff=pendingFiles();
  return !diff||!!(diff.write.length+diff.remove.length);
}
function applySnapshot(data,preserve=false){
  if(desktop&&data.version===2){desktop.render();return;}
  const next=Lore.unpack(new Map(data.files));
  const state=preserve&&world?sessionView(next):{};
  activeProject={name:data.name,revision:data.revision,base:Lore.pack(next)};
  lastWarning='';
  boot(next,state);
}
function showDesktopHome(){
  LoreHome.desktop($('home'),desktop,Starters.list,data=>{
    applySnapshot(data);graph.focus();
  },projectError);
}
async function leaveProject(){
  if(writing||!activeProject||!flushColumns())return;
  const main=document.querySelector('main');
  writing=main.inert=true;
  try{
    if(!await desktop.home())return;
    disposeProject();
    showDesktopHome();
  }catch(error){fail(error)}
  finally{main.inert=writing=false}
}
// Host status already computes the model diff on commit. A cell going dirty
// or clean only needs to update the close guard, without repacking Markdown.
let modelDirty=false;
function updateDirty(){
  if(!world)return;
  const dirty=modelDirty||!!pendingColumn()||!!pendingArticle();
  $('projectButton').classList.toggle('hasChanges',dirty);
  desktop?.dirty(dirty);
}
function hostStatus(){
  if(!host)return;
  const diff=pendingFiles();
  const count=diff?diff.write.length+diff.remove.length:0;
  $('folderStatus').textContent=activeProject?
    activeProject.name+' · '+(count?'files changed — '+count:'saved'):'New project · draft';
  modelDirty=!diff||count>0;
  updateDirty();
  $('reloadProject').hidden=!activeProject;
  $('reloadProject').onclick=async()=>{
    if(writing||!activeProject)return;
    if(isDirty()&&!confirm('Reload the folder and discard local edits?'))return;
    // Opening or saving replaces activeProject. Each applied edit replaces world.
    // A new in-cell draft does not replace world until it commits.
    const project=activeProject,draft=world,input=columnInput;
    const current=()=>project===activeProject&&draft===world&&input===columnInput&&!writing&&!dialog.open&&!$('wikiEditor');
    try{
      const data=await host.load();
      if(current())applySnapshot(data,true);
    }catch(err){if(current())fail(err)}
  };
  for(const id of ['openFile','newProject','goHome','saveAs'])$(id).hidden=!desktop;
  $('importCopy').hidden=$('restoreDemo').hidden=true;
  if(desktop)$('goHome').onclick=$('newProject').onclick=leaveProject;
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
      modal('Connect MCP','<p>The local stdio server reads saved files in this folder. You can close LORE after connecting.</p>'+
        '<textarea readonly rows="10" aria-label="Configuration MCP" id="mcpText"></textarea>'+
        '<button type="button" class="btn primary" id="copyConfig">Copy JSON</button>');
      $('mcpText').value=JSON.stringify(config,null,2);
      $('copyConfig').onclick=async()=>{
        $('mcpText').select();
        try{await navigator.clipboard.writeText($('mcpText').value);$('copyConfig').textContent='Copied'}
        catch{$('copyConfig').textContent=document.execCommand('copy')?'Copied':'Press ⌘ C or Ctrl C'}
      };
    }catch(err){fail(err)}
  };
}
async function saveHosted(as){
  const cell=document.activeElement.closest('.li-columns input');
  if(writing||!flushColumns())return false;
  const removed=as?[]:pendingFiles()?.remove||[];
  const moves=[],columnDeletes=[];
  if(removed.length){
    const previous=Lore.unpack(activeProject.base);
    const live=new Set(world.objects.map(o=>o.id));
    const byPath=new Map(previous.objects.map(o=>[Lore.objectPath(previous,o),o]));
    for(const key of removed){
      const old=byPath.get(key);
      (old?.group==='columns'&&!live.has(old.id)?columnDeletes:moves).push(key);
    }
    if(!confirm('Save changes and remove these files from the folder?\n'+removed.join('\n')))return false;
  }
  const main=document.querySelector('main');
  writing=main.inert=true;
  try{
    const payload={files:[...Lore.pack(world)],revision:activeProject?.revision,moves,columnDeletes};
    const data=await (as||!activeProject?desktop.saveAs(payload):host.save(payload));
    if(!data)return false;
    activeProject={name:data.name,revision:data.revision,base:Lore.pack(Lore.unpack(new Map(data.files)))};
    collectionUndo=null;
    $('undoCollection').hidden=true;
    lastWarning='';hostStatus();notice('Project saved · '+data.name);return true;
  }catch(err){fail(err);return false}
  finally{
    writing=main.inert=false;
    if(!dialog.open)cell?.focus({preventScroll:true});
  }
}
// Load the local bundle only in Electron. Direct files and scoped previews need no build.
async function loadDesktopHome(){
  const css=document.createElement('link'),script=document.createElement('script');
  css.rel='stylesheet';css.href='build/home.css';
  script.src='build/home.js';
  await Promise.all([css,script].map(asset=>new Promise((resolve,reject)=>{
    asset.onload=resolve;asset.onerror=reject;
    document.head.append(asset);
  })));
}
async function startHosted(){
  function warn(msg){
    if(lastWarning!==msg){lastWarning=msg;notice(msg)}
  }
  async function refresh(){
    if(!activeProject||refreshing||writing||dialog.open||$('wikiEditor')||document.hidden)return;
    refreshing=true;
    const original=activeProject;
    try{
      const data=await host.load();
      if(original!==activeProject||data.revision===original.revision||writing||dialog.open||$('wikiEditor'))return;
      if(isDirty()){warn('External changes detected. Save a copy or reload the folder.');return}
      applySnapshot(data,true);notice('Reloaded changes from disk');
    }catch(err){warn(projectError(err))}
    finally{refreshing=false}
  }
  const main=document.querySelector('main');
  if(desktop){
    main.hidden=true;
    try{await loadDesktopHome()}
    catch{
      main.textContent='LORE Home could not load. Run npm run home:build and restart.';
      main.hidden=false;return;
    }
  }
  try{
    const data=await host.load();
    if(desktop&&!data)showDesktopHome();
    else applySnapshot(data);
  }
  catch(err){
    if(desktop){showDesktopHome();notice(projectError(err))}
    else{
      document.querySelector('main').textContent='LORE · '+projectError(err)+' Open the original link from your terminal.';
      return;
    }
  }
  document.addEventListener('input',e=>{if(e.target.closest('.li-columns'))columnInput++});
  new MutationObserver(updateDirty).observe(document,{subtree:true,attributes:true,attributeFilter:['data-draft']});
  host.onChange(refresh);
  document.addEventListener('visibilitychange',refresh);
  function editorClosed(){updateDirty();refresh()}
  dialog.addEventListener('close',editorClosed);
  document.addEventListener('article-closed',editorClosed);
  if(desktop)desktop.onCommand(id=>{
    if(writing)return;
    if($('wikiEditor')){
      if(id==='saveFile')saveArticleShortcut();
      else notice('Save or cancel your article before leaving Wiki.');
      return;
    }
    if(document.querySelector('dialog[open]'))return;
    if(world){if(!$(id)?.hidden)$(id)?.click()}
    else if(id==='openFile')$('home').querySelector('.lh-head .lh-action')?.click();
  });
  else window.addEventListener('beforeunload',e=>{if(isDirty()){e.preventDefault();e.returnValue=true}});
}
