import {useEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {ChevronDown,ChevronRight,ChevronsDownUp,Ellipsis,Eye,EyeOff,Folder,FolderOpen,FolderPlus,Link2,PanelLeftClose,Plus,Search,Table2} from 'lucide-react';
import {Button} from './kit/Controls';
import {Switch} from './kit/Inputs';
import {Menu,type Command} from './kit/Patterns';
import {Confirmation} from './kit/Overlays';
import {Resizer,useWidth} from './kit/Resizer';
import {Arrival,Awaited} from './kit/Arrival';
import {Glyph} from './entities/Picture';
import {useFaces,useKept,useRequest,useSteady,useWorkspace} from './entities/data';
import {useSchema} from './schema/controls';
import {everything,filtered,flipped,folderOf,setFilter,show as showing,showOnly,stateOf,useFilter,type Branch} from './views/visibility';
import {inside,type Folder as Category} from './schema/tree';
import {accepts,childrenOf,pathOf,type Place,type Subject,type Target} from './places/model';
import {usePlaceActions} from './places/usePlaces';
import {MoveDialog,type Destination} from './places/MoveDialog';
import {placeKey,useOutline,type Entry} from './views/outline';
import type {Summary} from './host';
import {SidebarPages} from './pages/SidebarPages';
import {PageIcon,useDrawn,usePageActions} from './pages/data';
import {useStructures} from './flow/roles';
import {dragType} from './views/Neighborhood';
import './sidebar.css';
import './pages/pages.css';

function Face({id,peers}:{id:string,peers:Summary[]}){
  return <Glyph face={useFaces(peers.map(item=>item.ref.id)).faces.get(id)}/>;
}

// The structure of the project, beside every view. A click opens a record in
// the view that is already on screen.
export function Sidebar({title,tools,hide,onVisit,createIn}:{title:ReactNode,tools:ReactNode,hide:()=>void,onVisit:()=>void,createIn?:(category?:string,parent?:string,folder?:string)=>void}){
  const {selection:chosen,view,page:opened,openPage,onSelect,createCategory,editSchema,client,folder:page,openFolder,update,erase,notice}=useWorkspace();
  // The row that is being named, by its key in the tree.
  const [naming,rename]=useState<string>();
  const [removing,remove]=useState<{id:string,name:string,kind?:'flow'|'tree'}>();
  const [dropping,setDropping]=useState<Place>();
  const [drag,setDrag]=useState<Subject[]>();
  const [picked,setPicked]=useState<Subject[]>([]),anchor=useRef<string>(undefined);
  const [moving,setMoving]=useState<Subject[]>();
  const [target,aim]=useState<string>();
  // Saving takes a moment. Rows stay movable meanwhile.
  const {editable:now,project}=useSchema(),editable=useSteady(now);
  const outline=useOutline('folders',client,'side'),{places}=outline,placing=usePlaceActions();
  // The open process or skill tree is a record of this tree as well.
  const selection=chosen??(view==='Page'&&(opened?.kind==='flow'||opened?.kind==='tree')?opened.id:undefined);
  const drawn=useDrawn(outline.folders),{remove:erasePage}=usePageActions(),{createProcess,createTree}=useStructures();
  const frame=useRef<HTMLElement>(null),size=useWidth('side');
  const filter=useFilter(project);
  const [text,setText]=useState('');
  const wanted=text.trim();
  const search=useRequest(wanted?{type:'search',text:wanted,limit:50}:undefined);
  const matches=useKept(search?.data,project,search?.error)?.items??[];
  const list=useRef<HTMLDivElement>(null);
  const shown=outline.entries.some(entry=>entry.key==='record/'+selection);
  const seen=useRef<string>(undefined);
  useEffect(()=>{
    if(!selection||outline.loading||seen.current===selection)return;
    if(!shown&&outline.sought!==selection){void outline.reveal(selection);return}
    seen.current=selection;
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView?.({block:'nearest'});
  },[selection,shown,outline.loading]);
  const targetOf=(entry:Entry):Target|undefined=>entry.kind==='row'?{record:entry.item.ref.id,name:entry.item.name??'Untitled'}:
    entry.kind==='place'?{folder:entry.place.id,name:entry.place.name}:entry.kind==='folder'?{category:entry.folder.id,name:entry.folder.name}:undefined;
  const subjectOf=(entry:Entry):Subject|undefined=>entry.kind==='row'?{type:'record',id:entry.item.ref.id,name:entry.item.name??'Untitled',category:entry.item.category}:
    entry.kind==='place'?{type:'folder',id:entry.place.id,name:entry.place.name}:entry.kind==='folder'?{type:'category',id:entry.folder.id,name:entry.folder.name}:undefined;
  const fits=(items:Subject[]|undefined,to:Target|undefined)=>!!items?.length&&!!to&&items.every(item=>accepts(places,item,to));
  async function move(items:Subject[],to:Target,name?:string){
    setDrag(undefined);aim(undefined);
    const done=await placing.move(items,to,name);
    if(!done)return;
    setPicked([]);
    // The place it went to opens, so a person sees where that is.
    outline.show(...to.record?['record/'+to.record]:to.category?['category/'+to.category]:[],...pathOf(places,to.folder).map(placeKey),...done.folder?[placeKey(done.folder)]:[]);
  }
  async function addPlace(kind:Place['kind'],of?:string,parent?:string){
    const id=await placing.create(kind,of,parent);
    if(!id)return;
    outline.show(...of?['category/'+of]:[],...pathOf(places,parent).map(placeKey),placeKey(id));
    rename(placeKey(id));
  }
  function saveName(entry:Entry,before:string,text:string){
    rename(undefined);
    const name=text.trim(),item=subjectOf(entry);
    if(!name||name===before||!item)return;
    if(item.type==='folder')void placing.rename(item.id,name);
    else if(item.type==='category')void placing.renameCategory(item.id,name);
    else update('attributes/'+item.id,[{id:item.id,change:doc=>({...doc,name})}]).catch((e:Error)=>notice('Not renamed. '+e.message));
  }
  // Several records are chosen the way files are: one by one, or a whole run.
  function pick(entry:Entry,range:boolean){
    const item=subjectOf(entry);
    if(item?.type!=='record')return;
    const rows=outline.entries.flatMap(entry=>{const item=subjectOf(entry);return item?.type==='record'?[item]:[]});
    const from=range?rows.findIndex(row=>row.id===(anchor.current??selection)):-1,to=rows.findIndex(row=>row.id===item.id);
    if(from>=0&&to>=0)setPicked(rows.slice(Math.min(from,to),Math.max(from,to)+1));
    else{
      const start=picked.length?picked:rows.filter(row=>row.id===selection&&row.id!==item.id);
      setPicked(start.some(other=>other.id===item.id)?start.filter(other=>other.id!==item.id):[...start,item]);
      anchor.current=item.id;
    }
  }
  const together=(item:Subject)=>picked.length>1&&picked.some(other=>other.id===item.id)?picked:[item];
  // Every place these things may go to, in the order of the tree.
  function destinations(items:Subject[]):Destination[]{
    const list:Destination[]=[],type=items[0].type;
    const own=type==='folder'?places.find(item=>item.id===items[0].id):undefined;
    const here=items.length===1?whereIs(items[0]):undefined;
    const add=(key:string,name:string,depth:number,icon:ReactNode,to:Target)=>{
      const same=!!here&&here.folder===to.folder&&here.category===to.category;
      if(same||fits(items,to))list.push({key,name,depth,icon,target:to,here:same});
    };
    const shelf=(places:Place[],depth:number)=>{for(const place of places){
      add(placeKey(place.id),place.name,depth,<Folder size={15}/>,{folder:place.id,name:place.name});
      shelf(childrenOf(outline.places,place.id,place.kind),depth+1);
    }};
    if(type==='category'||own?.kind==='categories'){
      add('top','Top level',0,<Table2 size={15}/>,{name:'the top level'});
      shelf(childrenOf(places,undefined,'categories'),1);
      return list;
    }
    (function visit(categories:Category[],depth:number){for(const category of categories){
      if(!own||own.of===category.id){
        add('category/'+category.id,category.name,own?0:depth,<Table2 size={15}/>,{category:category.id,name:category.name});
        shelf(childrenOf(places,undefined,'records',category.id),own?1:depth+1);
      }
      visit(category.children,depth+1);
    }})(outline.folders,0);
    return list;
  }
  function whereIs(item:Subject):Target|undefined{
    if(item.type==='folder'){const own=places.find(place=>place.id===item.id);return own&&{folder:own.parent,category:own.parent?undefined:own.of,name:''}}
    if(item.type==='category'){
      let found:string|undefined;
      (function visit(list:Category[]){for(const category of list){if(category.id===item.id)found=category.folder;visit(category.children)}})(outline.folders);
      return {folder:found,name:''};
    }
    const row=outline.entries.find(entry=>entry.kind==='row'&&entry.item.ref.id===item.id);
    if(row?.kind!=='row'||row.item.parent)return;
    return row.item.folder?{folder:row.item.folder,name:''}:{category:item.category,name:''};
  }
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    const rows=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')];
    const at=rows.indexOf((event.target as HTMLElement).closest<HTMLElement>('[role=treeitem]')!);
    if(at<0||(event.target as Element).closest('input'))return;
    if(event.key==='Escape'&&picked.length){event.preventDefault();event.stopPropagation();setPicked([]);return}
    if((event.key==='F2'||event.key==='Delete'||event.key==='Backspace')&&editable){
      const entry=outline.entries.find(entry=>entry.key===rows[at].dataset.key),item=entry&&subjectOf(entry);
      if(!item&&!rows[at].dataset.entity)return;
      event.preventDefault();
      const id=rows[at].dataset.entity;
      if(event.key==='F2')rename(rows[at].dataset.key);
      else if(entry?.kind==='place')setDropping(entry.place);
      else if(id)remove({id,name:rows[at].getAttribute('aria-label')??'',kind:rows[at].dataset.drawn as 'flow'|'tree'|undefined});
      return;
    }
    const level=(row?:HTMLElement)=>Number(row?.getAttribute('aria-level')??0),row=rows[at],open=row.getAttribute('aria-expanded');
    const flip=()=>row.querySelector<HTMLElement>('[data-flip]')?.click();
    let next:HTMLElement|undefined;
    if(event.key==='ArrowDown')next=rows[at+1];
    else if(event.key==='ArrowUp')next=rows[at-1];
    else if(event.key==='Home')next=rows[0];
    else if(event.key==='End')next=rows.at(-1);
    else if(event.key==='ArrowRight'){if(open==='false')flip();else if(level(rows[at+1])>level(row))next=rows[at+1]}
    else if(event.key==='ArrowLeft'){if(open==='true')flip();else next=rows.slice(0,at).findLast(item=>level(item)<level(row))}
    else if((event.key==='Enter'||event.key===' ')&&event.target===row)row.click();
    else return;
    event.preventDefault();
    next?.focus();
  }
  const first=outline.entries.find(entry=>entry.kind==='row'&&entry.item.ref.id===selection)??outline.entries.find(entry=>entry.kind==='folder'||entry.kind==='row'||entry.kind==='place');
  const deeper=(id:string):string[]=>places.filter(item=>item.parent===id).flatMap(item=>[folderOf(item.id),...deeper(item.id)]);
  const ofCategories=(ids:string[]):Branch=>({own:ids,below:places.filter(item=>item.of&&ids.includes(item.of)).map(item=>folderOf(item.id)),above:[]});
  const ofFolder=(place:Place):Branch=>({own:[folderOf(place.id)],below:deeper(place.id),above:[...pathOf(places,place.parent).reverse().map(folderOf),place.of!]});
  function narrowed(){
    const {rest,set}=filter,keys=Object.keys(set);
    if(rest==='all')return (keys.length===1?'1 '+(keys[0].startsWith('folder/')?'folder':'category'):keys.length+(keys.some(key=>key.startsWith('folder/'))?' groups':' categories'))+' hidden on the graph';
    // A category speaks for the narrower ones that came with it.
    const flat=(folder:Category):{id:string,name:string,under:string[]}[]=>[{id:folder.id,name:folder.name,under:folder.children.flatMap(inside)},...folder.children.flatMap(flat)];
    const whole=keys.filter(key=>set[key]==='all'),known=outline.folders.flatMap(flat);
    const names=[...known.filter(item=>whole.includes(item.id)&&!known.some(other=>whole.includes(other.id)&&other.under.includes(item.id))),
      ...places.filter(item=>whole.includes(folderOf(item.id)))].map(item=>item.name||'Untitled');
    return 'Only '+(names.length>2?names.length+' groups':names.join(' and ')||'links')+' on the graph';
  }
  function show(entry:Entry):ReactNode{
    const style={paddingLeft:6+14*Math.min(entry.depth,10)};
    if(entry.kind==='more'||entry.kind==='earlier')return <div key={entry.key} className="lb-row" style={style}>
      <button type="button" className="lb-name lb-more" onClick={()=>entry.kind==='more'?outline.extend(entry.branch):outline.restart(entry.branch)}>
        {entry.kind==='more'?'Show more':'Show earlier'}</button></div>;
    const item=entry.kind==='row'?entry.item:undefined,place=entry.kind==='place'?entry.place:undefined,category=entry.kind==='folder'?entry.folder:undefined;
    const branch=!item||!!item.children,own=subjectOf(entry)!;
    const name=own.name||'Untitled';
    const ids=category?inside(category):entry.kind==='place'?entry.categories:[];
    const group=view!=='Graph'?undefined:place?.kind==='records'?ofFolder(place):ids.length?ofCategories(ids):undefined;
    const state=group&&stateOf(filter,group),off=state==='off',linked=state==='linked';
    const id=item?.ref.id;
    const selected=item?id===selection:!!category&&view==='Table'&&!selection&&page===category.id;
    const kind=drawn.get(category?.id??place?.of??item?.category??'');
    const add=()=>item?createIn?.(undefined,id):place?.kind==='categories'?createCategory(place.id):
      kind?void(kind==='flow'?createProcess({folder:place?.id}):createTree({folder:place?.id})):createIn?.(category?.id??place?.of,undefined,place?.id);
    const flip=()=>outline.toggle(entry.key);
    const several=item&&picked.length>1&&picked.some(other=>other.id===id);
    const commands:Command[]=several?[{name:'Move '+picked.length+' records to…',run:()=>setMoving(picked)},{name:'Clear the choice',run:()=>setPicked([])}]:
      item?[{name:'Open in Wiki',run:()=>{onSelect(id,'Wiki');onVisit()}},{name:'Show on the graph',run:()=>{onSelect(id,'Graph');onVisit()}},{name:'Open its drawing',run:()=>{openPage({kind:'drawing',of:id});onVisit()}}]:
      category?[{name:'Open as table',run:()=>{openFolder(category.id);onVisit()}}]:[];
    if(item&&kind&&!several&&item.children)commands.unshift({name:kind==='flow'?'Play':'Open the builder',run:()=>{openPage({kind,id:item.ref.id,run:true});onVisit()}});
    if(group){
      commands.push({name:'Show only this on the graph',run:()=>setFilter(project,showOnly(group.own))},
        {name:'Show with linked records',run:()=>setFilter(project,showOnly(group.own,true))});
      if(filter.rest!=='all'&&off)commands.push({name:'Add only its linked records',run:()=>setFilter(project,showing(filter,group,'linked'))});
      if(linked)commands.push({name:'Hide on the graph',run:()=>setFilter(project,showing(filter,group,'off'))});
    }
    if(editable&&!several){
      if(category)commands.push({name:'New folder inside',run:()=>void addPlace('records',category.id)});
      if(place)commands.push({name:'New folder inside',run:()=>void addPlace(place.kind,place.of,place.id)});
      commands.push({name:'Rename',run:()=>rename(entry.key)},{name:'Move to…',run:()=>setMoving([own])});
      if(category)commands.push({name:'Category settings',run:()=>editSchema('category',category.id)});
      if(place)commands.push({name:'Delete folder',run:()=>setDropping(place)});
      if(item)commands.push({name:'Delete',run:()=>remove({id:id!,name,kind})});
    }
    return <div key={entry.key} className="lb-row" role="treeitem" aria-label={name} aria-level={entry.depth+1} aria-selected={selected} data-key={entry.key}
      aria-expanded={branch?entry.open:undefined} data-folder={!item||undefined} data-off={off||undefined} data-entity={id} data-drawn={item&&kind} data-picked={several||undefined}
      tabIndex={entry===first?0:-1} style={style}
      onClick={event=>{
        const target=event.target as Element;
        if(target.closest('button,input'))return;
        if(item&&editable&&(event.metaKey||event.ctrlKey||event.shiftKey)&&!target.closest('[data-flip]')){pick(entry,event.shiftKey);return}
        if(picked.length)setPicked([]);
        if(item)anchor.current=id;
        if(target.closest('[data-flip]'))flip();
        else if(item&&kind){openPage({kind,id:item.ref.id});onVisit()}
        else if(item){onSelect(item.ref.id,view==='Table'?'Wiki':view);onVisit()}
        // On the graph a category only unfolds. While reading it is a page. A
        // folder is only a place, so it always unfolds.
        else if(view==='Graph'||place)flip();
        else if(category){outline.toggle(entry.key,true);openFolder(category.id);onVisit()}
      }}
      draggable={editable&&naming!==entry.key||undefined} data-over={target===entry.key||undefined}
      onDoubleClick={event=>{if((item||place)&&editable&&!(event.target as Element).closest('button,[data-flip]'))rename(entry.key)}}
      onDragStart={event=>{
        const items=together(own);
        event.dataTransfer.effectAllowed='copyMove';event.dataTransfer.setData('text/plain',items.map(item=>item.name).join('\n'));
        if(id)event.dataTransfer.setData(dragType,id);
        setDrag(items);
      }}
      onDragEnd={()=>{setDrag(undefined);aim(undefined)}}
      onDragOver={event=>{if(!drag)return;event.stopPropagation();if(fits(drag,targetOf(entry))){event.preventDefault();if(target!==entry.key)aim(entry.key)}else if(target)aim(undefined)}}
      onDrop={event=>{event.preventDefault();event.stopPropagation();const to=targetOf(entry);if(drag&&to&&fits(drag,to))void move(drag,to)}}>
      {branch?<span data-flip>{entry.open?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</span>:<i/>}
      <span className="lb-name">
        {place?entry.kind==='place'&&entry.open?<FolderOpen size={15}/>:<Folder size={15}/>:category?<Table2 size={15}/>:kind?<PageIcon kind={kind}/>:<Face id={id!} peers={entry.kind==='row'?entry.peers:[]}/>}
        {naming===entry.key?<input autoFocus aria-label={'Rename '+name} defaultValue={name} onFocus={event=>event.target.select()} onClick={event=>event.stopPropagation()}
          onBlur={event=>saveName(entry,name,event.target.value)} onKeyDown={event=>{
            if(event.nativeEvent.isComposing)return;
            if(event.key==='Enter')event.currentTarget.blur();
            if(event.key==='Escape'){event.stopPropagation();event.currentTarget.value=name;event.currentTarget.blur()}
          }}/>:<span title={name}>{name}</span>}</span>
      {(entry.kind==='folder'||entry.kind==='place')&&<small>{entry.total}</small>}
      {group&&<button type="button" className="lb-add lb-eye" tabIndex={-1} aria-pressed={off} data-linked={linked||undefined}
        aria-label={(off||linked?'Show ':'Hide ')+name+' on the graph'} title={linked?'Only its linked records are on the graph. Click to show all of them.':(off?'Show':'Hide')+' on the graph. Alt-click shows only this one.'}
        onClick={event=>setFilter(project,event.altKey?showOnly(group.own):flipped(filter,group))}>
        {off?<EyeOff size={14}/>:linked?<Link2 size={14}/>:<Eye size={14}/>}</button>}
      {createIn&&<button type="button" className="lb-add" tabIndex={-1} aria-label={'Create inside '+name} title={'Create inside '+name}
        onClick={add}><Plus size={13}/></button>}
      {!!commands.length&&<span className="lb-add"><Menu icon={<Ellipsis size={14}/>} label={'Actions for '+name} commands={commands}/></span>}
    </div>;
  }
  const top:Target={name:'the top level'},onTop=target==='top';
  return <nav className="lk-kit lb-side" aria-label="Project structure" ref={frame} style={size.style}>
    <Resizer target={frame} {...size}/>
    <header>{title}<Button variant="icon" aria-label="Hide structure" title="Hide structure (⌘ \ / Ctrl \)" onClick={hide}><PanelLeftClose size={17}/></Button></header>
    <Arrival of="side" kind="side"><Awaited busy={outline.loading}/><SidebarPages onVisit={onVisit}/>
    <div className="lb-head" data-over={onTop||undefined}
      onDragOver={event=>{if(fits(drag,top)){event.preventDefault();if(!onTop)aim('top')}}} onDragLeave={()=>{if(onTop)aim(undefined)}}
      onDrop={event=>{event.preventDefault();if(drag&&fits(drag,top))void move(drag,top)}}><h2>Records</h2>
      <Button variant="icon" aria-label="Collapse folders" title="Collapse folders" disabled={!outline.anyOpen} onClick={outline.collapse}><ChevronsDownUp size={14}/></Button>
      {editable&&<Menu label="New category or folder" icon={<FolderPlus size={15}/>} commands={[
        {name:'New category',icon:<Table2 size={15}/>,run:()=>createCategory()},{name:'New folder',icon:<Folder size={15}/>,run:()=>void addPlace('categories')}]}/>}</div>
    <label className="lb-find"><Search size={14}/><input type="search" aria-label="Filter records" placeholder="Filter" value={text}
      onChange={event=>setText(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'&&text){event.stopPropagation();setText('')}}}/></label>
    {view==='Graph'&&filtered(filter)&&<div className="lb-hidden">{filter.rest!=='all'?<Eye size={13}/>:<EyeOff size={13}/>}<span>{narrowed()}</span>
      <Button onClick={()=>setFilter(project,everything)}>Show all</Button>
      {filter.rest!=='all'&&<Switch label="With linked records" checked={filter.rest==='linked'} onChange={on=>setFilter(project,{...filter,rest:on?'linked':'off'})}/>}</div>}
    <div role="tree" aria-label="Records" ref={list} className="lb-tree" onKeyDown={navigate}>
      {(wanted?matches.map((item):Entry=>({kind:'row',key:item.ref.id,item:{...item,children:0},peers:matches,depth:0,open:false})):outline.entries).map(show)}
      {wanted&&search?.data&&!matches.length&&<p role="status">Nothing matches “{wanted}”.</p>}
      {!wanted&&!outline.entries.length&&!outline.loading&&<p>{outline.failed?'The structure is unavailable.':'Records appear here once you create them.'}</p>}
    </div>
    </Arrival>
    <footer>{tools}</footer>
    {moving&&<MoveDialog title={moving.length===1?'Move '+moving[0].name:'Move '+moving.length+' records'} destinations={destinations(moving)}
      onMove={to=>void move(moving,to)} close={()=>setMoving(undefined)} onCreate={name=>{
        const own=moving[0].type==='folder'?places.find(place=>place.id===moving[0].id):undefined;
        void move(moving,{category:moving[0].type==='record'?moving[0].category:own?.of,name},name)}}/>}
    {dropping&&<Confirmation title="Delete this folder?" action="Delete folder" onCancel={()=>setDropping(undefined)}
      onConfirm={()=>{void placing.remove(dropping);setDropping(undefined)}}><p>Everything in {dropping.name} stays in the project and moves one level up. You can undo it.</p></Confirmation>}
    {removing&&<Confirmation title="Delete this entity?" action="Delete entity" onCancel={()=>remove(undefined)}
      onConfirm={()=>{
        if(removing.kind)void erasePage({ref:{project,id:removing.id},name:removing.name,mode:removing.kind,page:{kind:removing.kind,id:removing.id}});else void erase(removing.id);
        remove(undefined)}}><p>{removing.kind?'Delete '+removing.name+' and its '+(removing.kind==='flow'?'steps':'skills')+'?':'Delete '+removing.name+' and its outgoing relations?'} You can undo it.</p></Confirmation>}
  </nav>;
}
