// Все изменения проходят через проверку копии. Пробная игра живёт отдельно.
const template=document.querySelector('main').cloneNode(true);
const dialog=$('dialog'),storageKey='lore.folders.v1';
let world,graph,game,feedbackTimer;
const by=Lore.byId;
const option=(id,label,current)=>`<option value="${esc(id)}" ${current===id?'selected':''}>${esc(label)}</option>`;
const optionsFor=(rows,current,blank='')=>(blank?option('',blank,current):'')+rows.map(r=>option(r.id,r.name,current)).join('');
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
  dialog.innerHTML=`<form><header><h2 id="dialogTitle">${esc(title)}</h2><button type="button" class="tool" id="dismiss" aria-label="Закрыть">${icon('x')}</button></header>
    <section>${html}</section><p class="error" role="alert" hidden></p>
    ${action?`<footer><button type="button" class="btn" id="cancel">Отмена</button><button class="btn primary" type="submit">${esc(action)}</button></footer>`:''}</form>`;
  const form=dialog.querySelector('form');
  $('dismiss').onclick=()=>dialog.close();
  if($('cancel'))$('cancel').onclick=()=>dialog.close();
  form.onsubmit=e=>{
    e.preventDefault();
    try{
      const values=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,v.trim()]));
      if(submit&&submit(values)!==false)dialog.close();
    }catch(err){
      const error=dialog.querySelector('.error');
      error.textContent=err.message;error.hidden=false;
    }
  };
  if(!dialog.open)dialog.showModal();
  dialog.querySelector('section').scrollTop=0;
  return form;
}
function cache(){
  if(host){hostStatus();return}
  try{
    const link=folder?{name:folder.dir.name,raw:[...folder.raw]}:resume;
    localStorage.setItem(storageKey,JSON.stringify({files:[...Lore.pack(world)],link}));
  }
  catch{notice('Браузер не сохранил копию. Скачай ZIP через меню проекта.')}
}
function boot(w,state={},trial){
  graph?.dispose();game?.dispose();
  document.querySelector('main').replaceWith(template.cloneNode(true));
  world=w;
  document.title=world.title+' · LORE';
  $('projectName').textContent=world.title;
  document.querySelector('.stage').setAttribute('aria-label',world.title);
  graph=mountGraph(w,state.index??0);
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
  else if(state.wiki)$('wikiMode').click();
  else if(state.drawer)$('details').click();
  $('projectButton').onclick=()=>menu($('projectMenu').hidden);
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
  fileStatus();
  $('source').onclick=source;
  $('gameSetup').textContent=w.games.length?'Пробный персонаж':'Добавить игровые разделы';
  $('gameSetup').onclick=setupGame;
  $('schema').onclick=()=>schema(w.objects[graph.current().index].group);
  $('newEntity').onclick=()=>editObject(null,w.objects[graph.current().index].group);
}
function showGame(view,quest='',selected=''){
  graph.reading(false);graph.pause();
  for(const id of ['network','wikiMode','questsMode','skillsMode'])$(id).setAttribute('aria-pressed',id===view+'Mode');
  game.show(view,quest,selected);
}
function change(fn,state,reset=false){
  const next=structuredClone(world);
  fn(next);
  const clean=Lore.unpack(Lore.pack(next));
  const trial=reset?null:game.trial;
  boot(clean,state||game.state()||graph.current(),trial);cache();
}
function menu(open){
  $('projectMenu').hidden=!open;
  $('projectButton').setAttribute('aria-expanded',open);
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.board'))menu(false)});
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
  let message='Черновик в браузере';
  if(folder){
    const diff=ProjectFS.plan(folder.base,Lore.pack(world));
    const n=diff.write.length+diff.remove.length;
    message=folder.dir.name+' · '+(n?'изменено файлов — '+n:'сохранено');
  }else if(resume)message=resume.name+' · папка отключена';
  $('folderStatus').textContent=message;
  $('folderStatus').title=message;
  $('reloadProject').hidden=!folder;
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
function source(){
  const files=Lore.pack(world),paths=[...files.keys()].sort();
  let selected=Lore.objectPath(world,world.objects[graph.current().index]);
  const page=game.state();
  if(page?.view==='skills')selected=Lore.categoryDir(world,by(world.objects,world.games[0].hero).group)+'/category.md';
  if(page?.view==='quests'&&page.quest)selected='quests/'+page.quest+'/steps/'+page.selected+'.md';
  if(!files.has(selected))selected='project.md';
  const form=modal('Файлы проекта · '+files.size,
    `<div class="files"><div class="file-list"><input id="findFile" placeholder="Найти файл" aria-label="Найти файл"><nav id="paths"></nav></div>
    <div class="file-view"><small id="currentPath"></small><textarea name="source" id="md" aria-label="Markdown" spellcheck="false"></textarea></div></div>
    <small>Изменения попадут в черновик. Для записи на диск выбери «Сохранить в папку».</small>`,
    'Применить',v=>{
      files.set(selected,v.source+'\n');
      const next=Lore.unpack(files);
      boot(next);cache();notice('Черновик обновлён');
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
  modal('Открыть «'+w.title+'»?',`<p>${w.objects.length} объектов · ${w.links.length} связей · ${w.quests.length} квестов</p>
    <p>Проект заменит «${esc(world.title)}» в этом браузере. Пробное прохождение сбросится.</p>
    <button type="button" class="btn" id="backup">Скачать архив текущего проекта</button>`,'Открыть',()=>{
      activeProject=null;folder=link;resume=null;boot(w);cache();
    });
  $('backup').onclick=download;
}
function fail(err){
  if(err.name==='AbortError')return;
  modal('Работа с папкой',`<p>${esc(err.message)}</p><p>Текущий черновик остаётся в редакторе.</p><div class="bar">
    <button class="btn" type="button" id="fallback">Открыть копию папки</button><button class="btn" type="button" id="backup">Скачать ZIP</button></div>`);
  $('fallback').hidden=!!host;
  $('backup').onclick=download;$('fallback').onclick=()=>$('fileInput').click();
}
async function openFolder(){
  if(writing)return;
  if(desktop){
    try{const data=await desktop.open();if(data)applySnapshot(data)}catch(err){fail(err)}
    return;
  }
  if(!window.showDirectoryPicker)return $('fileInput').click();
  try{
    const dir=await window.showDirectoryPicker({mode:'read'});
    const raw=await ProjectFS.read(dir),w=Lore.unpack(raw);
    replaceProject(w,{dir,raw,base:Lore.pack(w)});
  }catch(e){fail(e)}
}
$('fileInput').onchange=async e=>{
  const list=[...e.target.files];e.target.value='';if(!list.length)return;
  try{
    const raw=await ProjectFS.collect(list.map(f=>[f.webkitRelativePath.split('/').slice(1).join('/'),f]));
    replaceProject(Lore.unpack(raw));
  }catch(e){fail(e)}
};
async function saveFolder(as=false){
  if(host)return saveHosted(as);
  if(writing)return;
  if(!window.showDirectoryPicker){
    modal('Сохранить папку',`<p>Браузер не поддерживает прямую запись в каталог. Скачай ZIP и распакуй его в пустую папку. Внутри будут отдельные Markdown-файлы.</p>`,'Скачать ZIP',download);
    return;
  }
  try{
    const link=!as&&folder?folder:{dir:await window.showDirectoryPicker({mode:'readwrite'}),raw:new Map(),base:new Map()};
    let reconnect=false;
    if(link!==folder){
      for await(const entry of link.dir.values()){
        if(entry.name==='.DS_Store')continue;
        if(as||!resume||link.dir.name!==resume.name)throw Error('Для нового проекта выбери пустую папку. Существующий проект сначала открой.');
        link.raw=new Map(resume.raw);link.base=Lore.pack(Lore.unpack(link.raw));reconnect=true;
        break;
      }
    }
    const next=Lore.pack(world),{write,remove}=ProjectFS.plan(link.base,next);

    async function commit(){
      writing=true;document.querySelector('main').inert=true;
      try{
        if(link.dir.requestPermission&&await link.dir.requestPermission({mode:'readwrite'})!=='granted')throw Error('Нет доступа к записи в папку.');
        const raw=await ProjectFS.save(link.dir,link.raw,link.base,next);
        folder={dir:link.dir,raw,base:next};resume=null;cache();fileStatus();
        notice('Сохранено файлов — '+write.length+' · '+link.dir.name);
      }catch(e){fail(e)}
      finally{writing=false;document.querySelector('main').inert=false}
    }
    if(remove.length){
      modal('Перемещение файлов',`<p>После сохранения новых файлов будут удалены прежние версии по старым путям.</p>${remove.map(p=>'<small>'+esc(p)+'</small>').join('')}`,'Переместить',()=>{commit()});
    }else if(reconnect){
      modal('Подключить папку заново?', '<p>'+esc(link.dir.name)+' · после сверки с предыдущей версией будет записано файлов — '+write.length+'.</p>', 'Подключить и сохранить',()=>{commit()});
    }else await commit();
  }catch(e){fail(e)}
}
document.addEventListener('keydown',e=>{
  if(dialog.open)return;
  if(e.key==='Escape'&&!$('projectMenu').hidden){e.stopImmediatePropagation();menu(false);$('projectButton').focus()}
  if(desktop||!(e.ctrlKey||e.metaKey)||!['KeyS','KeyO'].includes(e.code))return;
  if(host&&e.code==='KeyO')return;
  e.preventDefault();menu(false);
  if(e.code==='KeyS')saveFolder(!host&&e.shiftKey);else openFolder();
},true);

function newProject(){
  modal('Новый проект',input('Название','title','','required')+
    input('Первая категория','group','Документы','required')+input('В единственном числе','single','Документ','required')+
    input('Первый объект','name','','required')+'<small>Проект откроется без игровых разделов.</small>',
    'Далее',v=>{
      const w=exampleWorld();
      for(const key in w)if(Array.isArray(w[key]))w[key]=[];
      w.title=v.title;w.groups=[{id:'root',name:v.group,parent:'',single:v.single,color:'#80c9b7'}];
      w.objects=[{id:'first',group:'root',name:v.name,description:'',tags:'',history:'',art:''}];
      replaceProject(Lore.unpack(Lore.pack(w)));return false;
    });
}
function setupGame(){
  const game=world.games[0],initial=game?.hero||world.objects[graph.current().index].id;
  const form=modal('Пробный персонаж',
    selectBox('Объект','hero',optionsFor(world.objects,initial))+
    '<div id="levels"></div><small>Прокачка использует числовые атрибуты ветви персонажа с ценой в очках. Смена персонажа сбрасывает пробное прохождение.</small>',
    'Применить',v=>{
      change(copy=>{
        const o=by(copy.objects,v.hero);
        let level=v.level;
        if(!level){
          level=uid(copy.fields,'level','key');
          copy.fields.push({group:o.group,key:level,name:'Уровень',type:'число',kind:'Свойство',unit:'',min:'1',max:'',initial:'1',options:'',ref:'',cost:'',needs:'',rank:'',description:''});
        }
        copy.games=[{hero:o.id,level}];
      },{view:'skills'},true);
    });
  function list(){
    const o=by(world.objects,form.elements.hero.value);
    const numbers=Lore.fields(world,o.group).filter(f=>f.type==='число'&&!+f.cost).map(f=>({id:f.key,name:f.name}));
    $('levels').innerHTML=selectBox('Уровень', 'level',optionsFor(numbers,game?.level||numbers.find(n=>n.name==='Уровень')?.id,'Создать поле «Уровень» от 1'));
  }
  form.elements.hero.onchange=list;list();
}
function groupSelect(group){
  const rows=world.groups.map(g=>({id:g.id,name:groupPath(world,g.id)}));
  return selectBox('Категория','group',optionsFor(rows,group));
}
function fieldInput(w,o,f){
  const key='v-'+f.key,explicit=w.values.find(v=>v.owner===o.id&&v.key===f.key)?.value??'';
  const hint=f.initial?'По умолчанию · '+(f.type==='ссылка'?by(w.objects,f.initial).name:f.initial):'Не задано';
  const title=f.name+(f.unit?' · '+f.unit:'')+(f.max?' (до '+f.max+')':'');
  if(f.type==='ссылка')return selectBox(title,key,optionsFor(w.objects,explicit,hint));
  if(['вариант','да/нет'].includes(f.type)){
    const list=f.type==='да/нет'?['да','нет']:Lore.tags(f.options);
    return selectBox(title,key,option('',hint,explicit)+list.map(t=>option(t,t,explicit)).join(''));
  }
  const limits=f.type==='число'?`type="number" step="${+f.cost?1:'any'}" min="${esc(f.min)}" max="${esc(f.max)}"`:'';
  return input(title,key,explicit,`${limits} placeholder="${esc(hint)}"`);
}
function editObject(index,group){
  const w=world;
  const o=w.objects[index]||{id:uid(w.objects,'obj'),group,name:'',tags:'',art:'',description:'',history:''};
  const form=modal(index===null?'Добавить объект':o.name,
    `<div class="two">${input('Название','name',o.name,'required')}${groupSelect(o.group)}</div>
    ${input('Теги через запятую','tags',o.tags,'placeholder="команда, реликвия"')}
    <div id="values"></div><button class="btn" id="customize" type="button">${icon('adjustments-horizontal')} Настроить атрибуты категории</button>
    <h3>Исходящие связи</h3><div id="relations"></div>
    <button class="btn" id="addLink" type="button">＋ Связь</button>
    ${area('Описание','description',o.description)}${area('История','history',o.history)}`,
    'Сохранить',v=>{
      const nextIndex=index??w.objects.length;
      change(next=>{
        const updated={...o,name:v.name,group:v.group,tags:Lore.tags(v.tags).join(', '),description:v.description,history:v.history};
        next.objects[nextIndex]=updated;
        next.links=next.links.filter(l=>l.from!==o.id);
        for(const el of $('relations').children){
          const k=el.dataset.index;
          next.links.push({from:o.id,verb:v['verb'+k],to:v['to'+k],weight:v['weight'+k]});
        }
        const fs=Lore.fields(next,v.group);
        const lost=next.values.filter(t=>t.owner===o.id&&!fs.some(f=>f.key===t.key&&Lore.fields(w,o.group).some(old=>old.key===t.key&&old.group===f.group)));
        if(lost.length)throw new Error('В новой ветви нет части заполненных полей. Сначала очисти их в старой категории.');
        next.values=next.values.filter(t=>t.owner!==o.id);
        for(const f of fs)if(v['v-'+f.key])next.values.push({owner:o.id,key:f.key,value:v['v-'+f.key]});
      },{index:nextIndex,wiki:graph.current().wiki,drawer:true},o.id===w.games[0]?.hero);
    });
  const targets=w.objects.filter(a=>a.id!==o.id);
  let serial=0;
  function relation(l){
    const i=serial++,el=document.createElement('div');
    el.className='relation';el.dataset.index=i;
    el.innerHTML=input('Действие','verb'+i,l.verb)+selectBox('Объект','to'+i,optionsFor(targets,l.to))+
      input('Вес','weight'+i,l.weight,'type="number" min="1" max="5" required')+
      '<button type="button" class="tool" aria-label="Удалить связь">'+icon('x')+'</button>';
    el.querySelector('button').onclick=()=>el.remove();
    $('relations').append(el);
  }
  for(const link of w.links.filter(l=>l.from===o.id))relation(link);
  $('addLink').disabled=!targets.length;$('addLink').onclick=()=>relation({weight:'2'});
  const draft=new Map();
  function draw(){
    const id=form.elements.group.value;
    for(const el of $('values').querySelectorAll('[name]'))draft.set(el.dataset.scope+'/'+el.name,el.value);
    $('values').innerHTML=Lore.ancestry(w,id).map(g=>{
      const fs=w.fields.filter(f=>f.group===g);
      return fs.length?`<h3>${esc(by(w.groups,g).name)} ${g!==id?'· унаследовано':''}</h3><div class="two" data-scope="${g}">${fs.map(f=>fieldInput(w,{...o,id:Lore.ancestry(w,o.group).includes(g)?o.id:''},f)).join('')}</div>`:'';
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
      error.textContent='Сначала сохрани изменения объекта, затем открой настройки категории.';error.hidden=false;return;
    }
    schema(form.elements.group.value);
  };
}
function schema(id){
  const w=world,g=by(w.groups,id),fs=Lore.fields(w,id);
  const form=modal('Категории и атрибуты',
    groupSelect(id)+`<div class="bar"><button class="btn" type="button" id="addSub">＋ Подкатегория</button>
    <button class="btn" type="button" id="addRoot">＋ Категория</button></div>
    <div class="field-list">${fs.map((f,i)=>`<button type="button" data-field="${i}"><b>${esc(f.name)}</b>
    <small>${esc(f.type)} ${f.group!==id?' · от «'+esc(by(w.groups,f.group).name)+'»':''}</small>${icon('chevron-right')}</button>`).join('')||'<p>У этой категории пока нет полей.</p>'}</div>
    <button type="button" id="addField" class="btn primary">＋ Атрибут в «${esc(g.name)}»</button>`);
  form.elements.group.onchange=e=>schema(e.target.value);
  $('addRoot').onclick=()=>addGroup('');
  $('addSub').onclick=()=>addGroup(id);
  $('addField').onclick=()=>editField(id);
  for(const b of form.querySelectorAll('[data-field]')){
    const f=fs[b.dataset.field];
    b.onclick=()=>editField(f.group,f);
  }
}
function addGroup(parent){
  const p=by(world.groups,parent);
  modal(p?'Подкатегория «'+p.name+'»':'Новая категория',
    input('Название','name','','required')+input('В единственном числе','single','','required')+
    input('Цвет','color',p?.color||'#84c1f3','type="color"'),
    'Создать',v=>{
      const id=uid(world.groups,'group');
      change(w=>w.groups.push({...v,id,parent}));
      schema(id);return false;
    });
}
function editField(group,f,training=false){
  const w=world,keys=Lore.fields(w,group);
  const key=f?.key||uid(w.fields,'field','key');
  const data=f||{kind:training?'Навык':'Свойство',type:training?'число':'текст',min:training?'0':'',max:training?'3':'',initial:training?'0':'',cost:training?'1':''};
  const dependencies=keys.filter(a=>a.key!==key&&+a.cost).map(a=>({id:a.key,name:a.name}));
  const form=modal(f?'Изменить атрибут':'Новый атрибут',
    `<small>${esc(groupPath(w,group))} · для всей ветви</small>
    <div class="two">${input('Название','name',data.name,'required')+input('Раздел','kind',data.kind,'list="kinds"')}
    <datalist id="kinds">${['Свойство','Характеристика','Навык','Умение','Перк'].map(k=>option(k,k)).join('')}</datalist>
    ${selectBox('Тип значения','type',Lore.types.map(t=>option(t,t,data.type)).join(''))}
    <div id="initial"></div></div>
    <div id="numeric" class="two">${input('Единица','unit',data.unit)+input('Цена прокачки в очках','cost',data.cost,'type="number" min="0" placeholder="Без прокачки"')+
      input('Минимум','min',data.min,'type="number" step="any"')+input('Максимум','max',data.max,'type="number" step="any"')+
      selectBox('Требует','needs',optionsFor(dependencies,data.needs,'Без условий'))+input('Нужный ранг','rank',data.rank||'1','type="number" min="1"')}</div>
    <div id="variants">${input('Варианты через запятую','options',data.options)}</div>
    ${selectBox('Статья в Вики','ref',optionsFor(w.objects,data.ref,'Нет'))}
    ${area('Описание','description',data.description||'')}
    <small>Пустое значение по умолчанию означает «неизвестно». Указанная цена включает прокачку числового атрибута.</small>`,
    'Сохранить',v=>{
      const next={...v,group,key};
      if(v.type!=='число')for(const k of ['min','max','unit','cost','needs','rank'])next[k]='';
      if(!next.needs)next.rank='';
      if(v.type!=='вариант')next.options='';
      change(copy=>{
        const prior=copy.fields.find(a=>a.group===group&&a.key===key);
        if(prior)Object.assign(prior,next);else copy.fields.push(next);
      },training?{view:'skills',selected:key}:undefined,training||Lore.ancestry(w,by(w.objects,w.games[0]?.hero)?.group).includes(group));
      if(training)return;
      schema(group);return false;
    });
  function update(){
    const t=form.elements.type.value,def=t===data.type?data.initial:'',title='По умолчанию';
    $('numeric').hidden=t!=='число';$('variants').hidden=t!=='вариант';
    $('initial').innerHTML=t==='да/нет'?selectBox(title,'initial',['','да','нет'].map(a=>option(a,a||'Не задано',def)).join('')):
      t==='ссылка'?selectBox(title,'initial',optionsFor(w.objects,def,'Не задано')):input(title,'initial',def);
  }
  form.elements.type.onchange=update;update();
}
function start(){
  if(host)return startHosted();
  let saved;
  try{
    const raw=localStorage.getItem(storageKey);
    if(raw){
      const snapshot=JSON.parse(raw);
      saved=Lore.unpack(new Map(snapshot.files||snapshot));resume=snapshot.link||null;
    }
  }catch{notice('Не удалось прочитать сохранение браузера. Открыт пример.')}
  boot(saved||exampleWorld());
}
start();
