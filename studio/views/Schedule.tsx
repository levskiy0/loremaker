import {useRef,useEffect,useMemo,useState,type ReactNode} from 'react';
import * as Popover from '@radix-ui/react-popover';
import {CalendarPlus,Settings2,SquareKanban,TriangleAlert} from 'lucide-react';
import {Button,Field,MultiSelect} from '../kit/Controls';
import {RadioGroup} from '../kit/Inputs';
import {DefinitionPicker,Select,useNames,useSchema} from '../schema/controls';
import {keyFor,type Attribute,type Definition} from '../schema/model';
import {resolveType} from '../entities/Fields';
import {listCategory} from '../entities/choices';
import {Glyph} from '../entities/Picture';
import {More,useFaces,useKept,useRequest,useSteady,useWindow,useWorkspace} from '../entities/data';
import {readDocument,type EditField} from '../host';
import {Missing} from '../pages/Board';
import {PageHead} from '../pages/PageHead';
import {newId,usePageEdit} from '../pages/data';
import type {SheetDoc} from '../pages/types';
import {binding,type Binding} from './rowModel';
import {Lanes,type Card} from './Lanes';
import {Timeline,type Span} from './Timeline';
import {dateFields,guess,laneFields,laneOf,lanesOf,readable,scales,today,unset,type Lane,type Scale} from './scheduleModel';
import './schedule.css';

export const bindingsOf=(data:{items:EditField[],types:Record<string,Definition>})=>data.items.map((item):Binding=>{
  const field=resolveType(item.field,data.types);
  return {...binding(item),type:field.type,definition:{...item.field,...field} as Attribute};
});
// The properties every record of a category has, including inherited ones.
export function useColumns(category?:string){
  const {project}=useSchema();
  const read=useRequest(category?{type:'editFields',owner:category}:undefined);
  const data=useKept(read?.data,project+'/'+category,read?.error);
  return {ready:!!data,error:read?.error,columns:useMemo(()=>data?bindingsOf(data):[],[data])};
}
type Setup=NonNullable<SheetDoc['view']> & {columns?:string[],scale?:Scale,cohort?:string};
type Values=Record<string,unknown>;
const icon={board:<SquareKanban size={16}/>,timeline:<CalendarPlus size={16}/>};

