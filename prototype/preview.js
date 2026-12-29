const $=id=>document.getElementById(id);
const icon=name=>'<svg class="icon" aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const sprite=i=>i<24?'<span class="portrait '+(i<8?'':'more')+'" style="--x:'+i%4*100/3+'%;--y:'+(i<8?Math.floor(i/4)*100:Math.floor((i-8)/4)*100/3)+'%"></span>':'';
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
function mountGraph(w,start=0,saved,panels){
const lifetime=new AbortController();
const listen=(target,event,handler)=>target.addEventListener(event,handler,{signal:lifetime.signal});
const roots=w.groups.filter(g=>!g.parent&&w.objects.some(o=>Lore.ancestry(w,o.group)[0]===g.id));
// Filters cover populated root branches. The category board also shows empty and nested categories.
const groups=[...roots,...w.groups.filter(g=>!roots.includes(g))];
const groupIds=groups.map((_,i)=>i);
const groupIndex=new Map(groups.map((g,i)=>[g.id,i]));
const groupOf=i=>groupIndex.get(w.objects[i].group);
const categories=groups.map(g=>[esc(g.name),esc(g.single),g.color]);
const art=i=>w.objects[i].art===''?99:+w.objects[i].art;
const urls=new Map();
const images=new Map(w.images?.map(img=>[img.id,img.webp]));
function imageUrl(id){
  if(!id)return;
  if(!urls.has(id)){
    const bytes=Uint8Array.from(atob(images.get(id)),ch=>ch.charCodeAt(0));
    urls.set(id,URL.createObjectURL(new Blob([bytes],{type:'image/webp'})));
  }
  return urls.get(id);
}
const portrait=i=>w.objects[i].image?'<img draggable="false" class="portrait" alt="" src="'+imageUrl(w.objects[i].image)+'">':sprite(art(i));
const detailed=i=>art(i)<24||w.objects[i].image||w.objects[i].symbol;
const shapes=groups.map(g=>Lore.nodeShape(w,g.id));
const shapeOf=i=>shapes[groupOf(i)];
const nodes=w.objects.map((o,i)=>[esc(o.name),roots.findIndex(g=>g.id===Lore.ancestry(w,o.group)[0]),
  ...(demoSeeds[art(i)]||[600+Math.sin(i)*400,325+Math.cos(i)*210,15,1])]);
const tint=i=>categories[nodes[i][1]][2];
const index=new Map(w.objects.map((o,i)=>[o.id,i]));
const studio=window.LoreHome||window.LoreEditor;
// Read contracts from the same category fields as the entity editor. A legacy
// or differently typed schema keeps the normal attribute presentation.
const contractKeys=['httpMethod','route','authorization','parameters','requestBody','responses'];
const contracts=new Map(),endpoints=new Map(),responseCodes=saved?.responseCodes||new Map();
if(studio?.mountApi){
  const schema=w.fields.filter(f=>f.group==='methods'&&contractKeys.includes(f.key)&&
    (f.type==='текст'||f.key==='httpMethod'&&f.type==='вариант'));
  if(schema.length===contractKeys.length)for(const o of w.objects){
    if(!Lore.ancestry(w,o.group).includes('methods'))continue;
    const method={id:o.id,name:o.name,...Object.fromEntries(schema.map(f=>[f.key,Lore.get(w,o,f)]))};
    contracts.set(o.id,method);
    if(!o.parent)continue;
    if(!endpoints.has(o.parent))endpoints.set(o.parent,[]);
    endpoints.get(o.parent).push(method);
  }
}
function apiFor(id){
  if(contracts.has(id)||endpoints.has(id))
    return {method:contracts.get(id),methods:endpoints.get(id)||[],status:responseCodes.get(id),
      onStatus:code=>responseCodes.set(id,code),onSelect:key=>choose(index.get(key),true)};
}
const articleFields=o=>Lore.fields(w,o.group).filter(f=>!contracts.has(o.id)||!contractKeys.includes(f.key));
// Markdown order and disk deletions can change every index on the next mount.
const entityId=i=>i===null?null:w.objects[i].id;
const surviving=keys=>keys.filter(key=>index.has(key)).map(key=>index.get(key));
const links=w.links.map(l=>[index.get(l.from),index.get(l.to),esc(l.verb),+l.weight]);
for(const [child,o] of w.objects.entries()){
  if(o.parent)links.push([index.get(o.parent),child,'owns',5,true]);
}
// A draft remount rebuilds link arrays. Use stable endpoints and relation data across mounts.
const edgeKey=([a,b,...data])=>JSON.stringify([w.objects[a].id,w.objects[b].id,...data]);
const prose=s=>esc(s).replace(/\[\[([\p{L}\d_-]+)\]\]/gu,(match,id)=>index.has(id)?ref(index.get(id)):match);
const facts=w.objects.map(o=>[prose(o.description),articleFields(o).flatMap(f=>{
  const val=Lore.get(w,o,f);
  if(val==='')return [];
  const value=f.type==='ссылка'?ref(index.get(val)):esc(f.type==='да/нет'?booleanLabel(val):val)+(f.unit?' '+esc(f.unit):'')+(f.max?' of '+esc(f.max):'');
  return [[esc(f.name),value]];
}),prose(o.history)]);
const questsFor=o=>w.quests.filter(q=>q.giver===o.id||w.scenes.some(s=>s.quest===q.id&&s.ref===o.id));
function actions(i){
  const o=w.objects[i];
  const tags=Lore.tags(o.tags).map(t=>'<button data-tag="'+esc(t)+'">#'+esc(t)+'</button>').join('');
  const used=questsFor(o);
  const viewButton=studio?.showCollection?'<button data-collection>'+icon('layers-intersect-2')+'View as table</button>':'';
  const editButton=studio?.showArticle?'<button class="lw-edit">'+icon('pencil')+'Edit</button>':'';
  const appearance=studio?.showAppearance?'<button data-appearance>'+icon('diamond')+'Appearance</button>':'';
  return '<div class="object-tools">'+editButton+'<button data-edit="'+i+'">'+icon('adjustments-horizontal')+'Attributes and tags</button>'+appearance+viewButton+tags+'</div>'+
    (used.length?'<div class="used">In quests '+used.map(q=>'<button data-quest="'+q.id+'">'+esc(q.name)+'</button>').join(' · ')+'</div>':'');
}
const typeOf=i=>nodes[i][1];
const all=roots.map((_,i)=>i), ids=nodes.map((_,i)=>i);
const symbols={26:'rosette',29:'certificate',36:'diamond',41:'volume',46:'salt',51:'map',62:'hourglass',63:'bell',69:'map-2'};
const entityIcon=i=>portrait(i)||icon(w.objects[i].symbol||symbols[art(i)]||'circle-dot');
const picture=i=>w.objects[i].symbol?'<span class="portrait node-symbol" style="--tint:'+tint(i)+'">'+entityIcon(i)+'</span>':portrait(i);
const mainIds=roots.map((_,t)=>nodes.findIndex(n=>n[1]===t));
const empty=!ids.length;
let selected=all, grouped=empty||!!saved?.aggregate, split=false;
let focusId=empty?null:start;
let center=empty||saved?.center===null?null:index.get(saved?.center)??focusId;
const category=()=>w.objects[focusId]?.group??(groupIndex.has(saved?.focus)?saved.focus:groups[0]?.id);
let restoring=!!saved;
const restored=empty?null:saved?.scope;
if(restored){
  grouped=restored.grouped;
  if(!restored.allSelected)selected=all.filter(t=>restored.selected.includes(roots[t].id));
  if(center===null&&!selected.length)selected=all;
}
const pins=saved?.pins??new Map();
for(const key of pins.keys()){
  const [kind,id]=key.split('/');
  if(!(kind==='category'?groupIndex:index).has(id))pins.delete(key);
}
const pinKey=(category,id)=>(category?'category/':'entity/')+id;
const keyOf=id=>pinKey(aggregate,(aggregate?groups:w.objects)[id].id);
const originX=width=>width/2+(width<740?18:12),originY=height=>height/2+17;
let aggregate=false, wiki=false, expanded=false, trail=[];
let past=new Set(),visible=[],edges=[],base,zoom=1,dx=0,dy=0;
if(saved)({zoom,dx,dy}=saved);
let hand=false,space=false,drag=null,moved=false,hover=null;
const viewport=$('viewport');
if(empty){
  viewport.closest('.stage').classList.add('empty');
  $('emptyBoard').hidden=false;
  $('emptyBoard').classList.toggle('withCategories',!!groups.length);
  $('emptyHint').textContent=groups.length?'Add the first entity to your board.':'Start with a category to organize your entities.';
  $('emptyAction').innerHTML=icon('plus')+(groups.length?'Create entity':'Create category');
  for(const id of ['wikiMode','scope','types','details'])$(id).hidden=true;
}
let simulation=null, levels=new Map(), eligibleLinks=[], minorCount=0;
let groupHover=-1;
let depth=restored?.depth??2;
const display={
  weight:String(restored?.weight??2),bridges:restored?.bridges??true,
  grid:restored?.grid??true,verbs:restored?.verbs??true
};
if(restored){
  expanded=restored.expanded;
  trail=restored.trail.filter(step=>step.id===null||index.has(step.id)).map(step=>({...step,
    id:index.get(step.id)??null,focus:index.get(step.focus)??index.get(step.id)??focusId,
    visible:surviving(step.visible),
    edges:links.filter(edge=>step.edges.has(edgeKey(edge)))
  }));
  viewport.classList.toggle('bare',!display.grid);
  $('scene').classList.toggle('no-names',!restored.names);
}
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
const points=nodes.map(([name,type,x,y,d,named],i)=>{
  const el=document.createElement('button');
  el.type='button';
  el.setAttribute('aria-label',w.objects[i].name);
  el.dataset.entity=i;
  el.setAttribute('aria-keyshortcuts','Shift+F10');
  el.className='node'+(!detailed(i)?' plain':'')+(named?' named':'');
  el.dataset.shape=shapeOf(i);
  el.style.setProperty('--tint',tint(i));
  const face=shapeOf(i)==='circle'?entityIcon(i):
    '<span class="node-ring"></span><span class="node-frame"><span>'+entityIcon(i)+'</span></span>';
  el.innerHTML=face+'<span class="name">'+name+'</span>';
  const method=contracts.get(entityId(i));
  if(method){
    const route=method.httpMethod+' '+method.route;
    el.setAttribute('aria-description',route);
    const line=document.createElement('span');
    line.className='la-node';line.textContent=route;
    el.querySelector('.name').append(line);
  }
  $('dots').append(el);
  return el;
});

const hint=document.createElement('span');
hint.className='node-hint';
hint.setAttribute('aria-hidden','true');
hint.hidden=true;
viewport.append(hint);
const badges=points.map(el=>el.querySelector('.name'));

const headings=categories.map(([name,,color],type)=>{
  const el=document.createElement('button');
  el.className='heading';
  el.dataset.shape=shapes[type];
  el.dataset.type=type;
  el.setAttribute('aria-keyshortcuts','Shift+F10');
  el.style.setProperty('--tint',color);
  el.title='Open a category or drag its name';
  el.innerHTML=icon('grip-vertical')+name+'<span></span>';
  el.onclick=e=>{
    if(e.detail&&moved)return;
    if(!roots[type]){board.invoke(el);return}
    selected=[type];grouped=false;refresh();
  };
  el.onpointerenter=()=>{if(aggregate&&!drag){groupHover=type;paintCategoryLinks()}};
  el.onpointerleave=()=>{if(aggregate&&!drag){groupHover=-1;paintCategoryLinks()}};
  $('heads').append(el);
  return el;
});
// Menus ignore graph pan and zoom.
const categoryRows=roots.map(({name,color},t)=>{
  const row=document.createElement('div');
  row.className='filter-row';
  row.style.setProperty('--tint',color);
  row.innerHTML='<button class="toggle-kind" role="checkbox"><i>'+icon('check')+
    '</i><span></span></button><small></small><button class="only-kind">Only</button>';
  const [toggle,only]=row.querySelectorAll('button');
  toggle.querySelector('span').textContent=name;
  toggle.title=name+' · Shift + click to isolate this category';
  only.setAttribute('aria-label','Only '+name);
  row.querySelector('small').textContent=nodes.filter(n=>n[1]===t).length;
  toggle.onclick=e=>filterCategory(t,e.shiftKey);
  only.onclick=()=>filterCategory(t,true);
  $('categoryList').append(row);
  return {row,toggle,key:name.toLocaleLowerCase('ru')};
});
const depthOptions=[...$('depthMenu').querySelectorAll('[role="option"]')];
const menus={categoryMenu:'categoryButton',depthMenu:'depth'};
let openMenu=null;
function closeMenu(restore=false){
  if(!openMenu)return;
  const trigger=$(menus[openMenu]);
  $(openMenu).hidden=true;
  trigger.setAttribute('aria-expanded',false);
  openMenu=null;
  if(restore)trigger.focus({preventScroll:true});
}
const tools=$('tools'),tip=$('toolTip');
function positionToolMenus(){
  if(openMenu==='depthMenu')placeToolPopup($('depth'),$('depthMenu'));
  if(!$('options').hidden)placeToolPopup($('settings'),$('options'));
}
function hideTip(){tip.hidden=true}
for(const button of tools.querySelectorAll('button')){
  const hint=()=>{
    if(button.getAttribute('aria-expanded')==='true'||!$('boardMenu').hidden||openMenu||!$('options').hidden)return;
    tip.textContent=button.dataset.tip||button.getAttribute('aria-label');
    if(button.dataset.key){
      const key=document.createElement('kbd');
      key.textContent=button.dataset.key;
      tip.append(key);
    }
    tip.hidden=false;
    placeToolPopup(button,tip);
  };
  listen(button,'pointerenter',e=>{if(e.pointerType!=='touch')hint()});
  listen(button,'pointerleave',hideTip);
  listen(button,'focus',()=>{if(button.matches(':focus-visible'))hint()});
  listen(button,'blur',hideTip);
  listen(button,'click',hideTip);
}
listen(tools,'scroll',()=>{hideTip();positionToolMenus()});
listen(window,'blur',hideTip);
function toggleMenu(id){
  const active=openMenu===id;
  closeMenu();
  if(active)return;
  openMenu=id;
  $(menus[id]).setAttribute('aria-expanded','true');
  $(id).hidden=false;
  if(id==='depthMenu'){
    positionToolMenus();
    depthOptions[depth-1].focus({preventScroll:true});
  }else{
    $('categoryQuery').value='';
    searchCategories();
    // Keep the search field in place as the result count changes.
    const menu=$('categoryMenu');
    menu.style.height='auto';
    menu.style.height=menu.offsetHeight+'px';
    $('categoryQuery').focus({preventScroll:true});
  }
}
function pickDepth(n){
  if(n!==depth){
    depth=n;
    refresh(false);
  }
  closeMenu(true);
}
$('depth').onclick=()=>toggleMenu('depthMenu');
$('depth').onkeydown=e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();
  toggleMenu('depthMenu');
};
depthOptions.forEach((option,i)=>option.onclick=()=>pickDepth(i+1));
$('depthMenu').onkeydown=e=>{
  const index=depthOptions.indexOf(document.activeElement);
  const next={ArrowDown:(index+1)%3,ArrowUp:(index+2)%3,Home:0,End:2}[e.key];
  if(next===undefined)return;
  e.preventDefault();
  depthOptions[next].focus({preventScroll:true});
};
$('categoryButton').onclick=()=>toggleMenu('categoryMenu');
$('clearFilter').onclick=()=>{filterCategory(-1);$('categoryButton').focus()};
function searchCategories(){
  const q=$('categoryQuery').value.trim().toLocaleLowerCase('ru');
  for(const {row,key} of categoryRows)row.hidden=!key.includes(q);
  $('categoryList').scrollTop=0;
  $('checkAll').textContent=q?'Select matches':'Select all';
  $('uncheckAll').textContent=q?'Clear matches':'Clear all';
  updateBulkActions();
}
function foundTypes(){
  return all.filter(i=>!categoryRows[i].row.hidden);
}
function updateBulkActions(){
  const found=foundTypes();
  $('noCategories').hidden=!!found.length;
  $('checkAll').disabled=found.every(i=>selected.includes(i));
  $('uncheckAll').disabled=!found.some(i=>selected.includes(i))||
    (center===null&&selected.every(i=>found.includes(i)));
}
function setFoundTypes(show){
  const found=new Set(foundTypes());
  selected=all.filter(i=>found.has(i)?show:selected.includes(i));
  if(selected.length===all.length)grouped=false;
  refresh(false);
}
$('categoryQuery').oninput=searchCategories;
$('categoryQuery').onkeydown=e=>{
  const first=categoryRows.find(({row,toggle})=>!row.hidden&&!toggle.disabled);
  if(!first)return;
  if(e.key==='ArrowDown'){e.preventDefault();first.toggle.focus()}
  if(e.key==='Enter'){e.preventDefault();first.toggle.click()}
};
$('checkAll').onclick=()=>setFoundTypes(true);
$('uncheckAll').onclick=()=>setFoundTypes(false);
function dismissMenu(e){
  if(openMenu&&!$(openMenu).contains(e.target)&&!$(menus[openMenu]).contains(e.target))closeMenu();
}
listen(document,'pointerdown',dismissMenu);
listen(document,'focusin',dismissMenu);
function filterCategory(t,only=false){
  if(t<0)selected=all;
  else if(only)selected=[t];
  else selected=all.filter(k=>k===t?!selected.includes(k):selected.includes(k));
  if(!selected.length&&center===null)selected=[t];
  if(selected.length===all.length)grouped=false;
  refresh(false);
}
function updateFilters(){
  $('categoryCount').textContent=selected.length+' / '+all.length;
  $('clearFilter').hidden=selected.length===all.length;
  categoryRows.forEach(({toggle},i)=>{
    const active=selected.includes(i);
    toggle.setAttribute('aria-checked',active);
    toggle.disabled=center===null&&active&&selected.length===1;
  });
  updateBulkActions();
  depthOptions.forEach((el,i)=>el.setAttribute('aria-selected',depth===i+1));
  $('depthValue').textContent=depth;
  $('depthHint').textContent=depthOptions[depth-1].textContent;
  $('depth').dataset.tip='Graph depth · '+$('depthHint').textContent;
}
function mode(view){
  setWiki(false);
  grouped=empty||view==='categories';
  center=view==='object'?focusId:null;
  if(grouped||!selected.length)selected=all;
  trail=[];expanded=false;
  refresh();
}
$('network').onclick=()=>mode('object');
$('clusters').onclick=()=>mode('categories');
$('overview').onclick=()=>mode('world');
$('toggleMinor').onclick=()=>{expanded=!expanded;refresh(false)};
$('returnNode').onclick=()=>{if(trail.length)goBack();else mode('object')};
function plural(n,one,many){return n+' '+(n===1?one:many)}
const pressed=(id,value)=>$(id).setAttribute('aria-pressed',value);
function inspect(i){
  const keep=visible.includes(i)&&!aggregate;
  if(!keep){
    trail=[];grouped=false;
  }else if(center!==i){
    const prior=trail.findIndex(step=>step.id===i);
    if(prior>=0){goBack(prior,i);return}
    trail.push({id:center,expanded,visible,edges,focus:focusId,zoom,dx,dy,depth});
  }
  center=focusId=i;expanded=false;
  refresh(!keep);
}
function goBack(position=trail.length-1,requested){
  const step=trail[position];
  if(!step)return;
  trail.length=position;
  // A link targets the clicked entity. Back restores the previous inspector selection.
  center=step.id;focusId=requested??step.focus;expanded=step.expanded;
  if(center===null&&!selected.length)selected=all;
  depth=step.depth;
  zoom=step.zoom;dx=step.dx;dy=step.dy;
  transform(false);refresh(false);
}
function overview(){
  center=null;trail=[];expanded=false;
  if(!selected.length)selected=all;
  refresh();
}

