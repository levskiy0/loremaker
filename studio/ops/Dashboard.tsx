import {useEffect,useRef,useState,type CSSProperties,type KeyboardEvent,type ReactNode} from 'react';
import {Activity,ArrowUpRight,ChartColumn,ChartColumnBig,Hash,LayoutDashboard,ListChecks,Plus,Rows3,Send,Settings2,Sigma,TriangleAlert,Waypoints} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Menu} from '../kit/Patterns';
import {DefinitionPicker,useNames,useSchema} from '../schema/controls';
import {SideLink,SidePanel} from '../entities/SidePanel';
import {passing,settled,useKept,useRequest,useSteady,useWorkspace} from '../entities/data';
import {Missing} from '../pages/Board';
import {PageHead} from '../pages/PageHead';
import {usePageEdit,usePages} from '../pages/data';
import {bindingsOf,useColumns} from '../views/Schedule';
import {readable} from '../views/scheduleModel';
import type {Widget,WidgetItem,WidgetKind} from '../pages/types';
import {ActionReview} from './ActionReview';
import {WidgetBody,Level} from './WidgetBody';
import {WidgetEditor} from './WidgetEditor';
import {amount,complete,fresh,inSlice,kindNames,lacks,resized,starter,titleOf,widthOf,widths,type Answer,type Slice} from './widgets';
import './ops.css';

const icons:Record<WidgetKind,typeof Hash>={count:Hash,sum:Sigma,status:ChartColumn,trend:ChartColumnBig,list:Rows3,approvals:ListChecks,graph:Waypoints};
const iconOf=(widget:Widget,size=15)=>{const Icon=widget.binding.outbox?Send:widget.binding.connector?Activity:icons[widget.kind]??Hash;return <Icon size={size}/>};
type Side={type:'settings',id:string}|{type:'records',id:string,slice?:Slice}|{type:'action',id:string};

