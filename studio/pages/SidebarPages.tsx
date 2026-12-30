import {useEffect,useRef,useState,type DragEvent,type ReactNode} from 'react';
import {ChevronDown,ChevronRight,Ellipsis,Folder,FolderOpen,Plus} from 'lucide-react';
import {Menu} from '../kit/Patterns';
import {Confirmation} from '../kit/Overlays';
import {useKept,useRequest,useWorkspace,useSteady} from '../entities/data';
import {useSchema} from '../schema/controls';
import {accepts,childrenOf,pathOf,type Place,type Subject,type Target} from '../places/model';
import {usePlaceActions,usePlaces} from '../places/usePlaces';
import {MoveDialog,type Destination} from '../places/MoveDialog';
import {useStructures} from '../flow/roles';
import {useDrawnGroups} from './Overview';
import type {PageKind} from './types';
import {modes,PageIcon,usePageActions,usePages,type Entry} from './data';

// Folders start open. The closed ones stay closed until the project is left.
const folded=new Map<string,string[]>();

// The overview, boards, dashboards and plans of the project, above its records.
// Processes and skill trees have one shared page each. Every single one is a
// record and stands in the tree below, not here too.
export function SidebarPages({onVisit}:{onVisit:()=>void}){
  const {view,page,openPage}=useWorkspace();
  // A click right after a save is not lost while the project catches up.
  const {editable:now,project}=useSchema(),editable=useSteady(now);
  const {items:all,ready}=usePages(),items=all.filter(item=>Object.hasOwn(modes,item.mode));
  const {create,rename,duplicate,remove,reorder}=usePageActions();
  const {createProcess,createTree}=useStructures();
  const flows=useDrawnGroups('flow'),trees=useDrawnGroups('tree');
  const fixed=(kind:PageKind,name:string)=><li className="lb-row" aria-current={view==='Page'&&page?.kind===kind?'page':undefined}>
    <button type="button" className="lb-name" onClick={()=>{openPage({kind});onVisit()}}><PageIcon kind={kind}/><span title={name}>{name}</span></button></li>;
  const [naming,setNaming]=useState<string>();
  const [removing,setRemoving]=useState<Entry>();
  const [drag,setDrag]=useState<Subject>();
  const [moving,setMoving]=useState<Subject>(),[dropping,setDropping]=useState<Place>();
  const placing=usePlaceActions(),places=usePlaces().filter(item=>item.kind==='pages');
  const [closed,setClosed]=useState(folded.get(project)??[]);
  // A slow save must not bring back a folder that was closed meanwhile.
  const keep=(change:(closed:string[])=>string[])=>{const next=change(folded.get(project)??[]);folded.set(project,next);setClosed(next)};
  const unfold=(folder?:string)=>keep(closed=>closed.filter(id=>!pathOf(places,folder).includes(id)));
  const [over,setOver]=useState<string>();
  const suggested=useRequest(editable?{type:'proposals',limit:50}:undefined);
  const proposals=useKept(suggested?.data,project,suggested?.error)?.items,waiting=proposals?.filter(item=>item.state==='pending').length??0;
  const sheets=items.filter(item=>item.mode!=='plan');
  const siblings=(entry:Entry)=>sheets.filter(item=>item.folder===entry.folder);
  function move(id:string,before:Entry,after=false){
    const next=sheets.filter(item=>item.ref.id!==id),entry=sheets.find(item=>item.ref.id===id);
    if(!entry||next.length===sheets.length||id===before.ref.id)return;
    next.splice(next.indexOf(before)+Number(after),0,entry);
    void reorder(next,{id,folder:before.folder});
  }
  const top:Target={name:'Pages'},into=(place:Place):Target=>({folder:place.id,name:place.name});
  const fits=(to:Target)=>!!drag&&accepts(places,drag,to);
  function put(item:Subject,to:Target,name?:string){
    setDrag(undefined);setOver(undefined);unfold(to.folder);
    void placing.move([item],to,name);
  }
  const receive=(key:string,to:Target)=>({
    onDragOver:(event:DragEvent)=>{if(fits(to)){event.preventDefault();event.stopPropagation();if(over!==key)setOver(key)}},
    onDrop:(event:DragEvent)=>{event.preventDefault();event.stopPropagation();if(drag&&fits(to))put(drag,to);setDrag(undefined);setOver(undefined)}
  });
  async function addPlace(parent?:string){
    const id=await placing.create('pages',undefined,parent);
    if(!id)return;
    unfold(parent);
    setNaming(id);
  }
  function destinations(item:Subject):Destination[]{
    const here=item.type==='folder'?places.find(place=>place.id===item.id)?.parent:items.find(page=>page.ref.id===item.id)?.folder;
    const list:Destination[]=[{key:'top',name:'Pages',depth:0,icon:<PageIcon kind="home"/>,target:top,here:!here}];
    (function visit(found:Place[],depth:number){for(const place of found){
      if(accepts(places,item,into(place)))list.push({key:place.id,name:place.name,depth,icon:<Folder size={15}/>,target:into(place),here:here===place.id});
      visit(childrenOf(places,place.id,'pages'),depth+1);
    }})(childrenOf(places,undefined,'pages'),1);
    return list;
  }
  const creators=(folder?:string)=>[...Object.entries(modes).map(([mode,{name}])=>({name,icon:<PageIcon mode={mode}/>,run:()=>{void create(mode,{...folder&&{folder}});onVisit()}})),
    ...folder?[]:[{name:'Process',icon:<PageIcon kind="flow"/>,run:()=>{void createProcess();onVisit()}},{name:'Skill tree',icon:<PageIcon kind="tree"/>,run:()=>{void createTree();onVisit()}}],
    {name:folder?'Folder inside':'Folder',icon:<Folder size={15}/>,run:()=>void addPlace(folder)}];
  const field=(name:string,done:(text:string)=>void)=><input autoFocus aria-label={'Rename '+name} defaultValue={name} onFocus={event=>event.target.select()}
    onBlur={event=>done(event.target.value)} onKeyDown={event=>{
      if(event.nativeEvent.isComposing)return;
      if(event.key==='Enter')event.currentTarget.blur();
      if(event.key==='Escape'){event.stopPropagation();event.currentTarget.value=name;event.currentTarget.blur()}
    }}/>;
  function save(entry:Entry,text:string){
    setNaming(undefined);
    const name=text.trim();
    if(name&&name!==entry.name)void rename(entry.ref.id,name);
  }
  // The page that is open is never below the fold of a long list.
  const list=useRef<HTMLUListElement>(null),shown=view==='Page'?page?.id??page?.kind:undefined;
  useEffect(()=>{list.current?.querySelector('[aria-current=page]')?.scrollIntoView?.({block:'nearest'})},[shown,items.length,ready]);
  if(!ready)return null;
  function level(folder:string|undefined,depth:number):ReactNode[]{
    return [...childrenOf(places,folder,'pages').map(place=>shelf(place,depth)),
      ...items.filter(item=>(places.some(place=>place.id===item.folder)?item.folder:undefined)===folder).map(item=>row(item,depth))];
  }
  function shelf(place:Place,depth:number):ReactNode{
    const {id,name}=place,open=!closed.includes(id),own:Subject={type:'folder',id,name};
    const flip=()=>keep(closed=>open?[...closed,id]:closed.filter(other=>other!==id));
    return [<li key={id} className="lb-row" data-folder style={{paddingLeft:12+14*depth}} data-over={over===id||undefined} draggable={editable&&naming!==id||undefined}
      onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',name);setDrag(own)}}
      onDragEnd={()=>{setDrag(undefined);setOver(undefined)}} {...receive(id,into(place))}>
      {naming===id?<span className="lb-name"><FolderOpen size={15}/>{field(name,text=>{setNaming(undefined);const next=text.trim();if(next&&next!==name)void placing.rename(id,next)})}</span>:
        <button type="button" className="lb-name" aria-expanded={open} aria-label={name} onClick={flip} onKeyDown={event=>{
          if(!editable)return;
          if(event.key==='F2'){event.preventDefault();setNaming(id)}
          if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();setDropping(place)}
        }}>{open?<FolderOpen size={15}/>:<Folder size={15}/>}<span title={name}>{name}</span>{open?<ChevronDown size={12}/>:<ChevronRight size={12}/>}</button>}
      {editable&&<><span className="lb-add"><Menu icon={<Plus size={14}/>} label={'Create inside '+name} commands={creators(id)}/></span>
        <span className="lb-add"><Menu icon={<Ellipsis size={14}/>} label={'Actions for '+name} commands={[{name:'New folder inside',run:()=>void addPlace(id)},{name:'Rename',run:()=>setNaming(id)},
          {name:'Move to…',run:()=>setMoving(own)},{name:'Delete folder',run:()=>setDropping(place)}]}/></span></>}
    </li>,...open?level(id,depth+1):[]];
  }
  function row(entry:Entry,depth:number):ReactNode{
    const {ref:{id},name}=entry,own:Subject={type:'page',id,name},near=siblings(entry),at=near.indexOf(entry);
    return <li key={id} className="lb-row" style={{paddingLeft:12+14*depth}} data-over={over===id||undefined} aria-current={view==='Page'&&page?.id===id?'page':undefined}
      draggable={editable&&naming!==id||undefined}
      onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',name);setDrag(own)}}
      onDragEnd={()=>{setDrag(undefined);setOver(undefined)}}
      onDragOver={event=>{if(drag?.type==='page'&&at>=0&&drag.id!==id&&sheets.some(item=>item.ref.id===drag.id)){event.preventDefault();event.stopPropagation();if(over!==id)setOver(id)}}}
      onDrop={event=>{
        event.preventDefault();event.stopPropagation();
        const from=sheets.findIndex(item=>item.ref.id===drag?.id);
        if(drag?.type==='page'&&at>=0)move(drag.id,entry,from>=0&&from<sheets.indexOf(entry)&&sheets[from].folder===entry.folder);
        setDrag(undefined);setOver(undefined);
      }}>
      {naming===id?<span className="lb-name"><PageIcon mode={entry.mode} kind={entry.page.kind}/>{field(name,text=>save(entry,text))}</span>:
        <button type="button" className="lb-name" onClick={()=>{openPage(entry.page);onVisit()}} onDoubleClick={()=>editable&&setNaming(id)}
          onKeyDown={event=>{
            if(!editable)return;
            if(event.key==='F2'){event.preventDefault();setNaming(id)}
            if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();setRemoving(entry)}
          }}><PageIcon mode={entry.mode} kind={entry.page.kind}/><span title={name}>{name}</span></button>}
      {editable&&<span className="lb-add"><Menu icon={<Ellipsis size={14}/>} label={'Actions for '+name} commands={[
        {name:'Rename',run:()=>setNaming(id)},{name:'Duplicate',run:()=>void duplicate(entry)},{name:'Move to…',run:()=>setMoving(own)},
        ...at>0?[{name:'Move up',run:()=>move(id,near[at-1])}]:[],...at>=0&&at<near.length-1?[{name:'Move down',run:()=>move(id,near[at+1],true)}]:[],
        {name:'Delete',run:()=>setRemoving(entry)}]}/></span>}
    </li>;
  }
  return <section className="lb-pages" aria-label="Pages">
    <div className="lb-head" data-over={over==='top'||undefined} {...receive('top',top)} onDragLeave={()=>{if(over==='top')setOver(undefined)}}><h2>Pages</h2>
      {editable&&<Menu label="New page" icon={<Plus size={15}/>} commands={creators()}/>}</div>
    <ul ref={list}>
      {fixed('home','Overview')}
      {level(undefined,0)}
      {!!trees.groups.length&&fixed('trees',trees.name)}
      {!!flows.groups.length&&fixed('flows',flows.name)}
      {fixed('schema','Data model')}
      {!!proposals?.length&&<li className="lb-row" aria-current={view==='Page'&&page?.kind==='proposals'?'page':undefined}>
        <button type="button" className="lb-name" onClick={()=>{openPage({kind:'proposals'});onVisit()}}><PageIcon kind="proposals"/><span>Suggestions</span>{!!waiting&&<small aria-label={waiting+' waiting'}>{waiting}</small>}</button></li>}</ul>
    {moving&&<MoveDialog title={'Move '+moving.name} destinations={destinations(moving)} close={()=>setMoving(undefined)}
      onMove={to=>put(moving,to)} onCreate={name=>put(moving,top,name)}/>}
    {dropping&&<Confirmation title="Delete this folder?" action="Delete folder" onCancel={()=>setDropping(undefined)}
      onConfirm={()=>{void placing.remove(dropping);setDropping(undefined)}}><p>Everything in {dropping.name} stays in the project and moves one level up. You can undo it.</p></Confirmation>}
    {removing&&<Confirmation title="Delete this page?" action="Delete page" onCancel={()=>setRemoving(undefined)}
      onConfirm={()=>{void remove(removing);setRemoving(undefined)}}><p>{removing.mode==='plan'?'Delete '+removing.name+' and its tasks?':'Delete '+removing.name+'? The records on it stay in the project.'} You can undo it.</p></Confirmation>}
  </section>;
}