// Breadth-first traversal from the selected object. Include links among neighbors.
function neighborhood(){
  const threshold=+display.weight;
  const previous=trail.at(-1);
  const near=eligibleLinks.filter(([a,b])=>a===center||b===center);
  const primary=near.filter(edge=>(edge[3]??1)>=threshold||
    (previous?.id!=null&&previous.edges.includes(edge)));
  const reveal=expanded||!primary.length;
  minorCount=primary.length?near.length-primary.length:0;
  const direct=new Set(reveal?near:primary);
  const allowed=eligibleLinks.filter(edge=>edge[0]===center||edge[1]===center?
    direct.has(edge):(edge[3]??1)>=threshold);
  levels.set(center,0);
  for(let step=1;step<=depth;step++){
    for(const [a,b] of allowed){
      if(levels.get(a)===step-1&&!levels.has(b))levels.set(b,step);
      if(levels.get(b)===step-1&&!levels.has(a))levels.set(a,step);
    }
  }
  visible=[...levels.keys()];
  edges=allowed.filter(([a,b])=>levels.has(a)&&levels.has(b));
  if(!previous||previous.id===null)return;
  const visited=new Set(trail.map(step=>step.id));
  visible=[...new Set([...visible,...previous.visible.filter(i=>selected.includes(typeOf(i)))])];
  past=new Set(visible.filter(i=>i!==center&&(visited.has(i)||!levels.has(i))));
  const previousEdges=previous.edges.filter(edge=>eligibleLinks.includes(edge)&&
    (past.has(edge[0])||past.has(edge[1]))&&edge[0]!==center&&edge[1]!==center);
  edges=[...new Set([...edges,...previousEdges])];
}
function refresh(reset=true){
  board.close();
  hover=null;groupHover=-1;past=new Set();levels=new Map();minorCount=0;
  // Keep the focus visible even when its category is hidden.
  const eligible=i=>i===center||selected.includes(typeOf(i))||(restoring&&saved.focus===entityId(i));
  visible=ids.filter(eligible);
  eligibleLinks=links.filter(([a,b])=>eligible(a)&&eligible(b)&&
    (display.bridges||typeOf(a)===typeOf(b)));
  edges=eligibleLinks;
  const local=center!==null;
  aggregate=grouped&&!local&&selected.length===all.length;
  split=grouped&&!local&&selected.length>1&&!aggregate;
  if(local){
    neighborhood();
    // Keep the current neighborhood while authoring, including unlinked new entities.
    if(restoring&&restored){
      visible=[...new Set([...visible,...surviving(restored.visible).filter(eligible),focusId])];
      const shown=new Set(visible);
      edges=eligibleLinks.filter(edge=>shown.has(edge[0])&&shown.has(edge[1])&&
        (edges.includes(edge)||edge[3]>=+display.weight));
    }
  }
  if(!empty&&!visible.includes(focusId))focusId=center??visible[0];
  viewport.closest('.stage').classList.toggle('aggregate',aggregate);
  $('nodeActions').hidden=aggregate;
  if(aggregate)panel(false);
  updateFilters();
  pressed('network',!wiki);
  pressed('clusters',aggregate);
  pressed('overview',!grouped&&!local);
  pressed('wikiMode',wiki);
  $('depth').hidden=!local;
  $('returnNode').hidden=local&&!trail.length;
  $('returnNode').dataset.key=trail.length?'Esc':'';
  if(!empty)$('returnNode').dataset.tip=trail.length?'Previous step':'Back to object “'+w.objects[focusId].name+'”';
  $('toggleMinor').hidden=!minorCount;
  pressed('toggleMinor',expanded);
  $('toggleMinor').setAttribute('aria-label',expanded?'Hide weak links':'Show '+plural(minorCount,'weak link','weak links'));
  $('scene').classList.toggle('split',split);
  $('scene').classList.toggle('local',local);
  $('scene').classList.toggle('detail',!local&&!split&&visible.length<=24);
  points.forEach((el,i)=>el.hidden=aggregate||!visible.includes(i));
  $('groupCounts').hidden=!aggregate;
  headings.forEach((el,t)=>{
    el.hidden=!aggregate&&(!split||!selected.includes(t));
    if(!aggregate){
      el.classList.remove('cluster');
      el.style.width='';el.style.height='';
      el.innerHTML=icon('grip-vertical')+categories[t][0]+'<span>'+nodes.filter(n=>n[1]===t).length+'</span>';
    }
  });
  // The existing coordinates still describe the previous view until arrange runs.
  if(reset){resetView(false);$('undoLayout').hidden=!pins.size}
  if(!$('drawer').hidden)panel(true);
  arrange(!reset);
}