export function Dashboard({id}:{id:string}){
  const {project,client,...schema}=useSchema(),editable=useSteady(schema.editable);
  const {openPage,selection,update,notice}=useWorkspace();
  const query=useRequest({type:'sheet',ref:{project,id}}),sheet=useKept(query?.data?.sheet,project+'/'+id,query?.error);
  const edit=usePageEdit(id),pages=usePages();
  const [draft,setDraft]=useState<Widget[]>(),[side,setSide]=useState<Side>(),[deciding,setDeciding]=useState<string>(),[held,hold]=useState<string>();
  const outside=useOutside(),connectors=useKept(outside.read?.data,project,outside.read?.error)?.items??[];
  const stored=(sheet?.view as {widgets?:Widget[]}|undefined)?.widgets,widgets=draft??(Array.isArray(stored)?stored:[]);
  // An answer to an earlier change must not bring the old layout back.
  const [writing,count]=useState(0),revision=query?.data?.revision,seen=useRef(revision);
  useEffect(()=>{
    const moved=!!revision&&seen.current!==revision;
    if(revision)seen.current=revision;
    if(draft&&(stable(stored)===stable(draft)||!writing&&moved))setDraft(undefined);
  },[revision,writing,draft]);
  if(/NOT_FOUND/.test(query?.error??'')&&!sheet)return <Missing/>;
  if(!sheet)return <div className="ls-empty" aria-busy="true"/>;

  // Each change is made on the latest stored list, so two quick ones both stay.
  function write(change:(list:Widget[])=>Widget[],done?:string){
    setDraft(old=>change(old??widgets));
    count(n=>n+1);
    void edit(doc=>{const {view}=doc as unknown as {view:{widgets?:Widget[]}};return {...doc,view:{...view,widgets:change(view.widgets??[])}} as typeof doc},done).then(ok=>{count(n=>n-1);if(!ok)setDraft(undefined)});
  }
  const show=(next?:Side)=>{if(selection)openPage({kind:'dashboard',id});setSide(next)};
  const put=(next:Widget)=>write(list=>list.map(item=>item.id===next.id?next:item));
  function place(from:string,to:number){write(list=>{const at=list.findIndex(item=>item.id===from);if(at<0||to<0||to>=list.length||at===to)return list;const next=[...list];next.splice(to,0,...next.splice(at,1));return next})}
  function remove(widget:Widget){setSide(undefined);write(list=>list.filter(item=>item.id!==widget.id),'Widget deleted')}
  function add(widget:Widget){write(list=>[...list,widget]);show({type:'settings',id:widget.id})}
  const last=[...widgets].reverse().find(widget=>widget.binding.category)?.binding.category;
  const commands=[...(['count','sum','status','trend','list','approvals'] as WidgetKind[]).map(kind=>({name:kindNames[kind],icon:iconOf({kind,binding:{}} as Widget),run:()=>void create(kind)})),
    ...connectors.length?[{name:'External actions',icon:<Send size={15}/>,run:()=>add({id:fresh(),kind:'approvals',binding:{outbox:true}})},
      ...connectors.map(item=>({name:'Activity: '+item.id,icon:<Activity size={15}/>,run:()=>add({id:fresh(),kind:'list',binding:{connector:item.id}})}))]:[]];
  // The next widget is usually about the same records as the one before it.
  async function create(kind:WidgetKind){
    const widget:Widget={id:fresh(),kind,binding:last?{category:last}:{}};
    if(!last||!client)return add(widget);
    try{add(complete(widget,bindingsOf(await settled(()=>client.query({type:'editFields',owner:last})))))}catch{add(widget)}
  }
  async function decide(widget:Widget,item:WidgetItem,answer:string,label:string){
    setDeciding(item.ref.id);
    try{await update('dashboard/'+id,[{id:item.ref.id,change:doc=>({...doc,attributes:{...doc.attributes,[widget.field!]:answer}})}])}
    catch(error){notice('Not saved. '+(error as Error).message)}
    finally{setDeciding(undefined)}
  }
  const current=side&&side.type!=='action'?widgets.find(widget=>widget.id===side.id):undefined,at=current?widgets.indexOf(current):-1;
  return <div className="lp-page lw-page" onDragOver={event=>{if(held)event.preventDefault()}} onDrop={event=>{
      const grid=event.currentTarget.querySelector('.lw-grid');
      if(!held||!grid)return;
      event.preventDefault();
      // A card let go beside or between others belongs to the closest one.
      const far=(card:Element)=>{const {left,right,top,bottom}=card.getBoundingClientRect(),{clientX:x,clientY:y}=event;return Math.hypot(Math.max(left-x,0,x-right),Math.max(top-y,0,y-bottom))};
      const cards=[...grid.children],to=cards.indexOf(cards.reduce((best,card)=>far(card)<far(best)?card:best));
      place(held,to);
      hold(undefined);
    }}><PageHead id={id} name={sheet.name??'Untitled'} kind="dashboard" mode="dashboard">
      {editable&&!!widgets.length&&<Menu label="Add a widget" text="Add" icon={<Plus size={15}/>} commands={commands}/>}</PageHead>
    {!widgets.length?<Start editable={editable} fill={list=>write(()=>list)}/>:
    <div className="lw-grid" role="list" aria-label="Widgets">{widgets.map((widget,index)=><Card key={widget.id} widget={widget} editable={editable} active={!selection&&current?.id===widget.id} held={held===widget.id} tick={outside.tick}
      settings={()=>show({type:'settings',id:widget.id})} resize={w=>put(resized(widget,w))} hold={hold}
      commands={[{name:'Settings',run:()=>show({type:'settings',id:widget.id})},...index?[{name:'Move earlier',run:()=>place(widget.id,index-1)}]:[],...index<widgets.length-1?[{name:'Move later',run:()=>place(widget.id,index+1)}]:[],
        {name:'Duplicate',run:()=>write(list=>[...list.slice(0,index+1),{...widget,id:fresh()},...list.slice(index+1)])},{name:'Delete',run:()=>remove(widget)}]}
      lead={(()=>{
        const goal=widget.destination,target=goal&&('sheet' in goal?goal.sheet:goal.ref),entry=target&&pages.items.find(item=>item.ref.id===target.id);
        return entry&&{name:entry.name,go:()=>openPage(entry.page)};
      })()}
      body={data=><WidgetBody widget={widget} data={data} editable={editable} busy={deciding} act={{open:record=>openPage({kind:'dashboard',id},record),drill:slice=>show({type:'records',id:widget.id,slice}),
        decide:(item,answer,label)=>void decide(widget,item,answer,label),review:action=>show({type:'action',id:action})}}/>}/>)}</div>}
    {!selection&&side?.type==='settings'&&current&&<Settings key={current.id} widget={current} page={id} first={!at} last={at===widgets.length-1} change={put} move={by=>place(current.id,at+by)} remove={()=>remove(current)} close={()=>show()}/>}
    {!selection&&side?.type==='records'&&current&&<Records key={JSON.stringify(side)} widget={current} slice={side.slice} open={onOpen=>openPage({kind:'dashboard',id},onOpen)} close={()=>show()}/>}
    {!selection&&side?.type==='action'&&<ActionReview key={side.id} id={side.id} changed={outside.tick} close={()=>show()}/>}
  </div>;
}

const stable=(value:unknown):string=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a<b?-1:1)):item)??'';

