import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {Check,Circle,CircleAlert,CircleCheck,CircleDashed,CircleDot,CalendarRange,Eye,Link2,List,Lock,Network,Plus,SquareKanban,Trash2,X} from 'lucide-react';
import {Button,Combobox,DateInput,Field,MultiSelect} from '../kit/Controls';
import {PlainText} from '../entities/PlainText';
import {RadioGroup} from '../kit/Inputs';
import {Diagram,type DiagramEdge,type DiagramNode} from '../kit/Diagram';
import {Glyph} from '../entities/Picture';
import {useAll,useFaces,useKept,useRequest,useSteady,useWindow,useWorkspace,More} from '../entities/data';
import {TextField,useSchema} from '../schema/controls';
import {SidePanel,SideLink} from '../entities/SidePanel';
import {Group} from '../kit/Group';
import {Confirmation} from '../kit/Overlays';
import {Lanes,type Card} from '../views/Lanes';
import {Timeline,type Span} from '../views/Timeline';
import {scales,type Scale} from '../views/scheduleModel';
import {Missing} from '../pages/Board';
import {PageHead} from '../pages/PageHead';
import {RecordPicker} from '../pages/Pickers';
import {newId,usePageEdit} from '../pages/data';
import type {Blocker,StoredTask,Task,TaskState,TaskStatus} from '../pages/types';
import './planning.css';

export const statuses:Record<TaskStatus,{name:string,icon:ReactNode}>={
  todo:{name:'To do',icon:<Circle size={16}/>},doing:{name:'In progress',icon:<CircleDot size={16}/>},
  review:{name:'In review',icon:<Eye size={16}/>},done:{name:'Done',icon:<CircleCheck size={16}/>}
};
const filters:{id:'all'|TaskState,name:string}[]=[{id:'all',name:'All'},{id:'ready',name:'Ready'},{id:'blocked',name:'Blocked'},{id:'review',name:'Review'},{id:'done',name:'Done'}];
type Names=(plan:string|undefined,task:string|undefined)=>string|undefined;
// Every reason is a sentence about work, so nobody has to know the rules.
export function explain(state:TaskState,blockers:Blocker[],names:Names){
  if(state==='cyclic')return 'Waits for itself through other tasks. Remove one of the links.';
  const waits=blockers.filter(item=>item.reason==='incomplete').map(item=>names(item.plan,item.task)??'another task');
  const other=new Set(blockers.map(item=>item.reason));
  return [waits.length&&'Waiting for '+waits.slice(0,3).join(', ')+(waits.length>3?' and '+(waits.length-3)+' more':''),
    other.has('cycle')&&'Waits for tasks that block each other',other.has('owner')&&'Nobody is responsible yet',
    other.has('missing')&&'A task it needs was deleted',other.has('restricted')&&'Waits for work you have no access to']
    .filter(Boolean).join('. ');
}
const day=(text:string)=>new Date(text+'T00:00').toLocaleDateString(undefined,{day:'numeric',month:'short'});
export const overdue=(task:{due:string|null,status:string},today=new Date().toISOString().slice(0,10))=>!!task.due&&task.status!=='done'&&task.due.slice(0,10)<today;
type Stored={tasks?:StoredTask[]};
// Every plan opens in the view this person left it in.
const planViews=['list','links','board','timeline'] as const;
type PlanView=typeof planViews[number];
const viewKey=(id:string)=>'lore.plan/'+id;
function lastView(id:string):PlanView{
  try{const kept=localStorage.getItem(viewKey(id));return planViews.find(view=>view===kept)??'list'}catch{return 'list'}
}
function keepView(id:string,view:PlanView){try{localStorage.setItem(viewKey(id),view)}catch{/* Storage can be refused. */}}

