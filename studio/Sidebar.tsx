import {useEffect,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {ChevronDown,ChevronRight,ChevronsDownUp,Eye,EyeOff,Folder,FolderOpen,FolderPlus,PanelLeftClose,Plus,Search} from 'lucide-react';
import {Button} from './kit/Controls';
import {Resizer,useWidth} from './kit/Resizer';
import {Glyph} from './entities/Picture';
import {useFaces,useKept,useRequest,useWorkspace} from './entities/data';
import {useSchema} from './schema/controls';
import {flipped,setHidden,useHidden} from './views/visibility';
import {inside} from './schema/tree';
import {useOutline,type Entry} from './views/outline';
import type {Summary} from './host';
import './sidebar.css';

function Face({id,peers}:{id:string,peers:Summary[]}){
  return <Glyph face={useFaces(peers.map(item=>item.ref.id)).faces.get(id)}/>;
}

// The structure of the project, beside every view. A click opens a record in
// the view that is already on screen.
export function Sidebar({title,tools,hide,onVisit,createIn}:{title:ReactNode,tools:ReactNode,hide:()=>void,onVisit:()=>void,createIn?:(category?:string,parent?:string)=>void}){
  const {selection,view,onSelect,createCategory,client}=useWorkspace();
  const {editable,project}=useSchema();
  const outline=useOutline('folders',client,'side');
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
  function navigate(event:KeyboardEvent<HTMLDivElement>){
    const rows=[...event.currentTarget.querySelectorAll<HTMLElement>('[role=treeitem]')];
    const at=rows.indexOf((event.target as HTMLElement).closest<HTMLElement>('[role=treeitem]')!);
    if(at<0)return;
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
    const selected=!!item&&item.ref.id===selection;
    const flip=()=>outline.toggle(entry.key);
    return <div key={entry.key} className="lb-row" role="treeitem" aria-label={name} aria-level={entry.depth+1} aria-selected={selected}
      aria-expanded={branch?entry.open:undefined} data-folder={folder||undefined} data-off={off||undefined} data-entity={item?.ref.id}
      tabIndex={entry===first?0:-1} style={style}
      onClick={event=>{
        const target=event.target as Element;
        if(target.closest('button'))return;
        if(!item||target.closest('[data-flip]'))flip();else{onSelect(item.ref.id);onVisit()}
      }}>
      {branch?<span data-flip>{entry.open?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</span>:<i/>}
      <span className="lb-name">
        {entry.kind==='folder'?entry.open?<FolderOpen size={15}/>:<Folder size={15}/>:<Face id={entry.item.ref.id} peers={entry.peers}/>}
        <span title={name}>{name}</span></span>
      {entry.kind==='folder'&&<small>{entry.total}</small>}
      {!!ids.length&&<button type="button" className="lb-add lb-eye" tabIndex={-1} aria-pressed={off}
        aria-label={(off?'Show ':'Hide ')+name+' on the graph'} title={(off?'Show':'Hide')+' on the graph. Alt-click shows only this one.'}
        onClick={event=>setHidden(project,event.altKey?outline.folders.flatMap(inside).filter(id=>!ids.includes(id)):flipped(hidden,ids))}>
        {off?<EyeOff size={14}/>:<Eye size={14}/>}</button>}
      {createIn&&<button type="button" className="lb-add" tabIndex={-1} aria-label={'Create inside '+name} title={'Create inside '+name}
        onClick={()=>entry.kind==='folder'?createIn(entry.folder.id):createIn(undefined,entry.item.ref.id)}><Plus size={13}/></button>}
    </div>;
  }
  return <nav className="lk-kit lb-side" aria-label="Project structure" ref={frame} style={size.style}>
    <Resizer target={frame} {...size}/>
    <header>{title}<Button variant="icon" aria-label="Hide structure" title="Hide structure (⌘ \ / Ctrl \)" onClick={hide}><PanelLeftClose size={17}/></Button></header>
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
  </nav>;
}
