// All edits are validated on a copy. Playtest state is separate.
const template=document.querySelector('main').cloneNode(true);
const dialog=$('dialog'),storageKey='lore.folders.v1';
let world,graph,game,feedbackTimer,columnUndo,collectionUndo;
const by=Lore.byId;
const option=(id,label,current)=>`<option value="${esc(id)}" ${current===id?'selected':''}>${esc(label)}</option>`;
const optionsFor=(rows,current,blank='')=>(blank?option('',blank,current):'')+rows.map(r=>option(r.id,r.name,current)).join('');
const categoryOptions=w=>w.groups.map(({id,color,parent,shape=''})=>({
  id,color,name:groupPath(w,id),ancestry:Lore.ancestry(w,id),shape,
  effective:Lore.nodeShape(w,id),inherited:parent?Lore.nodeShape(w,parent):undefined
}));
const groupPath=(w,id)=>Lore.ancestry(w,id).map(k=>by(w.groups,k).name).join(' › ');
const selectBox=(title,key,opts)=>`<label>${esc(title)}<select name="${key}">${opts}</select></label>`;
const input=(title,key,value='',attrs='')=>`<label>${esc(title)}<input name="${key}" value="${esc(value)}" ${attrs}></label>`;
const area=(title,key,value)=>`<label>${esc(title)}<textarea rows="3" name="${key}">${esc(value)}</textarea></label>`;
function uid(rows,prefix,property='id'){
  let i=1;while(rows.some(r=>r[property]===prefix+i))i++;return prefix+i;
}
function notice(message){
  clearTimeout(feedbackTimer);$('feedback').textContent=message;$('feedback').hidden=false;
  feedbackTimer=setTimeout(()=>$('feedback').hidden=true,4600);
}
function modal(title,html,action,submit,wide=false){
  dialog.className=wide?'wide':'';
  dialog.innerHTML=`<form><header><h2 id="dialogTitle">${esc(title)}</h2><button type="button" class="tool" id="dismiss" aria-label="Close">${icon('x')}</button></header>
    <section>${html}</section><p class="error" role="alert" hidden></p>
    ${action?`<footer><button type="button" class="btn" id="cancel">Cancel</button><button class="btn primary" type="submit">${esc(action)}</button></footer>`:''}</form>`;
  const form=dialog.querySelector('form');
  $('dismiss').onclick=()=>dialog.close();
  if($('cancel'))$('cancel').onclick=()=>dialog.close();
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const values=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
      const previous=graph;
      if(submit&&submit(values)!==false){
        dialog.close();
        if(graph!==previous)graph.focus();
      }
    }catch(err){
      const error=dialog.querySelector('.error');
      error.textContent=projectError(err);error.hidden=false;
    }
  };
  if(!dialog.open)dialog.showModal();
  dialog.querySelector('section').scrollTop=0;
  return form;
}
// In the standalone launcher each draft has its own identity and save queue.
// Keep a failed draft open so the user can retry or export the latest edits.
let librarySession=null;
function saveDraft(){
  const session=librarySession, snapshot=world;
  session.pending=true;
  session.queue=session.queue.then(async()=>{
    try{
      await session.save(snapshot);
      session.failed=false;
      $('draftError').hidden=true;
    }catch(error){
      session.failed=true;
      $('draftError').textContent='Could not save this draft. '+projectError(error)+' Retry Home or download ZIP from the project menu.';
      $('draftError').hidden=false;
    }
    if(snapshot===world)session.pending=false;
  });
  return session.queue;
}
function disposeProject(){
  graph.dispose();game.dispose();dialog.replaceChildren();
  world=graph=game=columnUndo=folder=resume=librarySession=activeProject=null;
  collectionUndo=null;
  clearTimeout(feedbackTimer);
  $('feedback').hidden=true;
  const empty=template.cloneNode(true);
  empty.hidden=true;document.querySelector('main').replaceWith(empty);
}
async function leaveDraft(){
  if(writing||!librarySession||!flushColumns())return;
  const session=librarySession, main=document.querySelector('main');
  writing=main.inert=true;
  try{
    if(session.failed&&!session.pending)saveDraft();
    await session.queue;
    if(session.failed)return;
    disposeProject();
    session.leave();
  }finally{main.inert=writing=false}
}
function cache(){
  if(librarySession?.temporary)return;
  if(librarySession){saveDraft();return}
  if(host){hostStatus();return}
  try{
    const link=folder?{name:folder.dir.name,raw:[...folder.raw]}:resume;
    localStorage.setItem(storageKey,JSON.stringify({files:[...Lore.pack(world)],link}));
  }
  catch{notice('The browser could not save a copy. Download ZIP from the project menu.')}
}
function boot(w,state={},trial){
  const panels=graph?.dispose(state.inline);
  game?.dispose();
  columnUndo=state.undo;
  collectionUndo=state.collectionUndo;
  if(panels){
    // Keep both React roots connected during a cell commit. In particular a
    // blur must not remove the next input, its pending click or its focus.
    document.querySelector('.stage').classList.remove('reading');
    for(const id of ['viewport','types','game'])$(id).replaceWith(template.querySelector('#'+id).cloneNode(true));
    $('tree').replaceChildren();
  }else document.querySelector('main').replaceWith(template.cloneNode(true));
  world=w;
  document.title=world.title+' · LORE';
  $('projectName').textContent=world.title;
  document.querySelector('.stage').setAttribute('aria-label',world.title);
  $('projectButton').querySelector('.portrait').hidden=!w.games.length;
  $('drawer').hidden=!state.drawer||!w.objects.length;
  graph=mountGraph(w,state.index??0,state.board,panels);
  game=createGame(w,trial);
  function exitGame(){
    game.hide();
    for(const id of ['questsMode','skillsMode'])$(id).setAttribute('aria-pressed',false);
  }
  for(const id of ['wikiMode','network']){
    const old=$(id).onclick;
    $(id).onclick=()=>{exitGame();old()};
  }
  for(const id of ['questsMode','skillsMode']){
    $(id).hidden=!w.games.length;
    $(id).onclick=()=>showGame(id==='questsMode'?'quests':'skills');
  }
  if(state.view)showGame(state.view,state.quest,state.selected);
  else if(state.wiki&&w.objects.length){
    exitGame();
    graph.reading(true,panels?.table??w.objects[state.index]?.id);
  }
  $('projectButton').onclick=()=>menu($('projectMenu').hidden);
  document.querySelector('.layout').onclick=()=>menu(false);
  $('projectMenu').onclick=()=>menu(false);
  $('newProject').onclick=newProject;
  $('restoreDemo').onclick=()=>replaceProject(exampleWorld());
  $('saveFile').onclick=()=>saveFolder();
  $('saveAs').onclick=()=>saveFolder(true);
  $('openFile').onclick=openFolder;
  $('exportZip').onclick=download;
  $('importCopy').onclick=()=>$('fileInput').click();
  $('saveAs').hidden=!window.showDirectoryPicker;
  $('importCopy').hidden=!window.showDirectoryPicker;
  if(librarySession){
    $('goHome').hidden=false;
    $('goHome').onclick=leaveDraft;
    if(librarySession.temporary){
      $('goHome').title='Back to UI kit';
      for(const id of ['saveFile','saveAs','exportZip'])$(id).hidden=true;
    }
    for(const id of ['newProject','openFile','restoreDemo','importCopy'])$(id).hidden=true;
  }
  fileStatus();
  $('source').onclick=source;
  $('gameSetup').hidden=!w.objects.length;
  $('gameSetup').textContent=w.games.length?'Test character':'Enable game tools';
  $('gameSetup').onclick=setupGame;
  $('schema').onclick=()=>{
    // Saving a definition rebuilds the board, including the button that opened the menu.
    dialog.addEventListener('close',()=>{if(!dialog.open)$('projectButton')?.focus()},{once:true});
    if(w.groups.length)schema(graph.category());else addGroup('');
  };
  $('newEntity').hidden=!w.groups.length;
  $('newEntity').onclick=()=>editObject(null,graph.category());
  $('tableViews').hidden=!(window.LoreHome||window.LoreEditor)?.showCollection;
  $('tableViews').onclick=()=>openCollection('');
  $('undoCollection').hidden=!collectionUndo;
  $('undoCollection').onclick=undoTableChanges;
}
function openCollection(owner){
  if(!flushColumns()||writing)return;
  const studio=window.LoreHome||window.LoreEditor;
  const before=world;
  const validate=next=>{
    if(before!==world||writing)throw Error('This project changed. Reopen the table.');
    try{Lore.unpack(Lore.pack(next))}catch(error){throw Error(projectError(error))}
  };
  studio.showCollection(dialog,{owner,project:before,validate,onSave(next,openId){
    validate(next);
    const previous=graph.current();
    const target=openId||owner||before.objects[previous.index]?.id;
    const index=Math.max(0,next.objects.findIndex(o=>o.id===target));
    const same=JSON.stringify(next)===JSON.stringify(before);
    const state={...previous,index,wiki:!!(openId||previous.wiki)&&!!next.objects.length,
      board:before.objects.length?graph.layout():undefined,
      collectionUndo:same?collectionUndo:{before,previous}};
    if(!same||openId)boot(Lore.unpack(Lore.pack(next)),state,game.trial);
    if(!same)cache();
    dialog.close();
    if(!same)notice('Table saved · Undo table changes in the project menu');
  }});
}
function undoTableChanges(){
  if(writing||!flushColumns()||!collectionUndo)return;
  const {before,previous}=collectionUndo;
  boot(before,previous,game.trial);cache();
  notice('Table changes undone');
}
function showGame(view,quest='',selected=''){
  graph.reading(false);graph.pause();
  for(const id of ['network','wikiMode','questsMode','skillsMode'])$(id).setAttribute('aria-pressed',id===view+'Mode');
  game.show(view,quest,selected);
}
function change(fn,state,reset=false){
  const next=structuredClone(world);
  if(fn(next)===false)return;
  const clean=Lore.unpack(Lore.pack(next));
  const trial=reset?null:game.trial;
  const view=state||game.state()||graph.current();
  boot(clean,{...view,board:view.board??graph.layout()},trial);cache();
}
function pendingColumn(){
  return document.querySelector(':is(#drawer,#wiki):not([hidden]) .li-columns input[data-draft]');
}
function pendingArticle(){
  return document.querySelector('#wikiEditor [data-draft],#dialog[open] [data-draft]');
}
function flushColumns(){
  const active=document.activeElement;
  if(active.matches('.li-columns input[data-draft]'))(window.LoreHome||window.LoreEditor).commitCell(active);
  const invalid=pendingColumn();
  invalid?.focus();
  return !invalid;
}
function bindColumns(studio,snapshot,table,onOpen){
  const data=studio?.columnData?.(snapshot,table);
  if(!data)return;
  function current(){
    if(snapshot!==world||writing)throw Error('The project changed. Reopen this table.');
  }
  function commit(operation){
    current();
    const state={...graph.current(),inline:true,undo:{table,before:snapshot}};
    change(next=>{
      const changed=studio.applyColumn(next,table,operation);
      state.index=next.objects.findIndex(o=>o.id===table);
      return changed;
    },state);
  }
  function deletion(id){
    current();
    if(snapshot.views?.some(v=>v.owner===id))throw Error('Remove the table views on this column first.');
    const mentioned=snapshot.objects.find(o=>o.id!==id&&[o.description,o.history].some(s=>s?.includes('[['+id+']]')));
    if(mentioned)throw Error('Remove the link in “'+mentioned.name+'” before deleting this column.');
    if(activeProject){
      const saved=Lore.unpack(activeProject.base);
      const original=by(saved.objects,id);
      if(original&&(original.group!=='columns'||by(saved.objects,original.parent)?.group!=='tables'))
        throw Error('Save the new column assignment before deleting this column.');
    }
    const next=structuredClone(snapshot);
    studio.applyColumn(next,table,{kind:'delete',id});
    try{Lore.validate(next)}
    catch{throw Error('This column is still in use. Update its attribute or scenario references first.')}
    const names=new Map(snapshot.objects.map(o=>[o.id,o.name]));
    return snapshot.links.filter(link=>link.from===id||link.to===id).map(link=>{
      return names.get(link.from)+' → '+(link.verb||'link')+' → '+names.get(link.to);
    });
  }
  return {...data,onOpen,canUndo:columnUndo?.table===table,
    deletion,onDelete:id=>commit({kind:'delete',id}),
    onEdit:(id,patch)=>commit({kind:'edit',id,patch}),
    onAdd(){
      const id='column-'+crypto.randomUUID();
      commit({kind:'add',id});
      return id;
    },
    onUndo(){
      current();
      if(columnUndo?.table!==table)throw Error('The table changed. Undo is unavailable.');
      const index=columnUndo.before.objects.findIndex(o=>o.id===table);
      change(next=>Object.assign(next,columnUndo.before),{...graph.current(),index,inline:true});
    }};
}
function menu(open){
  $('projectMenu').hidden=!open;
  $('projectButton').setAttribute('aria-expanded',open);
}
document.addEventListener('pointerdown',e=>{if(world&&!e.target.closest('.board'))menu(false)});
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-edit],[data-tag],[data-quest]');
  if(!target)return;
  const data=target.dataset;
  if(data.edit!==undefined)editObject(+data.edit);
  if(data.tag)graph.tag(data.tag);
  if(data.quest)showGame('quests',data.quest);
});
let folder=null,resume=null,writing=false;
function fileStatus(){
  if(host){hostStatus();return}
  let message=librarySession?.temporary?'Temporary example':'Browser draft';
  if(folder){
    const diff=ProjectFS.plan(folder.base,Lore.pack(world));
    const n=diff.write.length+diff.remove.length;
    message=folder.dir.name+' · '+(n?'files changed — '+n:'saved');
  }else if(resume)message=resume.name+' · folder disconnected';
  $('folderStatus').textContent=message;
  $('folderStatus').title=message;
  $('reloadProject').hidden=!folder||!!librarySession;
  $('reloadProject').onclick=async()=>{
    try{
      const dir=folder.dir,raw=await ProjectFS.read(dir),w=Lore.unpack(raw);
      replaceProject(w,{dir,raw,base:Lore.pack(w)});
    }catch(e){fail(e)}
  };
}
function download(){
  const url=URL.createObjectURL(ProjectFS.archive(Lore.pack(world))),a=document.createElement('a');
  a.href=url;a.download=world.title.replace(/[\\/:*?"<>|]/g,'-')+'.zip';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function sessionView(next){
  const old=graph.current(),target=world.objects[old.index]?.id;
  const index=Math.max(0,next.objects.findIndex(o=>o.id===target));
  const tab=game.state();
  let view=old;
  if(tab&&next.games.length)view=tab.quest&&!by(next.quests,tab.quest)?{view:'quests'}:tab;
  return {...view,index,board:graph.layout()};
}
function source(){
  if(!flushColumns())return;
  const files=Lore.pack(world),paths=[...files.keys()].sort();
  const current=world.objects[graph.current().index];
  let selected=current?Lore.objectPath(world,current):'project.md';
  const page=game.state();
  if(page?.view==='skills')selected=Lore.categoryDir(world,by(world.objects,world.games[0].hero).group)+'/category.md';
  if(page?.view==='quests'&&page.quest)selected='quests/'+page.quest+'/steps/'+page.selected+'.md';
  if(!files.has(selected))selected='project.md';
  const form=modal('Project files · '+files.size,
    `<div class="files"><div class="file-list"><input id="findFile" placeholder="Find file" aria-label="Find file"><nav id="paths"></nav></div>
    <div class="file-view"><small id="currentPath"></small><textarea name="source" id="md" aria-label="Markdown" spellcheck="false"></textarea></div></div>
    <small>This will update the draft. To write to disk, select “Save to folder”.</small>`,
    'Apply',v=>{
      files.set(selected,v.source+'\n');
      const next=Lore.unpack(files,{managed:true});
      boot(next,sessionView(next));cache();notice('Draft updated');
    },true);
  function list(){
    const query=$('findFile').value.toLowerCase();
    $('paths').innerHTML=['project.md',...paths.filter(p=>p!=='project.md')].filter(p=>p.toLowerCase().includes(query)||files.get(p).split('\n')[1]?.toLowerCase().includes(query)).map(p=>{
      const label=files.get(p).split('\n')[1]?.replace(/^# /,'');
      return `<button type="button" data-path="${esc(p)}" aria-pressed="${p===selected}">${esc(label||p)}<small>${esc(p)}</small></button>`;
    }).join('');
  }
  function open(){
    $('currentPath').textContent=selected;
    $('md').value=files.get(selected);$('md').scrollTop=0;list();
    $('paths').querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  form.querySelector('#paths').onclick=e=>{
    const el=e.target.closest('[data-path]');if(!el)return;
    files.set(selected,$('md').value);
    selected=el.dataset.path;open();
  };
  $('findFile').oninput=list;open();
}
function replaceProject(w,link=null){
  modal('Open “'+w.title+'”?',`<p>${w.groups.length} categories · ${w.objects.length} entities · ${w.links.length} links</p>
    <p>This project will replace “${esc(world.title)}” in this window.</p>
    <button type="button" class="btn" id="backup">Download current project as a ZIP</button>`,'Open',()=>{
      activeProject=null;folder=link;resume=null;boot(w);cache();
    });
  $('backup').onclick=download;
}
function fail(err){
  if(err.name==='AbortError')return;
  modal('Project folder',`<p>${esc(projectError(err))}</p><p>Your current draft will stay in the editor.</p><div class="bar">
    <button class="btn" type="button" id="fallback">Open a folder copy</button><button class="btn" type="button" id="backup">Download ZIP</button></div>`);
  $('fallback').hidden=!!host||!!librarySession;
  $('backup').onclick=download;$('fallback').onclick=()=>$('fileInput').click();
}
async function openFolder(){
  if(writing||librarySession)return;
  if(desktop){
    const main=document.querySelector('main');
    writing=main.inert=true;
    try{const data=await desktop.open();if(data)applySnapshot(data)}catch(err){fail(err)}
    finally{main.inert=writing=false}
    return;
  }
  if(!window.showDirectoryPicker)return $('fileInput').click();
  try{
    const dir=await window.showDirectoryPicker({mode:'read'});
    const raw=await ProjectFS.read(dir),w=Lore.unpack(raw);
    replaceProject(w,{dir,raw,base:Lore.pack(w)});
  }catch(e){fail(e)}
}
async function readCopy(list){
  const raw=await ProjectFS.collect(list.map(f=>[f.webkitRelativePath.split('/').slice(1).join('/'),f]));
  return Lore.unpack(raw);
}
$('fileInput').onchange=async e=>{
  if(host||librarySession||!world)return;
  const list=[...e.target.files];e.target.value='';if(!list.length)return;
  try{replaceProject(await readCopy(list))}catch(e){fail(e)}
};
async function saveFolder(as=false){
  if(librarySession?.temporary)return;
  if(host)return saveHosted(as);
  if(writing||!flushColumns())return;
  if(!window.showDirectoryPicker){
    modal('Save folder',`<p>Your browser cannot write directly to folders. Download ZIP and extract it to an empty folder. The archive contains individual Markdown-files.</p>`,'Download ZIP',download);
    return;
  }
  const owner=librarySession,main=document.querySelector('main'),snapshot=world;
  const current=()=>main.isConnected&&owner===librarySession&&snapshot===world;
  // Reserve the editor for the entire export, including the picker and confirmation.
  writing=main.inert=true;
  try{
    const link=!as&&folder?folder:{dir:await window.showDirectoryPicker({mode:'readwrite'}),raw:new Map(),base:new Map()};
    let reconnect=false;
    if(link!==folder){
      for await(const entry of link.dir.values()){
        if(entry.name==='.DS_Store')continue;
        if(as||!resume||link.dir.name!==resume.name)throw Error('Choose an empty folder for a new project. Open an existing project first.');
        link.raw=new Map(resume.raw);link.base=Lore.pack(Lore.unpack(link.raw));reconnect=true;
        break;
      }
    }
    if(!current())return;
    const next=Lore.pack(snapshot),{write,remove}=ProjectFS.plan(link.base,next);
    if(remove.length||reconnect){
      const confirmed=await new Promise(resolve=>{
        let accepted=false;
        const accept=()=>{accepted=true};
        if(remove.length){
          modal('Remove old files',`<p>Saving removes these moved or deleted files from the folder.</p>${remove.map(p=>'<small>'+esc(p)+'</small>').join('')}`,'Save changes',accept);
        }else{
          modal('Reconnect folder?', '<p>'+esc(link.dir.name)+' · files to write after comparing with the previous version — '+write.length+'.</p>', 'Connect and save',accept);
        }
        dialog.addEventListener('close',()=>resolve(accepted),{once:true});
      });
      if(!confirmed||!current())return;
    }
    if(link.dir.requestPermission&&await link.dir.requestPermission({mode:'readwrite'})!=='granted')throw Error('No write access to this folder.');
    if(!current())return;
    const raw=await ProjectFS.save(link.dir,link.raw,link.base,next);
    if(!current())return;
    folder={dir:link.dir,raw,base:next};resume=null;
    if(!owner)cache();
    fileStatus();
    notice('Files saved — '+write.length+' · '+link.dir.name);
  }catch(e){if(current())fail(e)}
  finally{main.inert=writing=false}
}
// Both Electron's menu and the scoped browser preview must submit the same
// draft before writing files. An invalid form stays mounted for correction.
function saveArticleShortcut(){
  if(writing||document.querySelector('dialog[open]:not(.lj-large)'))return;
  const form=$('wikiEditor')?.querySelector('form');
  if(!form)return;
  form.requestSubmit();
  if(!$('wikiEditor')&&(activeProject||!librarySession&&folder)){
    const edit=$('article').querySelector('.lw-edit');
    saveFolder().finally(()=>{if(!dialog.open)edit?.focus({preventScroll:true})});
  }
}
document.addEventListener('keydown',e=>{
  if(!world||writing)return;
  if(!desktop&&(e.ctrlKey||e.metaKey)&&e.code==='KeyS'&&($('wikiEditor')||dialog.open)){
    e.preventDefault();
    saveArticleShortcut();
    return;
  }
  if(document.querySelector('dialog[open],#wikiEditor'))return;
  if(e.key==='Escape'&&!$('projectMenu').hidden){e.stopImmediatePropagation();menu(false);$('projectButton').focus()}
  if(desktop||!(e.ctrlKey||e.metaKey)||!['KeyS','KeyO'].includes(e.code))return;
  if((host||librarySession)&&e.code==='KeyO')return;
  e.preventDefault();menu(false);
  if(e.code==='KeyS')saveFolder(!host&&e.shiftKey);else openFolder();
},true);

function newProject(){
  const form=modal('New legacy project (v1)',input('Project name','title','','required'),'Next',v=>{
    replaceProject(Starters.create(v.title));return false;
  });
  form.elements.title.focus();
}
function setupGame(){
  const game=world.games[0],initial=game?.hero||world.objects[graph.current().index].id;
  const form=modal('Test character',
    selectBox('Object','hero',optionsFor(world.objects,initial))+
    '<div id="levels"></div><small>Progression uses numeric attributes with a point cost from the character’s category tree. Changing the character resets playtest progress.</small>',
    'Apply',v=>{
      change(copy=>{
        const o=by(copy.objects,v.hero);
        let level=v.level;
        if(!level){
          level=uid(copy.fields,'level','key');
          copy.fields.push({group:o.group,key:level,name:'Level',type:'число',kind:'Свойство',unit:'',min:'1',max:'',initial:'1',options:'',ref:'',cost:'',needs:'',rank:'',description:''});
        }
        copy.games=[{hero:o.id,level}];
      },{view:'skills'},true);
    });
  function list(){
    const o=by(world.objects,form.elements.hero.value);
    const numbers=Lore.fields(world,o.group).filter(f=>f.type==='число'&&!+f.cost).map(f=>({id:f.key,name:f.name}));
    $('levels').innerHTML=selectBox('Level', 'level',optionsFor(numbers,game?.level||numbers.find(n=>['Level','Уровень'].includes(n.name))?.id,'Create field “Level” from 1'));
  }
  form.elements.hero.onchange=list;list();
}
function groupSelect(group){
  const rows=world.groups.map(g=>({id:g.id,name:groupPath(world,g.id)}));
  return selectBox('Category','group',optionsFor(rows,group));
}
const fieldType={'число':'Number','текст':'Text','да/нет':'Yes / No','вариант':'Choice','ссылка':'Reference'};
const booleanLabel=value=>value==='да'?'Yes':value==='нет'?'No':'Unset';
// Markdown accepts numeric forms (e.g. +2) that a native number input silently empties.
// Keep HTML-compatible decimals verbatim, including precision beyond a JS number.
const numberInput=value=>!value||/^-?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(value)?value:String(+value);
function fieldInput(w,f,explicit){
  const key='v-'+f.key;
  const hint=f.initial?'Default · '+(f.type==='ссылка'?by(w.objects,f.initial).name:f.type==='да/нет'?booleanLabel(f.initial):f.initial):'Unset';
  const title=f.name+(f.unit?' · '+f.unit:'')+(f.max?' (to '+f.max+')':'');
  if(f.type==='ссылка')return selectBox(title,key,optionsFor(w.objects,explicit,hint));
  if(['вариант','да/нет'].includes(f.type)){
    const list=f.type==='да/нет'?['да','нет']:Lore.choices(f.options,explicit);
    return selectBox(title,key,option('',hint,explicit)+list.map(t=>option(t,f.type==='да/нет'?booleanLabel(t):t,explicit)).join(''));
  }
  const limits=f.type==='число'?`type="number" step="any" min="${esc(numberInput(f.min))}" max="${esc(numberInput(f.max))}"`:'';
  return input(title,key,explicit,`${limits} placeholder="${esc(hint)}"`);
}
function pictureOf({art='',image='',symbol=''}){return {art,image,symbol}}
function imageLibrary(w){return {images:w.images||[],symbolGroups:Lore.symbolGroups}}
function applyPicture(next,o,picture){
  const {art,image,symbol,upload}=picture;
  o.art=art;
  delete o.image;delete o.symbol;
  if(symbol)o.symbol=symbol;
  if(image)o.image=image;
  if(upload){
    const images=next.images??=[];
    o.image=uid(images,'image');
    images.push({...upload,id:o.image});
  }
}
function applyShape(w,id,shape){
  const g=by(w.groups,id);
  if(shape)g.shape=shape;else delete g.shape;
}
function editAppearance(index){
  if(writing||!flushColumns())return;
  const snapshot=world, o=snapshot.objects[index],g=by(snapshot.groups,o.group);
  (window.LoreHome||window.LoreEditor).showAppearance(dialog,{
    initial:pictureOf(o),library:imageLibrary(snapshot),name:o.name,
    category:groupPath(snapshot,g.id),shape:g.shape||'',color:g.color,parent:g.parent?Lore.nodeShape(snapshot,g.parent):undefined,
    onSave(picture,shape){
      if(snapshot!==world||writing)throw Error('Project changed. Reopen appearance settings.');
      change(next=>{
        applyPicture(next,next.objects[index],picture);
        applyShape(next,g.id,shape);
      });
      dialog.close();
      document.querySelector('.stage.reading [data-appearance],#drawer:not([hidden]) .li-picture')?.focus({preventScroll:true});
    }
  });
}
function editObject(index,group,{parent,location,relation:addRelation,wiki=false}={}){
  const w=world;
  const o=w.objects[index]||{id:uid(w.objects,'obj'),group,name:'',tags:'',art:'',description:'',history:''};
  const targets=w.objects.filter(a=>a.id!==o.id);
  const explicit=new Map(w.values.filter(v=>v.owner===o.id).map(v=>[v.key,v.value]));
  const original=Lore.ancestry(w,o.group);
  function fieldValue(f){
    const value=original.includes(f.group)?explicit.get(f.key)??'':'';
    return f.type==='число'?numberInput(value):value;
  }
  function apply(v,relations){
    const nextIndex=index??w.objects.length;
    const state=graph.current();
    change(next=>{
      const updated={...o,name:v.name,group:v.group,tags:Lore.tags(v.tags).join(', '),description:v.description,history:v.history};
      if(v.parent)updated.parent=v.parent;else delete updated.parent;
      if(v.picture)applyPicture(next,updated,v.picture);
      next.objects[nextIndex]=updated;
      next.links=next.links.filter(l=>l.from!==o.id);
      for(const link of relations)next.links.push({...link,from:o.id});
      const fs=Lore.fields(next,v.group);
      const lost=next.values.filter(t=>t.owner===o.id&&!fs.some(f=>f.key===t.key&&Lore.fields(w,o.group).some(old=>old.key===t.key&&old.group===f.group)));
      if(lost.length)throw new Error('The new category lacks some populated fields. Clear these values in the old category first.');
      next.values=next.values.filter(t=>t.owner!==o.id);
      for(const f of fs){
        const entered=v['v-'+f.key],raw=explicit.get(f.key);
        if(!entered)continue;
        const value=f.type==='число'&&entered===numberInput(raw)?raw:entered;
        next.values.push({owner:o.id,key:f.key,value});
      }
    },{...state,index:nextIndex,board:graph.layout('entity',o.id,location)},o.id===w.games[0]?.hero);
  }
  const studio=window.LoreHome||window.LoreEditor;
  if(studio?.showEntity){
    const colors=new Map(w.groups.map(g=>[g.id,g.color]));
    const choices=w.objects.map(({id,name,group})=>({id,name,color:colors.get(group)}));
    const relations=w.links.filter(l=>l.from===o.id).map(({verb,to,weight})=>({verb,to,weight}));
    if(addRelation&&targets.length)relations.push({verb:'',to:targets[0].id,weight:'2'});
    const fields=w.fields.map(f=>{
      const reference=f.type==='ссылка',boolean=f.type==='да/нет';
      const label=value=>boolean?booleanLabel(value):reference?by(w.objects,value).name:value;
      const hint=f.initial?'Default · '+label(f.initial):'Unset';
      const value=fieldValue(f);
      const options=reference?choices:boolean||f.type==='вариант'?
        (boolean?['да','нет']:Lore.choices(f.options,value)).map(id=>({id,name:label(id)})):null;
      return {key:f.key,group:f.group,name:f.name+(f.unit?' · '+f.unit:''),hint,value,
        options:options&&[{id:'',name:hint},...options],numeric:f.type==='число',integer:!!+f.cost,min:numberInput(f.min),max:numberInput(f.max)};
    });
    const render=wiki?studio.showArticle:studio.showEntity;
    return render(wiki?$('article'):dialog,{
      title:index===null?(parent?'Add child':'Create entity'):'Edit entity',create:index===null,addRelation,
      initial:{name:o.name,group:o.group,parent:parent??o.parent??'',tags:Lore.tags(o.tags),
        description:o.description,history:o.history,relations,picture:pictureOf(o)},
      library:imageLibrary(w),
      targets:choices.filter(t=>t.id!==o.id),fields,
      categories:categoryOptions(w),
      onSave(draft,values){
        const v={name:draft.name.trim(),group:draft.group,parent:draft.parent,tags:draft.tags.join(', '),
          description:draft.description.trim(),history:draft.history.trim(),picture:draft.picture};
        for(const [key,value] of Object.entries(values))v['v-'+key]=value;
        try{apply(v,draft.relations.map(l=>({...l,verb:l.verb.trim()})))}
        catch(err){throw new Error(projectError(err),{cause:err})}
        if(wiki)$('article').querySelector('.lw-edit')?.focus({preventScroll:true});
        else{dialog.close();graph.focus()}
      },
      onCustomize(id){
        dialog.close();
        schema(id,()=>{
          dialog.close();
          editObject(index,group,{parent,location,relation:addRelation});
          dialog.querySelector('.le-customize')?.focus();
        });
      }
    });
  }
  const form=modal(index===null?(parent?'Add child':'Create entity'):o.name,
    `<div class="two">${input('Name','name',o.name,'required')}${groupSelect(o.group)}</div>
    <div class="two">${selectBox('Parent','parent',optionsFor(targets,parent??o.parent,'None'))}
    ${input('Comma-separated tags','tags',o.tags,'placeholder="crew, relic"')}</div>
    <div id="values"></div><button class="btn" id="customize" type="button">${icon('adjustments-horizontal')} Edit category attributes</button>
    <h3>Outgoing relations</h3><div id="relations"></div>
    <button class="btn" id="addLink" type="button">＋ Add relation</button>
    ${area('Description','description',o.description)}${area('History','history',o.history)}`,
    index===null?'Create':'Save',v=>{
      apply(v,[...$('relations').children].map(el=>{
        const k=el.dataset.index;
        return {verb:v['verb'+k],to:v['to'+k],weight:v['weight'+k]};
      }));
    });
  let serial=0;
  function relation(l){
    const i=serial++,el=document.createElement('div');
    el.className='relation';el.dataset.index=i;
    el.innerHTML=input('Action','verb'+i,l.verb)+selectBox('Target','to'+i,optionsFor(targets,l.to))+
      input('Weight','weight'+i,l.weight,'type="number" min="1" max="5" required')+
      '<button type="button" class="tool" aria-label="Remove relation">'+icon('x')+'</button>';
    el.querySelector('button').onclick=()=>el.remove();
    $('relations').append(el);
    return el;
  }
  for(const link of w.links.filter(l=>l.from===o.id))relation(link);
  $('addLink').disabled=!targets.length;
  $('addLink').onclick=()=>relation({weight:'2'}).querySelector('input').focus();
  if(addRelation)$('addLink').click();else form.elements.name.focus();
  const draft=new Map();
  function draw(){
    const id=form.elements.group.value;
    for(const el of $('values').querySelectorAll('[name]'))draft.set(el.dataset.scope+'/'+el.name,el.value);
    $('values').innerHTML=Lore.ancestry(w,id).map(g=>{
      const fs=w.fields.filter(f=>f.group===g);
      return fs.length?`<h3>${esc(by(w.groups,g).name)} ${g!==id?'· inherited':''}</h3><div class="two" data-scope="${g}">${fs.map(f=>fieldInput(w,f,fieldValue(f))).join('')}</div>`:'';
    }).join('');
    for(const el of $('values').querySelectorAll('[name]')){
      el.dataset.scope=el.closest('[data-scope]').dataset.scope;
      const k=el.dataset.scope+'/'+el.name;if(draft.has(k))el.value=draft.get(k);
    }
  }
  draw();form.elements.group.onchange=draw;
  const pristine=new URLSearchParams(new FormData(form)).toString();
  $('customize').onclick=()=>{
    if(new URLSearchParams(new FormData(form)).toString()!==pristine){
      const error=dialog.querySelector('.error');
      error.textContent='Save your object changes first, then open category settings.';error.hidden=false;return;
    }
    schema(form.elements.group.value);
  };
}
const kinds=new Map([['Свойство','Property'],['Характеристика','Stat'],['Навык','Skill'],['Умение','Ability'],['Перк','Perk']]);

function newAttribute(training){
  return {name:'',kind:training?'Навык':'Свойство',type:training?'число':'текст',
    min:training?'0':'',max:training?'3':'',initial:training?'0':'',cost:training?'1':'',
    unit:'',rank:'',needs:'',description:'',options:'',ref:''};
}
function createCategory({name,single,color,parent,shape},location){
  const id=uid(world.groups,'group');
  const state=location?{index:graph.current().index,board:graph.layout('category',id,location)}:undefined;
  change(w=>w.groups.push({id,name,single,color,parent,shape}),state);
  return id;
}
function saveAttribute(group,key,v,training){
  const next={...v,group,key};
  change(copy=>{
    const prior=copy.fields.find(a=>a.group===group&&a.key===key);
    // Hidden v1 columns can contain authored metadata, including units on Text fields.
    const same=prior?.type===v.type;
    if(v.type!=='число'){
      for(const k of ['min','max','unit','cost','needs','rank'])next[k]=same?prior[k]:'';
    }else if(!next.needs)next.rank=same&&!prior.needs?prior.rank:'';
    if(v.type!=='вариант')next.options=same?prior.options:'';
    if(prior)Object.assign(prior,next);else copy.fields.push(next);
    Lore.syncViewEditors(copy,next);
  },training?{view:'skills',selected:key}:undefined,training||Lore.ancestry(world,by(world.objects,world.games[0]?.hero)?.group).includes(group));
}
function studioSchema(group,{create=false,location,training=false,field,onReturn}={}){
  const studio=window.LoreHome||window.LoreEditor;
  if(!studio?.showSchema)return false;
  const types=Object.entries(fieldType);
  const definition=f=>({...f,kind:kinds.get(f.kind)??f.kind,type:fieldType[f.type],options:Lore.choices(f.options)});
  studio.showSchema(dialog,{
    group,create,training,field:field?.key,onReturn,standalone:!!location||training,
    blank:definition(newAttribute(training)),booleans:['да','нет'].map(id=>({id,name:booleanLabel(id)})),
    types:types.map(([,name])=>name),kinds:[...kinds.values()],
    read:()=>({
      categories:categoryOptions(world),
      articles:world.objects.map(({id,name})=>({id,name})),
      fields:world.fields.map(definition)
    }),
    choices:(options,current)=>Lore.choices(options.join(', '),current),
    onCreate:values=>createCategory(values,location),
    onShape:(id,shape)=>change(w=>applyShape(w,id,shape)),
    onSave(group,key,values){
      const prior=world.fields.find(f=>f.group===group&&f.key===key);
      const kind=prior&&(kinds.get(prior.kind)??prior.kind)===values.kind?prior.kind:
        [...kinds].find(([,name])=>name===values.kind)?.[0]??values.kind;
      const options=prior&&JSON.stringify(Lore.choices(prior.options))===JSON.stringify(values.options)?
        prior.options:values.options.join(', ');
      const type=types.find(([,name])=>name===values.type)[0];
      const id=key||uid(world.fields,'field','key');
      saveAttribute(group,id,{...values,kind,type,options},training);
      return id;
    },
    message:projectError,
    onDone(){dialog.close();graph.focus()}
  });
  return true;
}
function schema(id,onReturn){
  if(studioSchema(id,{onReturn}))return;
  const w=world,g=by(w.groups,id),fs=Lore.fields(w,id);
  const form=modal('Categories and attributes',
    groupSelect(id)+`<div class="bar"><button class="btn" type="button" id="addSub">＋ Subcategory</button>
    <button class="btn" type="button" id="addRoot">＋ Category</button></div>
    <div class="field-list">${fs.map((f,i)=>`<button type="button" data-field="${i}"><b>${esc(f.name)}</b>
    <small>${esc(fieldType[f.type])} ${f.group!==id?' · from “'+esc(by(w.groups,f.group).name)+'”':''}</small>${icon('chevron-right')}</button>`).join('')||'<p>This category has no attributes yet.</p>'}</div>
    <button type="button" id="addField" class="btn primary">＋ Attribute in “${esc(g.name)}”</button>`);
  form.elements.group.onchange=e=>schema(e.target.value);
  $('addRoot').onclick=()=>addGroup('');
  $('addSub').onclick=()=>addGroup(id);
  $('addField').onclick=()=>editField(id);
  for(const b of form.querySelectorAll('[data-field]')){
    const f=fs[b.dataset.field];
    b.onclick=()=>editField(f.group,f);
  }
}
function addGroup(parent,location){
  if(studioSchema(parent,{create:true,location}))return;
  const p=by(world.groups,parent);
  const form=modal(p?'Add subcategory to “'+p.name+'”':'Create category',
    input('Name','name','','required')+input('Singular name','single','','required')+
    input('Color','color',p?.color||'#84c1f3','type="color"'),
    'Create',v=>{
      const id=createCategory({...v,parent},location);
      if(!location){schema(id);return false}
    });
  form.elements.name.focus();
}
function editField(group,f,training=false){
  if(studioSchema(group,{training,field:f}))return;
  const w=world,keys=Lore.fields(w,group);
  const key=f?.key||uid(w.fields,'field','key');
  const data=f||newAttribute(training);
  const kind=kinds.get(data.kind)??data.kind;
  const dependencies=keys.filter(a=>a.key!==key&&+a.cost).map(a=>({id:a.key,name:a.name}));
  const form=modal(f?'Edit attribute':'New attribute',
    `<small>${esc(groupPath(w,group))} · for the entire branch</small>
    <div class="two">${input('Name','name',data.name,'required')+input('Kind','kind',kind,'list="kinds"')}
    <datalist id="kinds">${[...kinds.values()].map(k=>option(k,k)).join('')}</datalist>
    ${selectBox('Value type','type',Lore.types.map(t=>option(t,fieldType[t],data.type)).join(''))}
    <div id="initial"></div></div>
    <div id="numeric" class="two">${input('Unit','unit',data.unit)+input('Upgrade cost in points','cost',data.cost,'type="number" min="0" placeholder="No upgrades"')+
      input('Minimum','min',data.min,'type="number" step="any"')+input('Maximum','max',data.max,'type="number" step="any"')+
      selectBox('Requires','needs',optionsFor(dependencies,data.needs,'None'))+input('Required rank','rank',data.rank||'1','type="number" min="1"')}</div>
    <div id="variants">${input('Comma-separated options','options',data.options)}</div>
    ${selectBox('Wiki article','ref',optionsFor(w.objects,data.ref,'None'))}
    ${area('Description','description',data.description||'')}
    <small>A blank default means “unknown”. A point cost enables upgrades for a numeric attribute.</small>`,
    'Save',v=>{
      v.kind=v.kind===kind?data.kind:[...kinds].find(([,name])=>name===v.kind)?.[0]??v.kind;
      saveAttribute(group,key,v,training);
      if(training)return;
      schema(group);return false;
    });
  function update(){
    const t=form.elements.type.value,def=t===data.type?data.initial:'',title='Default';
    $('numeric').hidden=t!=='число';$('variants').hidden=t!=='вариант';
    for(const control of $('numeric').querySelectorAll('input,select'))control.disabled=$('numeric').hidden;
    $('initial').innerHTML=t==='да/нет'?selectBox(title,'initial',['','да','нет'].map(a=>option(a,booleanLabel(a),def)).join('')):
      t==='ссылка'?selectBox(title,'initial',optionsFor(w.objects,def,'Unset')):input(title,'initial',def);
  }
  form.elements.type.onchange=update;update();
}
function importCopy(){
  const picker=$('fileInput');
  return new Promise(resolve=>{
    const listeners=new AbortController();
    const finish=()=>{listeners.abort();picker.value=''};
    picker.addEventListener('cancel',()=>{finish();resolve(null)},{signal:listeners.signal});
    picker.addEventListener('change',()=>{
      const list=[...picker.files];finish();
      resolve(list.length?readCopy(list):null);
    },{signal:listeners.signal});
    picker.click();
  }).catch(error=>{
    if(error.name==='AbortError')return null;
    throw new Error(projectError(error),{cause:error});
  });
}
function start(){
  if(host)return startHosted();
  if(location.protocol==='http:'&&location.hostname==='localhost'&&location.pathname==='/home/'){
    const main=document.querySelector('main');
    if(!window.LoreHome){main.textContent='LORE Home could not load. Run npm run home:build and refresh.';return}
    main.hidden=true;
    window.addEventListener('beforeunload',e=>{
      if(writing||librarySession?.pending||librarySession?.failed||pendingArticle()||librarySession&&!librarySession.temporary&&pendingColumn()){e.preventDefault();e.returnValue=true}
    });
    return LoreHome.browser($('home'),{
      starters:Starters,codec:Lore,importCopy,
      example(model,selected,leave){
        librarySession={temporary:true,leave,queue:Promise.resolve()};
        const anchor=model.objects.find(o=>o.group==='methods'&&location.hash==='#method-'+o.id);
        boot(model,{index:model.objects.findIndex(o=>o.id===(anchor?.id||selected)),drawer:!anchor,wiki:!!anchor});
      },
      edit(model,save,leave){
        librarySession={save,leave,queue:Promise.resolve(),pending:false,failed:false};
        boot(model);graph.focus();
      }
    });
  }
  $('newProject').textContent='New legacy project (v1)';
  let saved;
  try{
    const raw=localStorage.getItem(storageKey);
    if(raw){
      const snapshot=JSON.parse(raw);
      saved=Lore.unpack(new Map(snapshot.files||snapshot));resume=snapshot.link||null;
    }
  }catch{notice('Could not read the browser draft. Opened a blank project.')}
  boot(saved||Starters.create('Untitled project'));
}
start();
