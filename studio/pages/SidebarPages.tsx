import {useEffect,useRef,useState} from 'react';
import {Ellipsis,Plus} from 'lucide-react';
import {Menu} from '../kit/Patterns';
import {Confirmation} from '../kit/Overlays';
import {useKept,useRequest,useWorkspace,useSteady} from '../entities/data';
import {useSchema} from '../schema/controls';
import {useStructures} from '../flow/roles';
import {modes,PageIcon,usePageActions,usePages,type Entry} from './data';

// Boards, dashboards and plans of the project, above its records.
export function SidebarPages({onVisit}:{onVisit:()=>void}){
  const {view,page,openPage}=useWorkspace();
  // A click right after a save is not lost while the project catches up.
  const {editable:now,project}=useSchema(),editable=useSteady(now);
  const {items,ready}=usePages();
  const {create,rename,duplicate,remove,reorder}=usePageActions();
  const {createProcess,createTree}=useStructures();
  const [naming,setNaming]=useState<string>();
  const [removing,setRemoving]=useState<Entry>();
  const [drag,setDrag]=useState<string>();
  const [over,setOver]=useState<string>();
  const suggested=useRequest(editable?{type:'proposals',limit:50}:undefined);
  const proposals=useKept(suggested?.data,project,suggested?.error)?.items,waiting=proposals?.filter(item=>item.state==='pending').length??0;
  const sheets=items.filter(item=>Object.hasOwn(modes,item.mode)&&item.mode!=='plan');
  function move(id:string,to:number){
    const from=sheets.findIndex(item=>item.ref.id===id);
    if(from<0||to<0||to>=sheets.length||from===to)return;
    const next=[...sheets];
    next.splice(to,0,...next.splice(from,1));
    void reorder(next);
  }
  function save(entry:Entry,text:string){
    setNaming(undefined);
    const name=text.trim();
    if(name&&name!==entry.name)void rename(entry.ref.id,name);
  }
  // The page that is open is never below the fold of a long list.
  const list=useRef<HTMLUListElement>(null),shown=view==='Page'?page?.id??page?.kind:undefined;
  useEffect(()=>{list.current?.querySelector('[aria-current=page]')?.scrollIntoView?.({block:'nearest'})},[shown,items.length,ready]);
  if(!ready)return null;
  return <section className="lb-pages" aria-label="Pages">
    <div className="lb-head"><h2>Pages</h2>
      {editable&&<Menu label="New page" icon={<Plus size={15}/>} commands={Object.entries(modes).map(([mode,{name}])=>({name,icon:<PageIcon mode={mode}/>,run:()=>{void create(mode);onVisit()}})).concat([{name:'Process',icon:<PageIcon kind="flow"/>,run:()=>{void createProcess();onVisit()}},{name:'Skill tree',icon:<PageIcon kind="tree"/>,run:()=>{void createTree();onVisit()}}])}/>}</div>
    <ul ref={list}>
      {items.map(entry=>{
        const {ref:{id},name}=entry,at=sheets.indexOf(entry);
        return <li key={id} className="lb-row" data-over={over===id||undefined} aria-current={view==='Page'&&page?.id===id?'page':undefined}
          draggable={editable&&at>=0&&naming!==id||undefined}
          onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',name);setDrag(id)}}
          onDragEnd={()=>{setDrag(undefined);setOver(undefined)}}
          onDragOver={event=>{if(drag&&at>=0&&drag!==id){event.preventDefault();if(over!==id)setOver(id)}}}
          onDrop={event=>{event.preventDefault();if(drag)move(drag,at);setDrag(undefined);setOver(undefined)}}>
          {naming===id?<span className="lb-name"><PageIcon mode={entry.mode} kind={entry.page.kind}/><input autoFocus aria-label={'Rename '+name} defaultValue={name} onFocus={event=>event.target.select()}
            onBlur={event=>save(entry,event.target.value)} onKeyDown={event=>{
              if(event.nativeEvent.isComposing)return;
              if(event.key==='Enter')event.currentTarget.blur();
              if(event.key==='Escape'){event.stopPropagation();event.currentTarget.value=name;event.currentTarget.blur()}
            }}/></span>:
            <button type="button" className="lb-name" onClick={()=>{openPage(entry.page);onVisit()}} onDoubleClick={()=>editable&&setNaming(id)}
              onKeyDown={event=>{
                if(!editable)return;
                if(event.key==='F2'){event.preventDefault();setNaming(id)}
                if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();setRemoving(entry)}
              }}><PageIcon mode={entry.mode} kind={entry.page.kind}/><span title={name}>{name}</span></button>}
          {editable&&<span className="lb-add"><Menu icon={<Ellipsis size={14}/>} label={'Actions for '+name} commands={[
            {name:'Rename',run:()=>setNaming(id)},...Object.hasOwn(modes,entry.mode)?[{name:'Duplicate',run:()=>void duplicate(entry)}]:[],
            ...at>0?[{name:'Move up',run:()=>move(id,at-1)}]:[],...at>=0&&at<sheets.length-1?[{name:'Move down',run:()=>move(id,at+1)}]:[],
            {name:'Delete',run:()=>setRemoving(entry)}]}/></span>}
        </li>;
      })}
      <li className="lb-row" aria-current={view==='Page'&&page?.kind==='schema'?'page':undefined}>
        <button type="button" className="lb-name" onClick={()=>{openPage({kind:'schema'});onVisit()}}><PageIcon kind="schema"/><span>Data model</span></button></li>
      {!!proposals?.length&&<li className="lb-row" aria-current={view==='Page'&&page?.kind==='proposals'?'page':undefined}>
        <button type="button" className="lb-name" onClick={()=>{openPage({kind:'proposals'});onVisit()}}><PageIcon kind="proposals"/><span>Suggestions</span>{!!waiting&&<small aria-label={waiting+' waiting'}>{waiting}</small>}</button></li>}</ul>
    {removing&&<Confirmation title="Delete this page?" action="Delete page" onCancel={()=>setRemoving(undefined)}
      onConfirm={()=>{void remove(removing);setRemoving(undefined)}}><p>{removing.mode==='plan'?'Delete '+removing.name+' and its tasks?':removing.mode==='flow'?'Delete '+removing.name+' and its steps?':removing.mode==='tree'?'Delete '+removing.name+' and its skills?':'Delete '+removing.name+'? The records on it stay in the project.'} You can undo it.</p></Confirmation>}
  </section>;
}