function stopSimulation(){
  simulation?.stop();
  viewport.classList.remove('moving');
}

// Particles use simulation coordinates. Zoom, camera position and panel size
// do not change topology or restart the layout.
function arrange(keep=false){
  stopSimulation();
  const w=viewport.clientWidth,h=viewport.clientHeight;
  if(wiki||!w||!h)return;
  const prior=keep&&base?.aggregate===aggregate?base:null;
  const list=aggregate?groupIds:visible;
  const springs=aggregate?pairs.map(({a,b,n})=>({source:a,target:b,weight:n})):
    edges.map(([source,target,,weight=1])=>({source,target,weight}));
  const degree=new Map(list.map(i=>[i,0]));
  for(const {source,target} of springs){
    degree.set(source,degree.get(source)+1);
    degree.set(target,degree.get(target)+1);
  }
  const particles=list.map(id=>{
    const old=prior?.byId.get(id);
    const existing=springs.find(s=>s.source===id&&prior?.byId.has(s.target)||s.target===id&&prior?.byId.has(s.source));
    const parent=existing&&prior.byId.get(existing.source===id?existing.target:existing.source);
    const angle=id*2.39996;
    let x,y;
    if(old){x=old.x;y=old.y}
    else if(parent){x=parent.x+Math.cos(angle)*26;y=parent.y+Math.sin(angle)*26}
    else{
      const seed=nodes[aggregate?mainIds[id]:id]??[null,null,600+Math.sin(id)*400,325+Math.cos(id)*210];
      x=(seed[2]-600)*.58;y=(seed[3]-325)*.58;
    }
    const n=degree.get(id);
    const core=center===id,neighbor=levels.get(id)===1;
    const radius=aggregate?32:core?30:detailed(id)?
      Math.min(24,10+Math.sqrt(n)*2.7+(neighbor?3:0)):
      center===null&&!split&&list.length<=24?13:shapeOf(id)!=='circle'?9:Math.min(10,3.4+Math.sqrt(n)*1.45);
    const pin=pins.get(keyOf(id));
    return {id,x,y,radius,degree:n,cluster:aggregate?id:typeOf(id),...pin};
  });
  const byId=new Map(particles.map(p=>[p.id,p]));
  base={aggregate,particles,byId,coords:[],heads:[],w,h,
    k:prior?.k||1,cx:prior?.cx||0,cy:prior?.cy||0};
  if(!particles.length){render();return}
  const aspect=Math.max(.68,Math.min(2.15,w/h));
  const scale=aggregate?1.2:1;
  // Place nodes around the perimeter of dense category graphs.
  const angle=p=>2*Math.PI*(groups.length===5?[3,2,0,4,1][p.id]:p.id)/groups.length-.83;
  const anchor=particle=>selected.indexOf(particle.cluster)-(selected.length-1)/2;
  const alongX=w>=h;
  const separate=split?Math.min(340,820/selected.length):0;
  const linkForce=d3.forceLink(springs).id(p=>p.id)
    .distance(l=>{
      if(aggregate)return 282-l.weight*2;
      const focal=l.source.id===center||l.target.id===center;
      return focal?145:62+l.source.radius+l.target.radius;
    })
    .strength(l=>{
      if(aggregate)return .18;
      if(split&&l.source.cluster!==l.target.cluster)return .012;
      return l.weight===1?.14:.4;
    });
  simulation=d3.forceSimulation(particles).stop()
    .force('links',linkForce)
    .force('repel',d3.forceManyBody().strength(p=>aggregate?-1250:-155-p.degree*10))
    .force('x',d3.forceX(p=>aggregate?258*Math.cos(angle(p)):alongX?separate*anchor(p):0)
      .strength(p=>aggregate?.29:p.id===center?.26:split&&alongX?.24:.035/aspect))
    .force('y',d3.forceY(p=>aggregate?158*Math.sin(angle(p)):alongX?0:separate*anchor(p))
      .strength(p=>aggregate?.29:p.id===center?.26:split&&!alongX?.24:.044*aspect))
    .force('clearance',clearArrows(particles,springs))
    .force('collision',d3.forceCollide(p=>p.radius+9*scale).iterations(3))
    .velocityDecay(.45).alphaDecay(.042).alphaMin(.003)
    .on('tick',()=>{
      if(!drag&&!pins.size&&zoom===1&&!dx&&!dy)fitSimulation(.085);
      render(true);
    }).on('end',()=>viewport.classList.remove('moving'));
  // Draft remounts keep the board in place. The next drag still uses live forces.
  if(restoring&&restored){
    for(const p of particles)if(p.fx!=null){p.x=p.fx;p.y=p.fy}
  }else if(!prior){
    simulation.tick(100);
    fitSimulation();
  }else{
    simulation.alpha(.43);
    if(reduceMotion.matches){simulation.tick(120);if(!pins.size)fitSimulation()}
    else{viewport.classList.add('moving');simulation.restart()}
  }
  render();
}
// Keep intermediate nodes away from arrows near the selected object.
function clearArrows(particles,springs){
  if(center===null)return ()=>{};
  const focus=springs.filter(s=>s.source.id===center||s.target.id===center);
  return alpha=>{
    for(const {source:a,target:b} of focus){
      const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y)||1;
      for(const p of particles){
        if(p===a||p===b)continue;
        const along=((p.x-a.x)*x+(p.y-a.y)*y)/d;
        if(along<=0||along>=d)continue;
        const gap=((p.y-a.y)*x-(p.x-a.x)*y)/d;
        const push=(p.radius+13-Math.abs(gap))*.48*Math.sqrt(alpha);
        if(push<=0)continue;
        const displacement=push*Math.sign(gap||1);
        p.vx-=displacement*y/d;p.vy+=displacement*x/d;
      }
    }
  };
}
function fitSimulation(blend=1){
  if(!base?.particles.length)return;
  const {w,h,particles}=base;
  const x=particles.map(p=>p.x),y=particles.map(p=>p.y);
  const x0=Math.min(...x),x1=Math.max(...x),y0=Math.min(...y),y1=Math.max(...y);
  const spanW=Math.max(165,w-(w<740?110:222)),spanH=Math.max(120,h-(w<740?302:262));
  const k=Math.min(aggregate?2.3:2,spanW/(x1-x0+65),spanH/(y1-y0+78));
  base.k+=(k-base.k)*blend;
  base.cx+=((x0+x1)/2-base.cx)*blend;
  base.cy+=((y0+y1)/2-base.cy)*blend;
}
function project(){
  const {particles,w,h,cx,cy,k,coords}=base;
  const scale=Math.max(.57,Math.min(1.34,k**.57,Math.min(w,h)/660));
  base.radius=32*scale;
  const offsetX=originX(w),offsetY=originY(h);
  for(const p of particles){
    const r=aggregate?base.radius:Math.max(4,p.radius*scale);
    coords[p.id]=[offsetX+(p.x-cx)*k,offsetY+(p.y-cy)*k,r];
  }
  base.heads=split?selected.map(t=>{
    const part=particles.filter(p=>p.cluster===t);
    const x=part.reduce((sum,p)=>sum+coords[p.id][0],0)/part.length;
    const y=Math.min(...part.map(p=>coords[p.id][1]-coords[p.id][2]))-24;
    return [t,x,y];
  }):[];
}
function onResize(){
  hideTip();
  positionToolMenus();
  if(wiki)return;
  if(!base)return arrange();
  const w=viewport.clientWidth,h=viewport.clientHeight;
  if(base.w===w&&base.h===h)return;
  base.w=w;base.h=h;fitSimulation();render();
}