export function Schedule({id}:{id:string}){
  const {project,...schema}=useSchema(),editable=useSteady(schema.editable);
  const {openPage,selection,update,write,notice,client}=useWorkspace();
  const query=useRequest({type:'sheet',ref:{project,id}}),sheet=useKept(query?.data?.sheet,project+'/'+id,query?.error);
  const edit=usePageEdit(id);
  const [draft,setDraft]=useState<Partial<Setup>>({});
  useEffect(()=>{setDraft({})},[query?.data?.revision]);
  const view={...sheet?.view,...draft} as Setup,board=view.mode!=='timeline',{category}=view;
  const {columns,ready,error}=useColumns(category),known=new Map(columns.map(column=>[column.key,column]));
  const wanted=board?[view.lanes]:[view.start,view.end,view.lanes];
  // A field can be deleted long after the page was made.
  const gone=ready&&wanted.some(key=>key&&!known.has(key)),needed=board?view.lanes:view.start??view.end;
  const extra=(view.columns??[]).filter(key=>known.has(key)&&!wanted.includes(key)).slice(0,6);
  const keys=[...new Set([...wanted.filter((key):key is string=>!!key),...extra])];
  const read=useWindow(category&&ready&&needed&&!gone?{type:'widget',widget:{id:'page',kind:'list',binding:{category,...view.cohort?{cohort:view.cohort}:{}},columns:keys,sort:{field:'order'}},limit:100} as const:undefined);
  const data=useKept(read.data,JSON.stringify([project,id,category,keys]),read.error);
  // A moved card stays where it was put until the project shows that very
  // change. The answer to an earlier move must not throw it back.
  const [early,setEarly]=useState<Record<string,{values:Values,turn:number,saved?:string}>>({}),turns=useRef(0);
  const revision=read.data?.revision,seen=useRef(revision);
  useEffect(()=>{
    const moved=seen.current!==revision;
    seen.current=revision;
    setEarly(old=>{const left=Object.entries(old).filter(([,item])=>!item.saved||item.saved!==revision&&!moved);return left.length===Object.keys(old).length?old:Object.fromEntries(left)});
  },[revision,early]);
  const lanesKey=view.lanes&&known.get(view.lanes),people=lanesKey&&lanesKey.type==='reference'?listTarget(lanesKey):undefined;
  const members=useRequest(people&&board?{type:'members',limit:30,cohort:{filter:{op:'descendant-of',category:people}}}:undefined);
  const items=data?.items??[],{faces}=useFaces(items.map(item=>item.ref.id));
  if(/NOT_FOUND/.test(query?.error??'')&&!sheet)return <Missing/>;
  if(!sheet)return <div className="ls-empty" aria-busy="true"/>;

  function setUp(change:Partial<Setup>){
    setDraft(old=>({...old,...change}));
    void edit(doc=>{
      const next={...(doc as unknown as SheetDoc).view,...change} as Record<string,unknown>;
      for(const key of Object.keys(change))if(next[key]===undefined||next[key]==='')delete next[key];
      return {...doc,view:next} as typeof doc;
    }).then(done=>{if(!done)setDraft({})});
  }
  async function choose(next:string){
    // The fields that fit are chosen at once. They can be changed later.
    setUp({category:next,lanes:undefined,start:undefined,end:undefined,columns:undefined});
  }
  const save=(record:string,change:Values)=>{
    const turn=++turns.current;
    setEarly(old=>({...old,[record]:{turn,values:{...old[record]?.values,...Object.fromEntries(Object.entries(change).map(([key,value])=>[key,shown(value,key)]))}}}));
    void update('schedule/'+id,[{id:record,change:doc=>{
      const attributes={...doc.attributes,...change};
      for(const key of Object.keys(change))if(change[key]===undefined)delete attributes[key];
      return {...doc,attributes};
    }}]).then(saved=>setEarly(old=>old[record]?.turn===turn?{...old,[record]:{...old[record],saved:saved as string}}:old),(error:Error)=>{setEarly(({[record]:_,...rest})=>rest);notice('Not saved. '+error.message)});
  };
  // A link is saved as an address and shown by its name.
  const shown=(value:unknown,key:string)=>{
    if(!value||typeof value!=='object'||!('id' in value))return value??null;
    return {ref:value,name:lanes.find(lane=>lane.id===value.id)?.name??(items.find(item=>(item.values?.[key] as {ref?:{id:string}})?.ref?.id===value.id)?.values?.[key] as {name?:string})?.name};
  };
  const rows=items.map(item=>({...item,values:{...item.values,...early[item.ref.id]?.values} as Values}));
  const field=view.lanes?data?.fields?.[view.lanes]:undefined;
  const lanes=field&&view.lanes?lanesOf(field,rows.map(row=>row.values),view.lanes,members?.data?.items.map(({ref,name})=>({ref,name}))):[];
  const facts=(row:typeof rows[number],keys:string[])=>keys.map(key=>readable(row.values[key],data?.fields?.[key])).filter(Boolean);
  function add(lane:Lane,name:string){
    const doc={lore:2 as const,kind:'entity' as const,id:'ent-'+crypto.randomUUID(),name,category:category!,body:'',...lane.id!==unset&&view.lanes?{attributes:{[view.lanes]:lane.value}}:{}};
    void write('schedule/'+id,()=>({ops:[{op:'put',doc}],undo:[{op:'remove',id:doc.id}]})).catch((error:Error)=>notice('Not added. '+error.message));
  }
  // The field that is missing appears with one click, ready to be used.
  function addFields(fields:{name:string,type:string,options?:string[]}[],use:(keys:string[])=>Partial<Setup>){
    void (async()=>{
      const taken=new Set(columns.map(column=>column.key));
      const made=fields.map(item=>{let key=keyFor(item.name),n=2;while(taken.has(key))key=keyFor(item.name)+'_'+n++;taken.add(key);return {...item,key}});
      await write('schema/'+category,async base=>{
        const doc=await readDocument(client,{project,id:category!},base) as Definition & {body:string};
        return {ops:[{op:'put',doc:{...doc,attributes:[...doc.attributes??[],...made]} as typeof doc}],undo:[{op:'put',doc}]};
      });
      setUp(use(made.map(item=>item.key)));
    })().catch((error:Error)=>notice('Not added. '+error.message));
  }
  const guessed=guess(columns);
  const options=<><DefinitionPicker label="Records" kind="category" value={category} placeholder="Choose a category" onChange={next=>void choose(next)}/>
    {!!category&&<>{(board||columns.length>0)&&<Select label={board?'Columns from':'Group by'} value={view.lanes&&known.has(view.lanes)?view.lanes:undefined} onChange={lanes=>setUp({lanes:lanes||undefined})}
      options={[...board?[]:[{id:'',name:'No groups'}],...laneFields(columns).map(column=>({id:column.key,name:column.label}))]}/>}
    {!board&&<><Select label="Start" value={view.start} options={dateFields(columns).map(column=>({id:column.key,name:column.label}))} onChange={start=>setUp({start,...view.end===start&&{end:undefined}})}/>
      <Select label="End" value={view.end??''} options={[{id:'',name:'One day'},...dateFields(columns).filter(column=>column.key!==view.start).map(column=>({id:column.key,name:column.label}))]} onChange={end=>setUp({end:end||undefined})}/></>}</>}</>;
  const cards=<Field label={board?'On the card':'After the name'}><MultiSelect label={board?'On the card':'After the name'} placeholder="Nothing else" value={extra} onChange={columns=>setUp({columns})}
    options={columns.filter(column=>!wanted.includes(column.key)&&!['map','composite','markdown'].includes(column.type)).map(column=>({id:column.key,name:column.label}))}/></Field>;
  const head=<PageHead id={id} name={sheet.name??'Untitled'} kind="schedule" mode={view.mode}>
    {!board&&!!needed&&!gone&&<RadioGroup segmented label="Scale" value={view.scale??'month'} options={(Object.keys(scales) as Scale[]).map(key=>({id:key,name:scales[key].name}))} onChange={scale=>setUp({scale:scale as Scale})}/>}
    {editable&&!!needed&&!gone&&<Popover.Root><Popover.Trigger asChild><Button><Settings2 size={15}/>Set up</Button></Popover.Trigger>
      <Popover.Portal><Popover.Content align="end" sideOffset={6} collisionPadding={10} aria-label="Page setup" className="lk-kit lk-menu ly-options">{options}{cards}</Popover.Content></Popover.Portal></Popover.Root>}</PageHead>;
  const page=(body:ReactNode)=><div className="lp-page ly-page">{head}{body}</div>;

  if(!category||error&&/NOT_FOUND|CATEGORY/.test(error)||ready&&!gone&&!needed){
    const status=()=>addFields([{name:'Status',type:'enum',options:['To do','In progress','Done']}],([lanes])=>({lanes}));
    const dates=()=>addFields([{name:'Start',type:'date'},{name:'End',type:'date'}],([start,end])=>({start,end}));
    const fits=board?guessed.lanes:guessed.start;
    return page(<div className="ly-start">{icon[board?'board':'timeline']}<h2>{board?'What moves across this board?':'What stands on this timeline?'}</h2>
      <p>{board?'Every record becomes a card. Moving a card changes its record, so nothing is kept twice.':'Every record becomes a bar between its dates. Moving a bar changes the record itself.'}</p>
      {editable?<fieldset className="ly-choice">{!category?options:<>{options}{ready&&(fits?<Button variant="primary" onClick={()=>setUp(board?{lanes:guessed.lanes}:{start:guessed.start,end:guessed.end})}>{board?'Use '+known.get(fits)!.label+' as columns':'Use '+[guessed.start,guessed.end].flatMap(key=>known.get(key??'')?.label??[]).join(' and ')}</Button>:
        <Button variant="primary" onClick={board?status:dates}>{board?'Add a Status field':'Add Start and End fields'}</Button>)}</>}</fieldset>:<p>Only an editor can set it up.</p>}</div>);
  }
  if(gone)return page(<><p role="status" className="ly-warn"><TriangleAlert size={16}/>These records no longer have the field this page was built on. Choose another one.</p>{editable&&<fieldset className="ly-setup">{options}</fieldset>}</>);
  if(data&&data.state!=='ok')return page(<p role="status" className="ly-warn"><TriangleAlert size={16}/>{data.reason==='TOO_LARGE'?'There are too many records for one page. Choose a narrower category.':'These records are not available to you.'}</p>);
  if(!data)return page(<div className="ls-empty" aria-busy="true"/>);
  const open=(record:string)=>openPage({kind:'schedule',id},record),more=<More previous={read.previous} next={read.next} label="records"/>;
  if(board)return page(<><Lanes lanes={lanes.length?lanes:[{id:unset,name:'Not set',value:undefined}]} editable={editable} selected={selection} onOpen={open} onAdd={add}
    onMove={(record,lane)=>save(record,{[view.lanes!]:lane.value})}
    cards={rows.map((row):Card=>({id:row.ref.id,name:row.name??'Untitled',lane:laneOf(row.values[view.lanes!]),icon:glyph(faces.get(row.ref.id)),facts:facts(row,extra)}))}/>{more}</>);
  return page(<><Timeline scale={view.scale??'month'} editable={editable} ends={!!view.end} selected={selection} onOpen={open}
    onChange={(record,{start,end})=>save(record,{...view.start&&start&&{[view.start]:moment(start,known.get(view.start))},...view.end&&end&&{[view.end]:moment(end,known.get(view.end))}})}
    items={rows.map((row):Span=>{
      const at=(key?:string)=>key&&typeof row.values[key]==='string'?row.values[key] as string:undefined,start=at(view.start),end=at(view.end);
      return {id:row.ref.id,name:[row.name??'Untitled',...facts(row,extra)].join(' · '),start,end,icon:glyph(faces.get(row.ref.id)),
        group:view.lanes?readable(row.values[view.lanes],field)||undefined:undefined,tone:(end??start??'9999')<today()?'done':undefined};
    })}/>{more}</>);
}
const glyph=(face?:Parameters<typeof Glyph>[0]['face'])=>face&&(face.asset||face.symbol||face.art!==undefined)?<Glyph face={face}/>:undefined;
const moment=(day:string,column?:Binding)=>column?.type==='datetime'&&day.length===10?day+'T09:00:00Z':day;
const listTarget=(column:Binding)=>listCategory(column.definition?.target);
