import {useEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {ChevronDown,ChevronRight,ChevronsDownUp,Ellipsis,Eye,EyeOff,Folder,FolderOpen,FolderPlus,PanelLeftClose,Plus,Search} from 'lucide-react';
import {Button} from './kit/Controls';
import {Menu} from './kit/Patterns';
import {Confirmation} from './kit/Overlays';
import type {Entity} from './entities/Drafts';
import {Resizer,useWidth} from './kit/Resizer';
import {Glyph} from './entities/Picture';
import {useFaces,useKept,useRequest,useWorkspace} from './entities/data';
import {useSchema} from './schema/controls';
import {flipped,setHidden,useHidden} from './views/visibility';
import {inside} from './schema/tree';
import {useOutline,type Entry} from './views/outline';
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
export function Sidebar({title,tools,hide,onVisit,createIn}:{title:ReactNode,tools:ReactNode,hide:()=>void,onVisit:()=>void,createIn?:(category?:string,parent?:string)=>void}){
  const {selection:chosen,view,page:opened,openPage,onSelect,createCategory,client,folder:page,openFolder,update,erase,notice}=useWorkspace();
  const [naming,rename]=useState<string>();
  const [removing,remove]=useState<{id:string,name:string,kind?:'flow'|'tree'}>();
  const [drag,setDrag]=useState<{id:string,name:string}>();
  const [target,aim]=useState<string>();
  const {editable,project}=useSchema();
  const outline=useOutline('folders',client,'side');
  // The open process or skill tree is a record of this tree as well.
  const selection=chosen??(view==='Page'&&(opened?.kind==='flow'||opened?.kind==='tree')?opened.id:undefined);
  const drawn=useDrawn(outline.folders),{remove:erasePage}=usePageActions(),{createProcess,createTree}=useStructures();
  const frame=useRef<HTMLElement>(null),size=useWidth('side');
  const hidden=useHidden(project);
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
  // Dropping on a folder changes the category. Dropping on a record nests it.
  function drop(entry:Entry){
    const moved=drag;
    setDrag(undefined);aim(undefined);
    if(!moved||entry.kind!=='folder'&&entry.kind!=='row'||entry.kind==='row'&&entry.item.ref.id===moved.id)return;
    const change=(doc:Entity)=>{
      const next={...doc};
      if(entry.kind==='row')next.parent=entry.item.ref.id;else{delete next.parent;next.category=entry.folder.id}
      return next;
    };
    outline.toggle(entry.key,true);
    update('attributes/'+moved.id,[{id:moved.id,change}]).then(()=>notice('Moved to '+((entry.kind==='row'?entry.item.name:entry.folder.name)??'Untitled')),
      (e:Error)=>notice(moved.name+' was not moved. '+e.message));
  }
  function saveName(id:string,before:string,text:string){
    rename(undefined);
    const name=text.trim();
    if(name&&name!==before)update('attributes/'+id,[{id,change:doc=>({...doc,name})}]).catch((e:Error)=>notice('Not renamed. '+e.message));
  }
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    const rows=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')];
    const at=rows.indexOf((event.target as HTMLElement).closest<HTMLElement>('[role=treeitem]')!);
    if(at<0||(event.target as Element).closest('input'))return;
    if((event.key==='F2'||event.key==='Delete'||event.key==='Backspace')&&editable&&rows[at].dataset.entity){
      event.preventDefault();
      const id=rows[at].dataset.entity!;
      if(event.key==='F2')rename(id);else remove({id,name:rows[at].getAttribute('aria-label')??'',kind:rows[at].dataset.drawn as 'flow'|'tree'|undefined});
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
  const first=outline.entries.find(entry=>entry.kind==='row'&&entry.item.ref.id===selection)??outline.entries.find(entry=>entry.kind==='folder'||entry.kind==='row');
  function show(entry:Entry):ReactNode{
    const style={paddingLeft:6+14*Math.min(entry.depth,10)};
    if(entry.kind==='more'||entry.kind==='earlier')return <div key={entry.key} className="lb-row" style={style}>
      <button type="button" className="lb-name lb-more" onClick={()=>entry.kind==='more'?outline.extend(entry.branch):outline.restart(entry.branch)}>
        {entry.kind==='more'?'Show more':'Show earlier'}</button></div>;
    const item=entry.kind==='row'?entry.item:undefined,folder=entry.kind==='folder';
    const branch=folder||!!item?.children;
    const name=(entry.kind==='folder'?entry.folder.name:item?.name)??'Untitled';
    const ids=entry.kind==='folder'&&view==='Graph'?inside(entry.folder):[];
    const off=!!ids.length&&ids.every(id=>hidden.includes(id));
    const id=item?.ref.id;
    const selected=item?id===selection:entry.kind==='folder'&&view==='Table'&&!selection&&page===entry.folder.id;
    const kind=drawn.get((entry.kind==='folder'?entry.folder.id:item?.category)??'');
    const add=()=>entry.kind!=='folder'?createIn?.(undefined,id):kind?void(kind==='flow'?createProcess():createTree()):createIn?.(entry.folder.id);
    const flip=()=>outline.toggle(entry.key);
    return <div key={entry.key} className="lb-row" role="treeitem" aria-label={name} aria-level={entry.depth+1} aria-selected={selected}
      aria-expanded={branch?entry.open:undefined} data-folder={folder||undefined} data-off={off||undefined} data-entity={id} data-drawn={item&&kind}
      tabIndex={entry===first?0:-1} style={style}
      onClick={event=>{
        const target=event.target as Element;
        if(target.closest('button'))return;
        if(target.closest('[data-flip]'))flip();
        else if(item&&kind){openPage({kind,id:item.ref.id});onVisit()}
        else if(item){onSelect(item.ref.id,view==='Table'?'Wiki':view);onVisit()}
        // On the graph a folder only unfolds. While reading it is a page.
        else if(view==='Graph')flip();
        else if(entry.kind==='folder'){outline.toggle(entry.key,true);openFolder(entry.folder.id);onVisit()}
      }}
      draggable={editable&&!!item&&naming!==id||undefined} data-over={target===entry.key||undefined}
      onDoubleClick={event=>{if(item&&editable&&!(event.target as Element).closest('button,[data-flip]'))rename(id)}}
      onDragStart={event=>{if(!id)return;event.dataTransfer.effectAllowed='copyMove';event.dataTransfer.setData('text/plain',name);event.dataTransfer.setData(dragType,id);setDrag({id,name})}}
      onDragEnd={()=>{setDrag(undefined);aim(undefined)}}
      onDragOver={event=>{if(drag&&drag.id!==id){event.preventDefault();if(target!==entry.key)aim(entry.key)}}}
      onDrop={event=>{event.preventDefault();drop(entry)}}>
      {branch?<span data-flip>{entry.open?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</span>:<i/>}
      <span className="lb-name">
        {entry.kind==='folder'?entry.open?<FolderOpen size={15}/>:<Folder size={15}/>:kind?<PageIcon kind={kind}/>:<Face id={entry.item.ref.id} peers={entry.peers}/>}
        {naming===id&&id?<input autoFocus aria-label={'Rename '+name} defaultValue={name} onFocus={event=>event.target.select()} onClick={event=>event.stopPropagation()}
          onBlur={event=>saveName(id,name,event.target.value)} onKeyDown={event=>{
            if(event.nativeEvent.isComposing)return;
            if(event.key==='Enter')event.currentTarget.blur();
            if(event.key==='Escape'){event.stopPropagation();event.currentTarget.value=name;event.currentTarget.blur()}
          }}/>:<span title={name}>{name}</span>}</span>
      {entry.kind==='folder'&&<small>{entry.total}</small>}
      {!!ids.length&&<button type="button" className="lb-add lb-eye" tabIndex={-1} aria-pressed={off}
        aria-label={(off?'Show ':'Hide ')+name+' on the graph'} title={(off?'Show':'Hide')+' on the graph. Alt-click shows only this one.'}
        onClick={event=>setHidden(project,event.altKey?outline.folders.flatMap(inside).filter(id=>!ids.includes(id)):flipped(hidden,ids))}>
        {off?<EyeOff size={14}/>:<Eye size={14}/>}</button>}
      {createIn&&<button type="button" className="lb-add" tabIndex={-1} aria-label={'Create inside '+name} title={'Create inside '+name}
        onClick={add}><Plus size={13}/></button>}
      <span className="lb-add"><Menu icon={<Ellipsis size={14}/>} label={'Actions for '+name} commands={entry.kind==='folder'?[
        {name:'Open as table',run:()=>{openFolder(entry.folder.id);onVisit()}},
        ...(ids.length?[{name:'Show only this on the graph',run:()=>setHidden(project,outline.folders.flatMap(inside).filter(id=>!ids.includes(id)))}]:[])]:[
        {name:'Open in Wiki',run:()=>{onSelect(id,'Wiki');onVisit()}},{name:'Show on the graph',run:()=>{onSelect(id,'Graph');onVisit()}},
        ...(editable?[{name:'Rename',run:()=>rename(id)},{name:'Delete',run:()=>remove({id:id!,name,kind})}]:[])]}/></span>
    </div>;
  }
  return <nav className="lk-kit lb-side" aria-label="Project structure" ref={frame} style={size.style}>
    <Resizer target={frame} {...size}/>
    <header>{title}<Button variant="icon" aria-label="Hide structure" title="Hide structure (⌘ \ / Ctrl \)" onClick={hide}><PanelLeftClose size={17}/></Button></header>
    <SidebarPages onVisit={onVisit}/>
    <div className="lb-head"><h2>Records</h2>
      <Button variant="icon" aria-label="Collapse folders" title="Collapse folders" disabled={!outline.anyOpen} onClick={outline.collapse}><ChevronsDownUp size={14}/></Button>
      {editable&&<Button variant="icon" aria-label="New category" title="New category" onClick={createCategory}><FolderPlus size={15}/></Button>}</div>
    <label className="lb-find"><Search size={14}/><input type="search" aria-label="Filter records" placeholder="Filter" value={text}
      onChange={event=>setText(event.target.value)} onKeyDown={event=>{if(event.key==='Escape'&&text){event.stopPropagation();setText('')}}}/></label>
    {view==='Graph'&&!!hidden.length&&<div className="lb-hidden"><EyeOff size={13}/><span>{hidden.length===1?'1 category':hidden.length+' categories'} hidden on the graph</span>
      <Button onClick={()=>setHidden(project,[])}>Show all</Button></div>}
    <div role="tree" aria-label="Records" ref={list} className="lb-tree" onKeyDown={navigate}>
      {(wanted?matches.map((item):Entry=>({kind:'row',key:item.ref.id,item:{...item,children:0},peers:matches,depth:0,open:false})):outline.entries).map(show)}
      {wanted&&search?.data&&!matches.length&&<p role="status">Nothing matches “{wanted}”.</p>}
      {!wanted&&!outline.entries.length&&!outline.loading&&<p>{outline.failed?'The structure is unavailable.':'Records appear here once you create them.'}</p>}
    </div>
    <footer>{tools}</footer>
    {removing&&<Confirmation title="Delete this entity?" action="Delete entity" onCancel={()=>remove(undefined)}
      onConfirm={()=>{
        if(removing.kind)void erasePage({ref:{project,id:removing.id},name:removing.name,mode:removing.kind,page:{kind:removing.kind,id:removing.id}});else void erase(removing.id);
        remove(undefined)}}><p>{removing.kind?'Delete '+removing.name+' and its '+(removing.kind==='flow'?'steps':'skills')+'?':'Delete '+removing.name+' and its outgoing relations?'} You can undo it.</p></Confirmation>}
  </nav>;
}