function render(tick=false){
  if(wiki||!base)return;
  project();
  if(aggregate){hint.hidden=true;drawCategories();return}
  const {coords}=base;
  const resize=base.nodeSize!==base.radius;
  base.nodeSize=base.radius;
  for(const [type,x,y] of base.heads){
    const el=headings[type];
    el.style.left=x+'px';el.style.top=y+'px';
  }
  for(const i of visible){
    const [x,y,r]=coords[i],el=points[i];
    el.style.translate=x+'px '+y+'px';
    if(resize)el.style.width=el.style.height=r*2+'px';
  }
  // Only view changes can alter the set of names or their measured size.
  if(!tick){
    const neighbors=new Set();
    for(const [a,b] of edges){
      if(a===focusId)neighbors.add(b);
      if(b===focusId)neighbors.add(a);
    }
    for(const i of visible){
      const el=points[i];
      el.classList.toggle('main',i===focusId);
      el.classList.toggle('near',i!==focusId&&neighbors.has(i));
      el.classList.toggle('past',past.has(i));
      el.classList.toggle('prior',past.has(i)&&trail.some(step=>step.id===i));
      el.classList.toggle('glyph',!!w.objects[i].symbol||(!detailed(i)&&i===focusId));
    }
    base.names=visible.map(i=>{
      const badge=badges[i];
      return {i,badge,hw:badge.offsetWidth/2,hh:badge.offsetHeight/2};
    }).filter(({hw})=>hw).sort((a,b)=>Number(b.i===focusId)-Number(a.i===focusId));
    base.headingWidths=base.heads.map(([type])=>headings[type].offsetWidth/2);
  }
  base.occupied=placeNames();
  paintLinks();
}

function free(occupied,x,y,hw,hh){
  return !occupied.some(([a,b,rx,ry])=>Math.abs(a-x)<rx+hw&&Math.abs(b-y)<ry+hh);
}

// Keep a hidden caption inside the viewport, independent of the camera's zoom.
function positionHint(){
  // Focus, collision handling and responsive rules can each hide or reveal a name.
  const name=hover!==null&&!drag&&!aggregate?getComputedStyle(badges[hover]):null;
  hint.hidden=!name||(name.display!=='none'&&name.visibility==='visible');
  if(hint.hidden)return;
  const {w:width,h:height,coords}=base;
  const [x,y,r]=coords[hover];
  const cx=width/2+dx+(x-width/2)*zoom,cy=height/2+dy+(y-height/2)*zoom;
  if(hint.textContent!==w.objects[hover].name)hint.textContent=w.objects[hover].name;
  const hw=hint.offsetWidth/2,hh=hint.offsetHeight;
  const gap=r*zoom+8;
  const top=cy-gap-hh>=4?cy-gap-hh:cy+gap;
  hint.style.left=Math.max(4,Math.min(width-hw*2-4,cx-hw))+'px';
  hint.style.top=Math.max(4,Math.min(height-hh-4,top))+'px';
}