// Outside systems report on their own schedule, not with a project revision.
// Reports that come in a burst cause one new reading.
function useOutside(){
  const {client}=useSchema(),[tick,bump]=useState(0);
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    const stop=client?.subscribe(event=>{if(event.opsChanged)timer??=setTimeout(()=>{timer=undefined;bump(n=>n+1)},250)});
    return ()=>{stop?.();clearTimeout(timer)};
  },[client]);
  return {tick,read:useRequest({type:'connectors'},tick)};
}

function Start({editable,fill}:{editable:boolean,fill:(widgets:Widget[])=>void}){
  const [category,choose]=useState<string>(),{columns,ready}=useColumns(category);
  return <div className="ly-start"><LayoutDashboard size={22}/><h2>What should this page keep an eye on?</h2>
    <p>Pick one kind of records. You get their number, totals, breakdown and the list, and can change any of it.</p>
    {editable?<><DefinitionPicker label="Records" kind="category" value={category} placeholder="Choose a category" onChange={choose}/>
      <Button variant="primary" disabled={!category||!ready} onClick={()=>fill(starter(category!,columns))}>Build the dashboard</Button></>:<p>Only an editor can set it up.</p>}</div>;
}

// A widget asks for its data only once it has been on screen.
function useSeen(){
  const frame=useRef<HTMLElement>(null),[seen,set]=useState(false);
  useEffect(()=>{
    if(seen||!frame.current)return;
    const watch=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting))set(true)},{rootMargin:'200px'});
    watch.observe(frame.current);
    return ()=>watch.disconnect();
  },[seen]);
  return {frame,seen};
}
function useAnswer(widget:Widget,seen:boolean,tick:number){
  const {project}=useSchema(),external=!!widget.binding.outbox||!!widget.binding.connector;
  const {title,grid,destination,...asked}=widget,ready=seen&&!lacks(widget);
  const [turn,again]=useState(0);
  // An outside source also ages while nobody writes to the project.
  useEffect(()=>{
    if(!external||!seen)return;
    const timer=setInterval(()=>{if(!document.hidden)again(n=>n+1)},(widget.refresh??60)*1000);
    return ()=>clearInterval(timer);
  },[external,seen,widget.refresh]);
  const read=useRequest(ready?{type:'widget',widget:asked as Widget,limit:widget.kind==='list'||widget.kind==='graph'?20:50}:undefined,external?tick*1e6+turn:0);
  return {data:useKept(read?.data as Answer|undefined,project+JSON.stringify(asked),read?.error),error:read?.error&&!passing(read.error)?read.error:undefined};
}
function useTitle(widget:Widget,data?:Answer){
  const {category}=widget.binding,names=useNames('category',category?[category]:[]),{columns}=useColumns(widget.title?undefined:category);
  return titleOf(widget,category&&names.get(category),{...Object.fromEntries(columns.map(column=>[column.key,{name:column.label}])),...data?.fields});
}
function Card({widget,editable,active,held,tick,settings,resize,hold,commands,lead,body}:{widget:Widget,editable:boolean,active:boolean,held:boolean,tick:number,settings:()=>void,resize:(w:number)=>void,
  hold:(id?:string)=>void,commands:{name:string,run:()=>void}[],lead?:{name:string,go:()=>void},body:(data:Answer)=>ReactNode}){
  const {frame,seen}=useSeen(),{data,error}=useAnswer(widget,seen,tick),title=useTitle(widget,data),missing=lacks(widget);
  const [over,setOver]=useState(false),[size,setSize]=useState<number>(),drag=useRef<{left:number,column:number,now?:number}>(undefined);
  const width=size??widthOf(widget),near=(w:number)=>widths.reduce((best,item)=>Math.abs(item-w)<Math.abs(best-w)?item:best);
  const step=(event:KeyboardEvent)=>{
    const by={ArrowLeft:-1,ArrowRight:1}[event.key];
    if(!by)return;
    event.preventDefault();
    const next=widths[widths.indexOf(widthOf(widget))+by];
    if(next)resize(next);
  };
  return <section ref={frame} role="listitem" aria-label={title} className="lw-card" data-kind={widget.kind} data-active={active||undefined} data-held={held||undefined} data-over={over||undefined} style={{'--lw-span':width} as CSSProperties}
    onDragOver={event=>{if(editable&&event.dataTransfer.types.includes('application/x-lore-widget')){event.preventDefault();setOver(true)}}} onDragLeave={()=>setOver(false)} onDrop={()=>setOver(false)}>
    <header draggable={editable||undefined} onDragStart={event=>{event.dataTransfer.setData('application/x-lore-widget',widget.id);event.dataTransfer.effectAllowed='move';hold(widget.id)}} onDragEnd={()=>hold()}>
      <h2>{editable?<button type="button" title={title} onClick={settings}>{title}</button>:<span title={title}>{title}</span>}</h2><Level level={data?.level}/>
      {lead&&<Button variant="icon" aria-label={'Open '+lead.name} title={'Open '+lead.name} onClick={lead.go}><ArrowUpRight size={15}/></Button>}
      {editable&&<span className="lw-menu"><Menu label={'Actions for '+title} icon={<Settings2 size={14}/>} commands={commands}/></span>}</header>
    {missing?<p className="lw-none">{missing} {editable&&<Button variant="secondary" onClick={settings}>Set up</Button>}</p>:
      error&&!data?<p role="status" className="lw-note"><TriangleAlert size={15}/><span>{/INVALID/.test(error)?'This widget has a setting that no longer works.':'This cannot be read right now.'}</span></p>:
      data?body(data):<div className="lw-wait" aria-busy="true"/>}
    {editable&&<span role="separator" tabIndex={0} aria-orientation="vertical" aria-label={'Width of '+title} aria-valuenow={width} aria-valuemin={widths[0]} aria-valuemax={12} className="lw-grip" onKeyDown={step}
      onPointerDown={event=>{
        if(event.button)return;
        event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);
        drag.current={left:frame.current!.getBoundingClientRect().left,column:frame.current!.parentElement!.clientWidth/12};
      }}
      onPointerMove={event=>{if(drag.current)setSize(drag.current.now=near((event.clientX-drag.current.left)/drag.current.column))}}
      onPointerUp={()=>{const now=drag.current?.now;if(now&&now!==widthOf(widget))resize(now);drag.current=undefined;setSize(undefined)}} onPointerCancel={()=>{drag.current=undefined;setSize(undefined)}}/>}
  </section>;
}
function Settings(props:Omit<Parameters<typeof WidgetEditor>[0],'title'|'icon'>){
  return <WidgetEditor {...props} title={useTitle(props.widget)} icon={iconOf(props.widget,16)}/>;
}