export function Plan({id}:{id:string}){
  const {project,...schema}=useSchema(),editable=useSteady(schema.editable);
  const {onSelect,openPage}=useWorkspace();
  const edit=usePageEdit(id);
  const [filter,setFilter]=useState<'all'|TaskState>('all');
  const [mode,turn]=useState(()=>lastView(id));
  const setMode=(next:PlanView)=>{turn(next);keepView(id,next)};
  const [moving,setMoving]=useState<{task:Task,status:TaskStatus}>();
  const [scale,setScale]=useState<Scale>('month');
  const [picked,pick]=useState<string>();
  const [early,setEarly]=useState<Record<string,Partial<Task>>>({});
  const [title,setTitle]=useState<string>();
  const list=useWindow({type:'planReady',planId:id,state:filter==='all'?undefined:filter,limit:mode==='list'?50:100} as const);
  const data=useKept(list.data,project+'/'+id+'/'+filter+mode,list.error);
  const whole=useAll({type:'planReady',planId:id,limit:100} as const);
  const all=useKept(whole?.data,project+'/'+id,whole?.error);
  const plans=useRequest({type:'plans',limit:100}),planNames=new Map(plans?.data?.items.map(item=>[item.ref.id,item.name]));
  const known=useMemo(()=>new Map(all?.items.map(task=>[task.id,task])),[all]);
  // A change stays in sight until the project has it. An answer to one edit
  // says nothing about the next one, which is still on its way.
  const sending=useRef(new Map<string,number>()),latest=useRef(known);
  latest.current=known;
  useEffect(()=>{setEarly(old=>Object.fromEntries(Object.entries(old).filter(([task])=>sending.current.has(task))))},[whole?.data?.revision]);
  const names:Names=(plan,task)=>plan===id?known.get(task??'')?.title:plan&&planNames.has(plan)?'a task of '+planNames.get(plan):undefined;
  const targets=[...new Set(all?.items.flatMap(task=>task.targets.map(ref=>ref.id)))].slice(0,100);
  const records=useRequest(targets.length?{type:'page',ids:targets}:undefined);
  const found=useKept(records?.data,project+'/'+id,records?.error);
  const recordNames=new Map(found?.items.map(item=>[item.ref.id,item.name??'Untitled']));
  const {faces}=useFaces(targets);
  if(/NOT_FOUND/.test(whole?.error??''))return <Missing kind="plan"/>;
  if(!all)return <div className="ls-empty" aria-busy="true"/>;
  const now=(task:Task):Task=>({...task,...early[task.id]});
  const items=(data?.items??[]).map(now);
  const chosen=picked?known.get(picked):undefined;
  function patch(task:string,change:Partial<StoredTask>,shown?:Partial<Task>){
    setEarly(old=>({...old,[task]:{...old[task],...shown??change as Partial<Task>}}));
    sending.current.set(task,(sending.current.get(task)??0)+1);
    return edit(doc=>({...doc,tasks:((doc as Stored).tasks??[]).map(item=>{
      if(item.id!==task)return item;
      const next={...item,...change};
      for(const key of Object.keys(change))if(next[key]===undefined||next[key]==='')delete next[key];
      return next;
    })})).then(done=>{
      const left=sending.current.get(task)!-1;
      if(left)sending.current.set(task,left);else sending.current.delete(task);
      // The new list may have come before this answer.
      setEarly(old=>{
        const {[task]:mine,...rest}=old,now=latest.current.get(task) as Record<string,unknown>|undefined;
        return !done||!left&&mine&&now&&Object.entries(mine).every(([key,value])=>JSON.stringify(value??null)===JSON.stringify(now[key]??null))?rest:old;
      });
    });
  }
  function add(){
    const text=title?.trim();
    if(!text){setTitle(undefined);return}
    const task=newId('task');
    void edit(doc=>({...doc,tasks:[...(doc as Stored).tasks??[],{id:task,title:text,status:'todo'}]}));
    setTitle('');
  }
  function remove(task:string){
    pick(undefined);
    // Whoever waited for it stops waiting for nothing.
    void edit(doc=>({...doc,tasks:((doc as Stored).tasks??[]).filter(item=>item.id!==task).map(item=>item.requires?
      {...item,requires:item.requires.filter(need=>need!==task&&!(need&&typeof need==='object'&&(need as {plan?:string,task?:string}).plan===id&&(need as {task?:string}).task===task))}:item)}),'Task deleted');
  }
  const need=(task:Task,ids:string[])=>patch(task.id,{requires:[...ids,...task.requires.filter(item=>item.plan!==id)]},
    {requires:[...ids.map(other=>({plan:id,task:other})),...task.requires.filter(item=>item.plan!==id)]});
  const done=all.items.filter(task=>now(task).status==='done').length;
  const state=(task:Task)=>task.state!=='done'&&task.status==='done'?'done':task.state;
  const icon=(task:Task)=>state(task)==='blocked'?<Lock size={14}/>:state(task)==='cyclic'?<CircleAlert size={14}/>:null;
  const waiting=(task:Task)=>explain(task.state,task.status==='done'?[]:task.blockers,names);
  const boxes=all.items.map(now).map((task):DiagramNode=>({id:task.id,width:216,height:58,label:task.title+', '+statuses[task.status].name,
    tone:state(task)==='done'?'quiet':state(task)==='cyclic'?'error':state(task)==='ready'?'ready':undefined,
    content:<span className="lt-box" data-state={state(task)}><i>{icon(task)??statuses[task.status].icon}</i><span><strong>{task.title}</strong>
      <small>{[task.owner??'No owner',task.due&&day(task.due.slice(0,10))].filter(Boolean).join(' · ')}</small></span></span>}));
  const lines=all.items.flatMap(task=>now(task).requires.filter(item=>item.plan===id&&known.has(item.task)).map((item):DiagramEdge=>
    ({id:item.task+'/'+task.id,from:item.task,to:task.id,tone:task.state==='cyclic'&&known.get(item.task)!.state==='cyclic'?'error':undefined})));
  const head=<PageHead id={id} name={all.plan.name} kind="plan" mode="plan">
    <div className="lt-switch" role="group" aria-label="Plan view"><Button aria-pressed={mode==='list'} onClick={()=>setMode('list')}><List size={15}/>List</Button>
      <Button aria-pressed={mode==='links'} onClick={()=>setMode('links')}><Network size={15}/>Order of work</Button>
      <Button aria-pressed={mode==='board'} onClick={()=>setMode('board')}><SquareKanban size={15}/>Kanban</Button><Button aria-pressed={mode==='timeline'} onClick={()=>setMode('timeline')}><CalendarRange size={15}/>Dates</Button></div></PageHead>;
  const details=chosen&&<Details key={chosen.id} task={now(chosen)} all={all.items} editable={editable} close={()=>pick(undefined)} patch={change=>void patch(chosen.id,change)}
    needs={ids=>void need(now(chosen),ids)} remove={()=>remove(chosen.id)} waiting={waiting(now(chosen))} others={now(chosen).requires.filter(item=>item.plan!==id).map(item=>names(item.plan,item.task)??'a task of another plan')}
    recordNames={recordNames} faces={faces} open={ref=>onSelect(ref)}/>;
  // One head for every view: only what is below it changes.
  const page=(body:ReactNode,more?:ReactNode)=><div className="lp-page ly-page">{head}{mode==='timeline'&&<div className="lt-scale"><RadioGroup segmented label="Scale" value={scale} options={(Object.keys(scales) as Scale[]).map(key=>({id:key,name:scales[key].name}))} onChange={value=>setScale(value as Scale)}/></div>}<div className="lt-view">{body}</div>{details}{more}</div>;
  if(mode==='links')return page(<div className="lp-canvas">
    <Diagram label="Order of work" nodes={boxes} edges={lines} selected={picked} onSelect={pick} onConnect={editable?(from,to)=>{
      const task=to&&known.get(to);
      if(!task)return;
      const own=now(task).requires.filter(item=>item.plan===id).map(item=>item.task);
      if(!own.includes(from))void need(now(task),[...own,from]);
    }:undefined}/>
    {!boxes.length&&<div className="lp-note"><h2>No tasks yet</h2><p>Add tasks in the list, then connect them here.</p></div>}</div>);
  const tasks=all.items.map(now),tone=(task:Task)=>state(task)==='done'?'done':overdue(task)?'late':state(task)==='blocked'?'blocked':undefined;
  const facts=(task:Task)=>[task.due&&day(task.due.slice(0,10)),task.owner].filter((text):text is string=>!!text);
  if(mode==='board'||mode==='timeline')return page(mode==='board'?<Lanes noun="task" editable={editable} selected={picked} lanes={(Object.keys(statuses) as TaskStatus[]).map(id=>({id,name:statuses[id].name,value:id}))} onOpen={pick}
      onAdd={(lane,text)=>{const id=newId('task');void edit(doc=>({...doc,tasks:[...(doc as Stored).tasks??[],{id,title:text,status:lane.id as TaskStatus}]}))}}
      onMove={(id,lane)=>{
        const task=now(known.get(id)!),status=lane.id as TaskStatus;
        // Work that waits for something can still be moved, but not by accident.
        if(status!=='todo'&&task.status==='todo'&&(task.state==='blocked'||task.state==='cyclic')&&waiting(task))setMoving({task,status});else void patch(id,{status});
      }}
      cards={tasks.map((task):Card=>({id:task.id,name:task.title,lane:task.status,facts:facts(task),tone:tone(task),note:waiting(task)&&<>{icon(task)}{waiting(task)}</>}))}/>:
      <Timeline scale={scale} editable={editable} ends={false} selected={picked} onOpen={pick} onChange={(id,{start})=>void patch(id,{due:start})}
        items={tasks.map((task):Span=>({id:task.id,name:[task.title,task.owner].filter(Boolean).join(' · '),start:task.due??undefined,tone:tone(task)}))}/>,
    moving&&<Confirmation title={'Start “'+moving.task.title+'” now?'} action="Move anyway" onCancel={()=>setMoving(undefined)} onConfirm={()=>{void patch(moving.task.id,{status:moving.status});setMoving(undefined)}}>
      <p>{waiting(moving.task)}.</p></Confirmation>);
  return page(<div className="lt-main">
    <div className="lt-bar"><RadioGroup segmented label="Show" options={filters} value={filter} onChange={value=>setFilter(value as typeof filter)}/>
      {!!all.items.length&&<span className="lt-progress" role="img" aria-label={done+' of '+all.items.length+' done'}><i style={{width:100*done/all.items.length+'%'}}/></span>}
      {!!all.items.length&&<small>{done} of {all.items.length} done</small>}</div>
    <ul className="lt-list" aria-label="Tasks">{items.map(task=>{
      const text=waiting(task);
      return <li key={task.id} data-state={state(task)} aria-current={picked===task.id||undefined}>
        <Combobox label={'Status of '+task.title} value={task.status} disabled={!editable} options={(Object.keys(statuses) as TaskStatus[]).map(key=>({id:key,name:statuses[key].name}))} onChange={status=>void patch(task.id,{status})}/>
        <button type="button" className="lt-title" onClick={()=>pick(picked===task.id?undefined:task.id)}><strong>{task.title}</strong>{text&&<small>{icon(task)}{text}</small>}</button>
        {!!task.targets.length&&<span className="lt-targets">{task.targets.slice(0,3).map(ref=><Button key={ref.id} title={recordNames.get(ref.id)} aria-label={'Open '+(recordNames.get(ref.id)??'record')} onClick={()=>onSelect(ref.id)}>
          <Glyph face={faces.get(ref.id)}/><span>{recordNames.get(ref.id)??'…'}</span></Button>)}{task.targets.length>3&&<small>+{task.targets.length-3}</small>}</span>}
        <span className="lt-owner" data-empty={!task.owner||undefined}>{task.owner??'No owner'}</span>
        <span className="lt-due" data-late={overdue(task)||undefined}>{task.due?day(task.due.slice(0,10)):''}</span></li>;
    })}
      {editable&&filter==='all'&&<li className="lt-new">{title===undefined?<Button onClick={()=>setTitle('')}><Plus size={15}/>Add task</Button>:
        <><CircleDashed size={16}/><PlainText label="New task" placeholder="What has to be done?" value={title} onChange={setTitle} onBlur={add}
          onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if(event.key==='Enter')add();if(event.key==='Escape'){event.stopPropagation();setTitle(undefined)}}}/></>}</li>}
    </ul>
    {data&&!items.length&&filter!=='all'&&<p className="lt-empty">{filter==='ready'?'Nothing is ready. Finish what blocks the next tasks, or give them an owner.':'No tasks here.'}</p>}
    <More previous={list.previous} next={list.next} label="tasks"/></div>);
}