// Rebuild the SVG only when the displayed links or their emphasis change.
function prepareLinks(){
  const focus=hover??focusId,local=center!==null;
  const lit=new Set([focus]),segments=[];
  const normal=document.createDocumentFragment(),highlight=document.createDocumentFragment();
  const svg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
  const incident=hover===null?[]:eligibleLinks.filter(edge=>
    (edge[0]===hover||edge[1]===hover)&&base.coords[edge[0]]&&base.coords[edge[1]]&&!edges.includes(edge));
  const minimum=+display.weight;
  for(const [a,b,relation,weight=1,ownership] of edges.concat(incident)){
    const active=a===focus||b===focus,primary=a===focusId||b===focusId;
    if(!local&&weight<minimum&&!active&&!primary)continue;
    const neighbor=a===focus?b:a;
    if(active)lit.add(neighbor);
    const bridge=split&&typeOf(a)!==typeOf(b),old=past.has(a)||past.has(b);
    const color=active?(old&&hover===null?'#b0b7c4':tint(neighbor)):old?'#848c99':'#a6b2c7';
    const opacity=active?.92:hover!==null?.12:old?.24:bridge?.3:.47;
    const width=active?1.1+weight*.15:.65+weight*.12;
    const layer=active?highlight:normal,line=svg('line');
    if(ownership)line.dataset.owner='true';
    line.setAttribute('stroke',color);
    line.setAttribute('stroke-width',width);
    line.setAttribute('opacity',opacity);
    layer.append(line);
    const arrow=active||primary?svg('path'):null;
    if(arrow){
      arrow.setAttribute('d','M1 0L-6 -3.7L-5 0L-6 3.7Z');
      arrow.setAttribute('fill',color);
      arrow.setAttribute('opacity',opacity);
      layer.append(arrow);
    }
    segments.push({a,b,line,arrow,primary,color,label:!relation&&!local?null:ownership?'owns':(relation||'link')+' · '+weight});
  }
  for(const i of visible)points[i].classList.toggle('faint',hover!==null&&!lit.has(i));
  const labels=svg('g');
  $('edges').replaceChildren(normal,highlight,labels);
  base.links={focusId,hover,segments,labels};
  const counter=plural(visible.length,'node','nodes')+'<i></i>'+plural(segments.length,'link','links');
  if($('counts').innerHTML!==counter)$('counts').innerHTML=counter;
}

// Intersect the straight link with the painted outline, keeping the hit target stable.
function outline(i,r,cx,cy){
  const x=Math.abs(cx),y=Math.abs(cy);
  switch(shapeOf(i)){
    case 'square':return Math.min(r/Math.max(x,y),r*1.31);
    case 'diamond':return r/(x+y);
    case 'hexagon':return r/Math.max(y,x+y/2);
    default:return r;
  }
}
// Hover only repaints connections and emphasis. Node positions and captions belong to the selection.
function paintLinks(){
  if(wiki||aggregate||!base)return;
  positionHint();
  if(!base.links||base.links.hover!==hover||base.links.focusId!==focusId)prepareLinks();
  const {w:boardWidth,coords,links:{segments,labels}}=base;
  const local=center!==null,verbs=display.verbs&&boardWidth>=530;
  const descriptions=[],extra=[];
  for(const {a,b,line,arrow,primary,label,color} of segments){
    const [x,y,ra]=coords[a],[u,v,rb]=coords[b];
    const dist=Math.hypot(u-x,v-y);
    const cx=(u-x)/(dist||1),cy=(v-y)/(dist||1);
    const r=outline(a,ra,cx,cy),t=outline(b,rb,cx,cy);
    const overlap=dist<r+t+3;
    if(overlap||line.style.display){
      line.style.display=overlap?'none':'';
      if(arrow)arrow.style.display=line.style.display;
      if(overlap)continue;
    }
    const gap=arrow?9:1;
    const startX=x+r*cx,startY=y+r*cy;
    const X=u-(t+gap)*cx,Y=v-(t+gap)*cy;
    line.x1.baseVal.value=startX;
    line.y1.baseVal.value=startY;
    line.x2.baseVal.value=X;
    line.y2.baseVal.value=Y;
    if(!arrow)continue;
    const angle=Math.atan2(v-y,u-x);
    arrow.setAttribute('transform','translate('+X+' '+Y+') rotate('+(angle*180/Math.PI)+') scale(1.2)');
    if(verbs&&label&&dist-r-t>36)(primary?descriptions:extra).push([startX,startY,X,Y,label,color]);
  }
  // Give selected actions first choice. Hover may add labels only in the remaining space.
  const occupied=base.occupied.slice();
  let text='';
  for(const [x,y,u,v,label,color] of descriptions.concat(extra)){
    const half=label.length*(local?3.52:3.25)+4;
    const places=[[.5,0],[.38,0],[.62,0],[.28,0],[.72,0]];
    if(local)places.push([.5,-11],[.5,11]);
    for(const [portion,lift] of places){
      const mx=x+(u-x)*portion,my=y+(v-y)*portion+lift;
      if(!free(occupied,mx,my,half,10)||mx<half||mx>boardWidth-half)continue;
      occupied.push([mx,my,half,10]);
      text+='<text x="'+mx+'" y="'+(my+4)+'" fill="'+color+'">'+label+'</text>';
      break;
    }
  }
  if(text||labels.firstChild)labels.innerHTML=text;
}

function placeNames(){
  const {w,coords}=base;
  const occupied=visible.map(i=>{
    const [x,y,r]=coords[i];
    return [x,y,r+4,r+4];
  });
  base.heads.forEach(([,x,y],i)=>occupied.push([x,y,base.headingWidths[i],14]));
  for(const {i,badge,hw,hh} of base.names){
    const [x,y,r]=coords[i],gap=i===focusId?10:7;
    const v=r+gap+hh,u=r+gap+hw;
    const opts=[[0,v],[0,-v],[u,0],[-u,0],[u*.8,v*.9],[-u*.8,v*.9],[u*.8,-v*.9],[-u*.8,-v*.9],[-u,v*.6],[u,v*.6],[-u,-v*.6],[u,-v*.6]];
    const choice=opts.find(([sx,sy])=>x+sx>=hw&&x+sx<=w-hw&&free(occupied,x+sx,y+sy,hw,hh));
    const [sx,sy]=choice||opts[0];
    badge.style.visibility=choice||i===focusId?'visible':'hidden';
    badge.style.transform='translate(calc(-50% + '+sx+'px),calc(-50% + '+sy+'px))';
    if(choice||i===focusId)occupied.push([x+sx,y+sy,hw,hh]);
  }
  return occupied;
}