// The records behind a number, a bar or a month.
function Records({widget,slice,open,close}:{widget:Widget,slice?:Slice,open:(record:string)=>void,close:()=>void}){
  const {client,base,project}=useSchema(),title=useTitle(widget);
  const [found,set]=useState<{items:WidgetItem[],total:number,fields?:Answer['fields'],more:boolean}>(),[failed,fail]=useState(false),[limit,setLimit]=useState(50);
  const by=widget.kind==='trend'?widget.date:widget.kind==='sum'||widget.kind==='status'?widget.group:undefined;
  const columns=[...new Set([by,widget.field,...widget.columns??[]].filter((key):key is string=>!!key))].slice(0,4);
  const key=JSON.stringify([project,base,widget.binding,widget.predicate,columns,slice,limit]);
  useEffect(()=>{
    if(!client)return;
    let left=false;
    void (async()=>{
      try{
        const items:WidgetItem[]=[];
        let cursor:string|null|undefined,total=0,fields:Answer['fields'];
        // Bars are counted by the project. Its list is read until the bar is
        // complete, or until there is enough for one screen.
        do{
          const page=await settled(()=>client.query({type:'widget',widget:{id:'records',kind:widget.kind==='approvals'?'approvals':'list',binding:widget.binding,...widget.predicate?{predicate:widget.predicate}:{},
            ...widget.kind==='approvals'?{field:widget.field,pending:widget.pending}:{},columns},limit:100,cursor} as const));
          if(left)return;
          if(page.state!=='ok'){fail(true);return}
          fields=page.fields;total=page.total??0;cursor=page.next;
          items.push(...(page.items??[]).filter(item=>!slice||inSlice(widget,slice,item.values)));
        }while(cursor&&items.length<=limit);
        set({items:items.slice(0,limit),total:slice?items.length:total,fields,more:items.length>limit});
      }catch{if(!left)fail(true)}
    })();
    return ()=>{left=true};
  },[key,client]);
  return <SidePanel label="Records" kind={title} icon={iconOf(widget,16)} name={slice?slice.label:'All records'} close={close}>
    {failed?<p className="lw-none">These records cannot be read right now.</p>:!found?<div className="lw-wait" aria-busy="true"/>:
      <div className="lw-records">{!found.more&&<p className="lw-muted">{amount(found.total)} {found.total===1?'record':'records'}</p>}
        <div role="list">{found.items.map(item=><SideLink key={item.ref.id} name={item.name??'Untitled'} icon={<span className="lw-dot"/>} open={()=>open(item.ref.id)}
          detail={columns.filter(key=>key!==by||!slice).map(key=>readable(item.values?.[key],found.fields?.[key])).filter(Boolean).join(' · ')||undefined}/>)}</div>
        {found.more&&<Button onClick={()=>setLimit(limit+50)}>Show more</Button>}</div>}
  </SidePanel>;
}