function Details({task,all,editable,close,patch,needs,remove,waiting,others,recordNames,faces,open}:{task:Task,all:Task[],editable:boolean,close:()=>void,patch:(change:Partial<StoredTask>)=>void,
  needs:(ids:string[])=>void,remove:()=>void,waiting:string,others:string[],recordNames:Map<string,string>,faces:ReturnType<typeof useFaces>['faces'],open:(id:string)=>void}){
  const {project}=useSchema();
  const [owner,setOwner]=useState(task.owner??'');
  const [adding,setAdding]=useState(false);
  const own=task.requires.map(item=>item.task).filter(need=>all.some(other=>other.id===need));
  const people=[...new Set(all.map(item=>item.owner).filter((name):name is string=>!!name))];
  const enter=(event:React.KeyboardEvent<HTMLInputElement>)=>{if(event.key==='Enter')event.currentTarget.blur()};
  return <SidePanel label={'Task '+task.title} kind="Task" icon={statuses[task.status].icon} name={task.title} noun="Title" rename={editable?title=>patch({title}):undefined} close={close}
    actions={editable&&<Button variant="icon" aria-label="Delete task" title="Delete task" onClick={remove}><Trash2 size={16}/></Button>}>
    {waiting&&<p className="lt-why"><Lock size={14}/>{waiting}</p>}
    <fieldset className="la-form" disabled={!editable}>
      <Field label="Status"><Combobox label="Status" value={task.status} options={(Object.keys(statuses) as TaskStatus[]).map(key=>({id:key,name:statuses[key].name}))} onChange={status=>patch({status:status as TaskStatus})}/></Field>
      <TextField label="Owner" value={owner} list="lt-people" placeholder="Who does it" onChange={setOwner} onKeyDown={enter} onBlur={()=>{if(owner.trim()!==(task.owner??''))patch({owner:owner.trim()||undefined})}}/>
      <datalist id="lt-people">{people.map(name=><option key={name} value={name}/>)}</datalist>
      <DateInput label="Due" value={task.due?.slice(0,10)??''} onChange={due=>patch({due:due||undefined})}/>
      <div className="lk-field"><span className="lk-label">After</span><MultiSelect label="After" placeholder="Starts right away" value={own}
        options={all.filter(item=>item.id!==task.id).map(item=>({id:item.id,name:item.title}))} onChange={needs}/></div>
    </fieldset>
    {!!others.length&&<p>Also waits for {others.join(', ')}.</p>}
    <Group id="task/records" title="Records" count={task.targets.length} action={editable&&<Button className="la-add" onClick={()=>setAdding(true)}><Plus size={14}/>Add records</Button>}>
      <div role="list">{task.targets.map(ref=>{const name=recordNames.get(ref.id)??'…';return <SideLink key={ref.id} name={name} icon={<Glyph face={faces.get(ref.id)}/>} open={()=>open(ref.id)}>
        {editable&&<Button variant="icon" aria-label={'Remove '+name} title="Remove" onClick={()=>patch({targets:task.targets.filter(item=>item!==ref)})}><X size={14}/></Button>}</SideLink>})}</div></Group>
    {editable&&task.status!=='done'&&<Button variant="secondary" className="lt-finish" onClick={()=>patch({status:'done'})}><Check size={15}/>Mark as done</Button>}
    {adding&&<RecordPicker present={task.targets.map(ref=>ref.id)} onPick={ids=>patch({targets:[...task.targets,...ids.map(id=>({project,id}))]})} close={()=>setAdding(false)}/>}
  </SidePanel>;
}