// One edge per pair of categories. Count source records in both directions.
const pairs=[],pairCounts=new Map();
for(const [u,v] of links){
  const a=Math.min(groupOf(u),groupOf(v)),b=Math.max(groupOf(u),groupOf(v));
  if(a===b)continue;
  const key=a*groups.length+b;
  pairCounts.set(key,(pairCounts.get(key)??0)+1);
}
for(const [key,n] of pairCounts){
  const a=Math.floor(key/groups.length),b=key%groups.length;
  const label=document.createElement('button');
  label.className='edge-count';
  label.innerText=n;
  label.title=groups[a].name+' ↔ '+groups[b].name+' · '+plural(n,'link','links');
  label.setAttribute('aria-label',label.title);
  label.onclick=()=>{
    selected=[...new Set([a,b].map(t=>groupIndex.get(Lore.ancestry(w,groups[t].id)[0])))];
    grouped=selected.length>1;refresh();
  };
  $('groupCounts').append(label);
  pairs.push({a,b,n,label});
}
function drawCategories(){
  const r=base.radius;
  const boxes=[];
  const coords=headings.map((el,t)=>{
    const [x,y]=base.coords[t];
    if(!el.classList.contains('cluster')){
      el.classList.add('cluster');
      const n=ids.filter(i=>groupOf(i)===t).length;
      el.innerHTML=icon('layers-intersect-2')+
        '<span>'+categories[t][0]+' <small>'+n+'</small></span>';
    }
    el.hidden=false;
    Object.assign(el.style,{left:x+'px',top:y+'px','width':2*r+'px','height':2*r+'px'});
    boxes.push([x,y+r*.3,Math.max(r,58),r+18]);
    return [x,y];
  });
  $('groupCounts').hidden=false;
  for(const {a,b,label} of pairs){
    const [x,y]=coords[a],[u,v]=coords[b];
    let best=Infinity,bx,by;
    for(const f of [.5,.36,.64,.28,.72,.43,.57]){
      const px=x+f*(u-x),py=y+f*(v-y);
      let penalty=Math.abs(f-.5)*10;
      for(const [xx,yy,rw,rh] of boxes)if(Math.abs(px-xx)<rw+20&&Math.abs(py-yy)<rh+14)penalty+=100;
      for(const other of pairs){
        if(a===other.a&&b===other.b)continue;
        const [x1,y1]=coords[other.a],[x2,y2]=coords[other.b];
        const gap=Math.abs((px-x1)*(y2-y1)-(py-y1)*(x2-x1))/(Math.hypot(y2-y1,x2-x1)||1);
        if(gap<22)penalty+=15;
      }
      if(penalty<best){best=penalty;bx=px;by=py}
    }
    boxes.push([bx,by,18,13]);
    Object.assign(label.style,{left:bx+'px',top:by+'px'});
  }
  paintCategoryLinks();
  const total=pairs.reduce((n,edge)=>n+edge.n,0);
  $('counts').innerHTML=plural(groups.length,'category','categories')+'<i></i>'+plural(total,'link','links')+' between categories';
}
function paintCategoryLinks(){
  const {coords}=base,focus=groupHover;
  let lines='';
  for(const {a,b,n,label} of pairs){
    const [x,y]=coords[a],[u,v]=coords[b],hit=focus===a||focus===b;
    const color=hit?categories[focus][2]:'#8793a8';
    const opacity=focus<0?.66:hit?1:.16;
    lines+='<line x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'" stroke="'+color+'" stroke-width="'+(.7+n*.047+(hit?.65:0))+'" opacity="'+opacity+'"/>';
    Object.assign(label.style,{opacity:focus<0||hit?1:.34,color:hit?color:''});
  }
  $('edges').innerHTML=lines;
}
function thumbnail(i){
  return picture(i)||'<span class="mark" style="--tint:'+tint(i)+'"></span>';
}
const inspector=panels?.inspector??studio?.mountInspector?.($('inspector'));
let unmountApi,unmountEditor;
let dictionary=panels?.dictionary;
if(inspector&&!panels){
  $('close').remove();
  $('drawer').classList.add('li-ready');
}
const containers=new Set(w.objects.map(o=>o.parent));
function target(id){
  const i=index.get(id),o=w.objects[i];
  const group=groups[groupOf(i)];
  return {id,name:o.name,category:group.single,color:group.color,parent:o.parent,
    container:containers.has(id),portrait:art(i)<24?art(i):undefined,symbol:o.symbol||symbols[art(i)],image:imageUrl(o.image)};
}
function richText(text){
  return (text||'').split(/(\[\[[\p{L}\d_-]+\]\])/gu).map((part,i)=>{
    if(i%2===0)return part;
    const id=part.slice(2,-2);
    return index.has(id)?target(id):part;
  }).filter(Boolean);
}
function columnsFor(id){
  return bindColumns(studio,w,id,key=>choose(index.get(key),true));
}
function inspectorData(i){
  const o=w.objects[i],parents=[];
  for(let parent=o.parent;parent;parent=w.objects[index.get(parent)].parent)parents.unshift(target(parent));
  const fields=articleFields(o).flatMap(f=>{
    const raw=Lore.get(w,o,f);
    if(raw==='')return [];
    const kind={'ссылка':'reference','да/нет':'boolean','вариант':'choice','число':'number'}[f.type]||'text';
    const value=kind==='reference'?target(raw):(kind==='boolean'?booleanLabel(raw):raw)+
      (f.unit?' '+f.unit:'')+(f.max?' of '+f.max:'');
    return [{key:f.key,name:f.name,kind,value}];
  });
  const outgoing=[],incoming=[],shown=new Set(edges);
  w.links.forEach(({from,to,verb,weight},n)=>{
    if(from!==o.id&&to!==o.id)return;
    const out=from===o.id;
    (out?outgoing:incoming).push({target:target(out?to:from),verb,weight:+weight,visible:shown.has(links[n])});
  });
  for(const rows of [outgoing,incoming])rows.sort((a,b)=>Number(b.visible)-Number(a.visible));
  const columns=columnsFor(o.id),api=apiFor(o.id);
  const displayed=new Set(columns?.rows.map(row=>row.id));
  for(const method of api?.methods||[])displayed.add(method.id);
  return {columns,api,entity:target(o.id),tags:Lore.tags(o.tags),description:richText(o.description),
    history:richText(o.history),parents,fields,outgoing,incoming,
    children:w.objects.filter(child=>child.parent===o.id&&!displayed.has(child.id)).map(child=>target(child.id)),
    quests:questsFor(o).map(({id,name})=>({id,name})),
    onEdit:()=>editObject(i),onAppearance:()=>editAppearance(i),onWiki:()=>setWiki(true),onClose:dismissInspector,
    onSelect:id=>choose(index.get(id),true),onTag:t=>graph.tag(t),onQuest:id=>showGame('quests',id)};
}
function dismissInspector(){
  panel(false);
  $('details').focus({preventScroll:true});
}
function panel(open){
  if(empty)open=false;
  $('details').setAttribute('aria-expanded',open);
  $('drawer').hidden=!open;
  if(!open)return;
  if(inspector){
    inspector.render(inspectorData(focusId));
    return;
  }
  const [title,type]=nodes[focusId], [description,fields=[],history]=facts[focusId]||[];
  const related=links.filter(([a,b])=>a===focusId||b===focusId)
    .sort((a,b)=>Number(edges.includes(b))-Number(edges.includes(a)));
  const rows=related.map(edge=>{
    const [a,b,label,weight=1,ownership]=edge;
    const i=a===focusId?b:a;
    const info=label?(a===focusId?'→ ':'← ')+label:categories[nodes[i][1]][1];
    return '<button class="linked" data-index="'+i+'">'+thumbnail(i)+'<span>'+nodes[i][0]+'<small>'+info+(edges.includes(edge)?'':' · off graph')+'</small></span>'+(ownership?'':'<small class="weight">Weight '+weight+'</small>')+'</button>';
  }).join('');
  $('inspector').style.setProperty('--accent',tint(focusId));
  $('inspector').innerHTML=portrait(focusId)+'<small class="category">'+esc(Lore.byId(w.groups,w.objects[focusId].group).single)+'</small><h2>'+title+'</h2>'+actions(focusId)+
    (description?'<p>'+description+'</p>':'')+
    fields.map(([k,v])=>'<div class="field"><span>'+k+'</span>'+v+'</div>').join('')+
    '<h3>All links · '+related.length+'</h3>'+rows+(history?'<h3>History</h3><p>'+history+'</p>':'');
  $('drawer').scrollTop=0;
}

function choose(i,locate=false){
  hover=null;
  $('matches').hidden=true;
  $('query').value='';
  if(wiki){readArticle(i);return}
  if(i!==center||locate){
    inspect(i);
  }else{
    focusId=i;
    expanded=true;
    refresh(false);
    panel(true);
  }
}
// A cell's blur commits synchronously and rebuilds the graph and Wiki tree.
// Let the click (after drag detection) finish first, then follow the same ID
// in the current graph. Cancelling a drag must not navigate to that node.
listen(document,'mousedown',e=>{
  if(e.button===0&&e.target.closest('#viewport .node,#tree [data-index]')&&
    document.activeElement.matches('.li-columns input[data-draft]'))e.preventDefault();
});
function visit(i){
  if(!document.activeElement.matches('.li-columns input[data-draft]'))return wiki?readArticle(i):choose(i);
  const id=entityId(i);
  if(flushColumns())graph.visit(id);
}
points.forEach((el,i)=>{
  el.onclick=e=>{if(!e.detail||(!moved&&!hand&&!space&&e.button===0))visit(i)};
  el.onfocus=el.onblur=()=>{if(hover===i)positionHint()};
  el.onpointerenter=e=>{if(e.pointerType==='mouse'&&!e.buttons&&!hand&&!space){hover=i;paintLinks()}};
  el.onpointerleave=()=>{if(!drag&&hover!==null){hover=null;paintLinks()}};
});
$('inspector').onclick=e=>{
  const row=e.target.closest('[data-index]');
  if(row)choose(+row.dataset.index,true);
};
if(!inspector)$('close').onclick=()=>panel(false);
$('details').onclick=()=>panel($('drawer').hidden);
function local(){
  if(center===null)inspect(focusId);
  else overview();
}
function selectTool(pan){
  hand=pan;
  pressed('hand',hand||space);pressed('select',!hand&&!space);
  viewport.classList.toggle('hand',hand||space);
}
$('select').onclick=()=>selectTool(false);
$('hand').onclick=()=>selectTool(true);
$('names').onclick=()=>{pressed('names',!$('scene').classList.toggle('no-names'));render()};
function options(open){
  const popup=$('options');
  popup.hidden=!open;
  $('settings').setAttribute('aria-expanded',open);
  if(open){
    hideTip();
    placeToolPopup($('settings'),popup);
    popup.querySelector('input')?.focus({preventScroll:true});
  }
}
function closeSettings(){
  options(false);
  $('settings').focus({preventScroll:true});
}
function updateDisplay(patch){
  Object.assign(display,patch);
  if('grid' in patch)viewport.classList.toggle('bare',!display.grid);
  if('verbs' in patch)render();
  if('weight' in patch)expanded=false;
  if('weight' in patch||'bridges' in patch)refresh(false);
}
$('settings').onclick=()=>options($('options').hidden);
const unmountSettings=studio?.mountGraphSettings?.($('options'),{
  initial:{...display},onChange:updateDisplay,onClose:closeSettings
});
if(!unmountSettings){
  // The standalone HTML preview can also run without a compiled bundle.
  for(const name of ['grid','bridges','verbs']){
    $(name).checked=display[name];
    $(name).onchange=()=>updateDisplay({[name]:$(name).checked});
  }
  $('weight').value=$('minimum').value=display.weight;
  $('weight').oninput=()=>updateDisplay({weight:$('minimum').value=$('weight').value});
}
function focusSearch(){
  if(matchMedia('(max-width:979px)').matches)panel(false);
  $('query').focus();
}
function search(){
  const q=$('query').value.trim().toLowerCase();
  const found=nodes.map(([name,type],i)=>({name,type,i})).filter(({i})=>{
    const o=w.objects[i],tags=Lore.tags(o.tags).map(t=>t.toLowerCase());
    const method=contracts.get(o.id);
    return q.startsWith('#')?tags.some(t=>t.startsWith(q.slice(1))):o.name.toLowerCase().includes(q)||tags.some(t=>t.includes(q))||
      method&&(method.httpMethod+' '+method.route).toLowerCase().includes(q);
  });
  $('matches').innerHTML=found.map(({name,type,i})=>'<button data-index="'+i+'">'+thumbnail(i)+name+'<small>'+categories[type][1]+'</small></button>').join('')||'<p>No matches</p>';
  $('matches').hidden=!q;
}
$('query').oninput=search;
$('query').onfocus=search;
$('matches').onclick=e=>{
  const result=e.target.closest('button');
  if(result)choose(+result.dataset.index,true);
};

