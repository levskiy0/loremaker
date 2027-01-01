import {useEffect,useRef,useState,type ReactNode} from 'react';
import {Folder,LayoutDashboard,Plus} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Menu} from '../kit/Patterns';
import {useSteady,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import {kinds as definitionKinds} from '../schema/SchemaGraph';
import {groups} from '../schema/model';
import {Mini} from '../drawing/Mini';
import {childrenOf,pathOf,type Place} from '../places/model';
import {usePlaces} from '../places/usePlaces';
import {partOf,shelfOf,sorts,useDefined} from '../views/sections';
import {modes,PageIcon,usePageActions,usePages,type Entry} from './data';
import {PageHead} from './PageHead';
import {Card} from './Overview';
import type {DefinitionKind,Summary} from '../host';

const titles={drawings:'Drawings',pages:'Boards and plans',model:'Data model'};
type Part=keyof typeof titles;
const plain=(name?:string)=>name||'Untitled';

// A picture is read only once it comes into sight: a folder may hold many.
export function Drawing({entry}:{entry:Entry}){
  const {openPage}=useWorkspace(),box=useRef<HTMLLIElement>(null),[seen,see]=useState(false),open=()=>openPage(entry.page);
  useEffect(()=>{
    if(seen||typeof IntersectionObserver==='undefined'){see(true);return}
    const watch=new IntersectionObserver(list=>{if(list.some(item=>item.isIntersecting))see(true)},{rootMargin:'300px'});
    watch.observe(box.current!);
    return ()=>watch.disconnect();
  },[seen]);
  return <li ref={box} className="lo-drawing">{seen?<Mini id={entry.ref.id} open={open}/>:<div className="dw-mini"/>}
    <button type="button" className="lo-under" tabIndex={-1} aria-hidden="true" onClick={open}>{entry.name}</button></li>;
}
function Definitions({items,kind,alone}:{items:Summary[],kind:DefinitionKind,alone:boolean}){
  const {openPage}=useWorkspace(),{icon:Icon,name}=definitionKinds[kind];
  return <>{items.map(item=><Card key={item.ref.id} icon={<Icon size={15}/>} name={plain(item.name)} note={alone?undefined:name} open={()=>openPage({kind:'schema',id:item.ref.id})}/>)}</>;
}

// What a section of the panel or one of its folders holds, folder by folder.
export function Shelf({id}:{id:string}){
  const {openPage,createCategory,editSchema}=useWorkspace(),editable=useSteady(useSchema().editable);
  const places=usePlaces(),{ready,items}=usePages(),{create}=usePageActions();
  const model=id.startsWith('model/'),own=places.find(place=>id.endsWith('folder/'+place.id)),sort=id.startsWith('model/group/')?id.slice(12) as DefinitionKind:undefined;
  const part:Part=model?'model':own?.kind==='drawings'||id==='section/drawings'?'drawings':'pages';
  const category=useDefined('category',model),relation=useDefined('relation',model),type=useDefined('type',model),field=useDefined('field',model),defined={category,relation,type,field};
  const key=(place:Place)=>(model?'model/':'')+'folder/'+place.id,go=(target:string)=>openPage({kind:'shelf',id:target});
  const known=!model?ready:sorts.every(kind=>defined[kind]);
  if(!known)return <div className="ls-empty" aria-busy="true"/>;
  const name=own?plain(own.name):sort?groups[sort]:titles[part];
  const pages=items.filter(entry=>Object.hasOwn(modes,entry.mode)&&partOf(places,entry)===part);

  // The grid of one folder, or nothing when it only holds other folders.
  function grid(folder:string|undefined,label:string):ReactNode{
    if(model){
      const kinds=sorts.map(kind=>[kind,(defined[kind]??[]).filter(item=>sort?kind===sort&&!item.folder:item.folder===folder)] as const).filter(([,list])=>list.length);
      return kinds.length?<ul className="lo-grid" aria-label={label}>{kinds.map(([kind,list])=><Definitions key={kind} kind={kind} items={list} alone={!!sort}/>)}</ul>:undefined;
    }
    const list=pages.filter(entry=>shelfOf(places,entry)===folder);
    return list.length?<ul className="lo-grid" aria-label={label}>{list.map(entry=>entry.mode==='drawing'?<Drawing key={entry.ref.id} entry={entry}/>:
      <Card key={entry.ref.id} icon={<PageIcon mode={entry.mode}/>} name={entry.name} note={modes[entry.mode].name} open={()=>openPage(entry.page)}/>)}</ul>:undefined;
  }
  const first=grid(own?.id,name),start=own?pathOf(places,own.id).length:0;
  const deeper=(parent:string|undefined):Place[]=>sort?[]:childrenOf(places,parent,own?.kind??(part==='model'?'categories':part)).flatMap(place=>[place,...deeper(place.id)]);
  const nested=deeper(own?.id).map(place=>({place,content:grid(place.id,plain(place.name))}));
  const bare=!first&&nested.every(item=>!item.content);
  const page=(mode:string)=>void create(mode,own?{folder:own.id}:{});
  const makers=part==='pages'?Object.keys(modes).filter(mode=>mode!=='drawing').map(mode=>({name:modes[mode].name,icon:<PageIcon mode={mode}/>,run:()=>page(mode)})):[];
  const tool=!editable?undefined:part==='drawings'?<Button onClick={()=>page('drawing')}><Plus size={15}/>New drawing</Button>:
    part==='pages'?<Menu label="New page" icon={<><Plus size={15}/>New page</>} commands={makers}/>:
    sort?<Button onClick={()=>editSchema(sort)}><Plus size={15}/>New {definitionKinds[sort].name.toLowerCase()}</Button>:<Button onClick={()=>createCategory(own?.id)}><Plus size={15}/>New category</Button>;
  const above=own||sort?[{name:titles[part],open:()=>model?openPage({kind:'schema'}):go('section/'+part)},
    ...pathOf(places,own?.parent).map(id=>{const place=places.find(item=>item.id===id)!;return {name:plain(place.name),open:()=>go(key(place))}})]:[];
  return <div className="lp-page lo-shelf">
    <PageHead name={name} icon={own?<Folder size={16}/>:sort?undefined:part==='pages'?<LayoutDashboard size={16}/>:undefined} kind={part==='model'?'schema':'drawing'}
      before={!!above.length&&<nav className="dw-path" aria-label="Where it lies">{above.map(({name,open},i)=><span key={i}><Button onClick={open}>{name}</Button><i>/</i></span>)}</nav>}>{tool}</PageHead>
    {bare&&<div className="lp-empty"><h2>Nothing here yet</h2></div>}
    {first}
    {nested.map(({place,content})=>{
      const path=pathOf(places,place.id).slice(start).map(id=>plain(places.find(item=>item.id===id)?.name)).join(' / ');
      // A folder that only leads to its own folders is named by them already.
      if(!content&&nested.some(item=>item.place.parent===place.id&&item.content))return null;
      return <section key={place.id} aria-label={path}><h2 className="lo-title"><button type="button" onClick={()=>go(key(place))}>{path}</button></h2>
        {content??(!bare&&<p className="lo-none">Empty folder</p>)}</section>;
    })}
  </div>;
}