listen(document,'focusin',e=>{
  if(!$('options').hidden&&!e.target.closest('#options,#settings'))options(false);
});
listen(document,'pointerdown',e=>{
  if(!e.target.closest('.search'))$('matches').hidden=true;
  if(!e.target.closest('#options,#settings'))options(false);
});
listen(document,'keydown',e=>{
  if(document.querySelector('dialog[open]')||!$('game').hidden||!$('projectMenu').hidden)return;
  if(e.defaultPrevented||e.target.closest('.lk-menu:not(#options)'))return;
  if(e.key!=='Escape'&&e.target.closest('.li-columns,#options'))return;
  if(openMenu){
    if(e.key==='Escape'){e.preventDefault();closeMenu(true)}
    return;
  }
  if(e.key==='Escape'){
    if(!$('matches').hidden)$('matches').hidden=true;
    else if(!$('options').hidden)closeSettings();
    else if(!tip.hidden&&!trail.length)hideTip();
    else if(!$('drawer').hidden)dismissInspector();
    else if(wiki)return;
    else if(trail.length)$('returnNode').click();
    else if(center!==null)local();
    else if(selected.length<all.length)filterCategory(-1);
    else selectTool(false);
  }
  if(e.key==='Enter'&&e.target===$('query')&&!$('matches').hidden)$('matches').querySelector('button')?.click();
  if((e.ctrlKey||e.metaKey)&&e.code==='KeyK'){e.preventDefault();focusSearch()}
  if(wiki||e.target.matches('input,select,textarea')||e.ctrlKey||e.metaKey||e.altKey||e.repeat)return;
  if(e.code==='Space'&&!e.target.closest('button:focus-visible')){e.preventDefault();space=true;selectTool(hand)}
  if(e.code==='KeyV')selectTool(false);
  if(e.code==='KeyH')selectTool(true);
  if(e.code==='KeyF'&&!aggregate)local();
  if(e.code==='KeyL'&&!aggregate)$('names').click();
});
function restoreTool(){space=false;selectTool(hand)}
listen(document,'keyup',e=>{if(e.code==='Space')restoreTool()});
listen(window,'blur',restoreTool);
function transform(repaint=true){
  if(repaint&&!hint.hidden)positionHint();
  $('scene').style.transform='translate('+dx+'px,'+dy+'px) scale('+zoom+')';
  $('scale').textContent=Math.round(zoom*100)+'%';
  viewport.style.backgroundSize=(22*zoom)+'px '+(22*zoom)+'px';
  viewport.style.backgroundPosition='calc(50% + '+dx+'px) calc(50% + '+dy+'px)';
  const scene=$('scene');
  if(scene.classList.contains('closeup')!==(zoom>1.48)){
    scene.classList.toggle('closeup',zoom>1.48);
    if(repaint&&base)render();
  }
}
function magnify(factor,x=0,y=0){
  const old=zoom;
  zoom=Math.max(.6,Math.min(3.5,zoom*factor));
  dx=x-(x-dx)*zoom/old;
  dy=y-(y-dy)*zoom/old;
  transform();
}
function resetView(repaint=true){zoom=1;dx=0;dy=0;transform(repaint)}

$('smaller').onclick=()=>magnify(1/1.2);
$('larger').onclick=()=>magnify(1.2);
$('scale').onclick=()=>resetView();
$('fit').onclick=()=>{resetView();fitSimulation();render()};
$('undoLayout').onclick=()=>{pins.clear();resetView();$('undoLayout').hidden=true;arrange()};

// Search in screen space so the gap includes the zoomed arrowhead and both node radii.
function freeSpot(x,y,category){
  const {w,h,cx,cy,k}=base;
  const radius=Math.max(4,base.radius*(category?1:13/32))*zoom;
  const obstacles=[];
  function add(u,v,r){
    obstacles.push([w/2+dx+(u-w/2)*zoom,h/2+dy+(v-h/2)*zoom,r*zoom]);
  }
  base.coords.forEach(([u,v,r])=>add(u,v,r));
  // A filtered neighborhood can hide earlier placements in the same graph.
  const shown=new Set(base.particles.map(p=>keyOf(p.id)));
  for(const [key,{fx,fy}] of pins){
    if(shown.has(key)||!key.startsWith(pinKey(category,'')))continue;
    add(originX(w)+(fx-cx)*k,originY(h)+(fy-cy)*k,radius/zoom);
  }
  let best=[w/2,h/2],clearance=-Infinity;
  const inset=radius+6;
  x=Math.max(inset,Math.min(w-inset,x));y=Math.max(inset,Math.min(h-inset,y));
  for(let distance=0;distance<Math.hypot(w,h);distance+=24){
    const count=distance?Math.ceil(distance/4):1;
    for(let i=0;i<count;i++){
      const angle=2*Math.PI*i/count;
      const u=x+distance*Math.cos(angle),v=y+distance*Math.sin(angle);
      if(u<inset||u>w-inset||v<inset||v>h-inset)continue;
      let gap=Infinity;
      for(const [a,b,r] of obstacles){
        gap=Math.min(gap,Math.hypot(a-u,b-v)-r-radius);
        if(gap<=clearance)break;
      }
      if(gap>Math.max(24,14*zoom))return [u,v];
      if(gap>clearance){best=[u,v];clearance=gap}
    }
  }
  return best;
}
// Invert both the CSS camera transform and simulation projection before opening a form.
function place(x,y,automatic=false,category=false){
  onResize();
  if(automatic)[x,y]=freeSpot(x,y,category);
  const {w,h,cx,cy,k}=base;
  const fx=cx+((x-w/2-dx)/zoom+w/2-originX(w))/k;
  const fy=cy+((y-h/2-dy)/zoom+h/2-originY(h))/k;
  return {fx,fy};
}
function layout(kind=aggregate?'category':'entity',id,location){
  const nextPins=new Map(pins);
  if(location)nextPins.set(pinKey(kind==='category',id),location);
  const {w,h,cx,cy,k}=base;
  const positions=new Map(base.particles.map(p=>[keyOf(p.id),{x:p.x,y:p.y}]));
  return {pins:nextPins,positions,responseCodes,w,h,cx,cy,k,zoom,dx,dy,focus:id,
    aggregate:kind==='category',center:kind==='category'||aggregate?null:entityId(center),
    scope:kind==='entity'&&!aggregate?{
      grouped,allSelected:selected.length===all.length,selected:selected.map(t=>roots[t].id),
      visible:visible.map(entityId),depth,expanded,
      trail:trail.map(step=>({...step,id:entityId(step.id),focus:entityId(step.focus),
        visible:step.visible.map(entityId),edges:new Set(step.edges.map(edgeKey))})),
      ...display,names:!$('scene').classList.contains('no-names')
    }:null};
}
const board=mountBoard({
  viewport,listen,objects:w.objects,groups,place,category,
  selected:()=>points[focusId],
  view(i){focusId=i;hover=null;render();panel(true)}
});
viewport.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||drag||e.target.closest('.edge-count'))return;
  const secondary=e.button===2;
  const source=secondary?(e.target.closest('.node,.heading')||viewport):null;
  const grab=e.button!==0||hand||space;
  const target=(!grab&&e.target.closest('.node,.heading'))||viewport;
  const id=points.indexOf(target),type=headings.indexOf(target);
  const entries=base.particles.filter(p=>id===p.id&&id>=0||type>=0&&type===p.cluster)
    .map(p=>({p,x:p.x,y:p.y}));
  moved=false;
  drag={id,target,entries,source,pointer:e.pointerId,x:e.clientX,y:e.clientY,dx,dy};
  target.setPointerCapture(e.pointerId);
});
viewport.addEventListener('pointermove',e=>{
  if(!drag||drag.pointer!==e.pointerId)return;
  const {id,target,entries,x,y}=drag;
  const mx=e.clientX-x,my=e.clientY-y;
  if(!moved&&Math.hypot(mx,my)<4)return;
  if(!moved&&entries.length){
    hover=id>=0?id:null;
    viewport.classList.add('moving');
    simulation.alpha(.32).alphaTarget(.34).restart();
    $('undoLayout').hidden=false;
    target.classList.add('held');
  }
  moved=true;
  if(!entries.length){dx=drag.dx+mx;dy=drag.dy+my;transform();return}
  // D3 projects the latest pointer coordinates once per animation frame.
  for(const entry of entries){
    const {p}=entry;
    p.x=p.fx=entry.x+mx/(zoom*base.k);
    p.y=p.fy=entry.y+my/(zoom*base.k);
  }
});
function release(e){
  if(!drag||drag.pointer!==e.pointerId)return;
  const {target,entries,source,x,y}=drag;
  target.classList.remove('held');
  drag=null;
  if(source&&e.type==='pointerup'&&!moved&&Math.hypot(e.clientX-x,e.clientY-y)<4){
    const rect=viewport.getBoundingClientRect();
    board.open(source,x-rect.left,y-rect.top);
  }
  if(!moved||!entries.length)return;
  hover=null;groupHover=-1;
  for(const {p} of entries){
    if(pins.has(keyOf(p.id)))pins.set(keyOf(p.id),{fx:p.fx,fy:p.fy});
    else{p.fx=null;p.fy=null}
  }
  simulation.alphaTarget(0).alpha(.26).restart();
  render();
}
viewport.addEventListener('pointerup',release);
viewport.addEventListener('lostpointercapture',release);
viewport.addEventListener('pointercancel',release);
listen(window,'blur',()=>{if(drag)release({pointerId:drag.pointer})});
viewport.addEventListener('wheel',e=>{
  e.preventDefault();
  if(drag)return;
  board.close(true);
  const b=viewport.getBoundingClientRect();
  magnify(Math.exp(-e.deltaY*.002),e.clientX-b.left-b.width/2,e.clientY-b.top-b.height/2);
},{passive:false});

// The article and details panel use the same object data.
const treeRows=new Map();
function addGroup(group,container){
  const box=document.createElement('details');
  const items=ids.filter(i=>w.objects[i].group===group.id);
  box.style.setProperty('--tint',group.color);
  box.innerHTML='<summary>'+icon('chevron-right')+'<i></i>'+esc(group.name)+'<small>'+w.objects.filter(o=>Lore.ancestry(w,o.group).includes(group.id)).length+'</small></summary>';
  container.append(box);treeRows.set(group.id,box);
  for(const sub of w.groups.filter(g=>g.parent===group.id))addGroup(sub,box);
  box.insertAdjacentHTML('beforeend',items.map(i=>'<button data-index="'+i+'">'+entityIcon(i)+nodes[i][0]+'</button>').join(''));
}
for(const root of w.groups.filter(g=>!g.parent))addGroup(root,$('tree'));
function setWiki(open,article){
  hideTip();
  board.close();
  wiki=open;
  $('wiki').hidden=!wiki;
  viewport.closest('.stage').classList.toggle('reading',wiki);
  pressed('wikiMode',wiki);
  if(!open){dictionary?.dispose();dictionary=null;unmountApi?.();unmountApi=null;return}
  stopSimulation();panel(false);options(false);
  pressed('network',false);pressed('clusters',false);
  // A restored article can belong to a category hidden on the graph.
  readArticle(index.get(article)??focusId);
}
$('wikiMode').onclick=()=>setWiki(true);
function showTree(open){
  $('tree').hidden=!open;
  $('toggleTree').setAttribute('aria-expanded',open);
}
$('toggleTree').onclick=()=>showTree($('tree').hidden);
function ref(i){return '<button data-index="'+i+'" style="--tint:'+tint(i)+'">'+nodes[i][0]+'</button>'}
function readArticle(i){
  focusId=i;
  const [title,type]=nodes[i],data=facts[i]||[],[description,fields=[],history]=data;
  const columns=columnsFor(w.objects[i].id),api=apiFor(w.objects[i].id);
  const displayed=new Set(columns?.rows.map(row=>row.id));
  for(const method of api?.methods||[])displayed.add(method.id);
  const related=links.filter(([a,b,,,owns])=>(a===i||b===i)&&!(owns&&a===i&&displayed.has(entityId(b))));
  const rows=related.map(([a,b,label,weight=1,ownership])=>{
    const verb=label?label:('link');
    return '<li>'+(a===i?title:ref(a))+'<span>'+verb+' →</span>'+(b===i?title:ref(b))+
      (ownership?'':'<small>Weight '+weight+'</small>')+'</li>';
  });
  const path=Lore.ancestry(w,w.objects[i].group);
  for(const [id,group] of treeRows)group.open=path.includes(id);
  const tree=$('tree');
  tree.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const current=tree.querySelector('[data-index="'+i+'"]');
  current.setAttribute('aria-current','page');
  showTree(!matchMedia('(max-width: 739px)').matches);
  current.scrollIntoView({block:'nearest'});
  const art=$('article');
  art.style.setProperty('--tint',tint(i));
  const intro=description||'This article lists the known links for this object.';
  const retained=dictionary&&columns&&panels?.dictionary===dictionary&&panels.table===columns.id;
  if(retained&&panels.length===w.objects.length){
    // Child edits leave the article itself intact, including any pending
    // click on its actions. Authored references should show renamed targets.
    for(const link of art.querySelectorAll('[data-index]'))link.textContent=w.objects[link.dataset.index].name;
    if(api&&!unmountApi)unmountApi=studio.mountApi($('apiReference'),api);
    dictionary.render(columns);
    return;
  }
  // Adding and removing records can renumber article links. Rebuild the prose
  // but retain the editable grid, its page and the pending new-cell focus.
  const existing=retained&&$('dictionary');
  unmountApi?.();unmountApi=null;
  if(!existing){dictionary?.dispose();dictionary=null}
  art.innerHTML='<div class="crumbs">'+[esc(w.title),...path.map(id=>esc(Lore.byId(w.groups,id).name))].join(icon('chevron-right'))+'</div>'+
    '<div class="lead">'+picture(i)+'<div><small>'+esc(Lore.byId(w.groups,w.objects[i].group).single)+'</small><h2>'+title+'</h2><p>'+intro+'</p></div></div>'+actions(i)+
    (api?'<div id="apiReference"></div>':'')+
    (fields.length?'<dl>'+fields.map(([a,b])=>'<div><dt>'+a+'</dt><dd>'+b+'</dd></div>').join('')+'</dl>':'')+
    (history?'<h3>History</h3><p>'+history+'</p>':'')+
    (columns?'<div id="dictionary"></div>':'')+
    ((columns||api)&&!related.length?'':'<h3>Links <small>'+related.length+'</small></h3><ul>'+rows.join('')+'</ul>');
  if(api)unmountApi=studio.mountApi($('apiReference'),api);
  if(columns){
    if(existing)$('dictionary').replaceWith(existing);
    else dictionary=studio.mountColumns($('dictionary'));
    dictionary.render(columns);
  }
  $('reading').scrollTop=0;
}
$('wiki').onclick=e=>{
  if(e.target.closest('[data-appearance]'))return editAppearance(focusId);
  if(e.target.closest('.lw-edit')){
    if(flushColumns())unmountEditor=editObject(focusId,undefined,{wiki:true});
    return;
  }
  if(e.target.closest('[data-collection]'))return openCollection(entityId(focusId));
  const row=e.target.closest('[data-index]');
  if(row)visit(+row.dataset.index);
};

selectTool(false);
pressed('names',restored?.names??true);
options(false);
if(saved){
  const width=viewport.clientWidth,height=viewport.clientHeight;
  const byId=new Map();
  (saved.aggregate?groups:w.objects).forEach(({id},i)=>{
    const old=saved.positions.get(pinKey(saved.aggregate,id));
    if(old)byId.set(i,old);
  });
  base={aggregate:saved.aggregate,byId,k:saved.k,
    cx:saved.cx+(originX(width)-originX(saved.w)+(width-saved.w)*(1/zoom-1)/2)/saved.k,
    cy:saved.cy+(originY(height)-originY(saved.h)+(height-saved.h)*(1/zoom-1)/2)/saved.k};
  transform(false);
}
refresh(!saved);
restoring=false;
$('undoLayout').hidden=!pins.size;
const observer=new ResizeObserver(onResize);
observer.observe(viewport);
return {
  current:()=>({index:focusId,wiki,drawer:!$('drawer').hidden}),
  layout,category,imageUrl,
  visit(id){
    const i=index.get(id);
    if(i===undefined)return;
    choose(i);
    const item=wiki?$('tree').querySelector('[aria-current]'):points[i];
    item?.focus({preventScroll:true});
  },
  focus(){
    if(!saved?.focus||wiki)return;
    const target=aggregate?headings[groupIndex.get(saved.focus)]:points[focusId];
    target?.focus({preventScroll:true});
  },
  dispose(inline){
    observer.disconnect();stopSimulation();lifetime.abort();
    for(const url of urls.values())URL.revokeObjectURL(url);
    unmountEditor?.();
    unmountApi?.();
    unmountSettings?.();
    if(inline)return {inspector,dictionary,table:entityId(focusId),length:w.objects.length};
    inspector?.dispose();dictionary?.dispose();
  },
  reading:setWiki,
  pause(){hideTip();board.close();stopSimulation();panel(false);options(false);closeMenu()},
  tag(t){$('query').value='#'+t;focusSearch();search()}
};
}
