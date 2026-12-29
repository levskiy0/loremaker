import {ArrowDown,ArrowRight,ArrowUp,ArrowUpRight,Braces,Clock3,KeyRound,Link2,Plus,UserRound} from 'lucide-react';
import {Button} from '../kit/Controls';
import {More,useKept,useLabels,useRequest,useWindow,useWorkspace} from '../entities/data';
import {useSchema} from '../schema/controls';
import {readDocument,type Ref,type Operation,type Summary} from '../host';
import {sqlIcon} from '../kit/SqlTypeCell';
import type {Entity} from '../entities/Drafts';
import {boundKeys,isFact,money,multiply,rowsOf,sum,words,type Layout} from './model';
import {useAttributes,useBound,type Bound as BoundField} from './data';
import {Reference} from '../entities/Fields';
import {Heading,Inline,Verb} from './Parts';
import {RecordGrid} from './RecordGrid';
import {recordColumns} from './lists';
import {EndpointPage} from './Endpoint';
import './pages.css';

type PageProps={refId:string,category?:string,layout:Layout,full:boolean};
type Bound=ReturnType<typeof useBound>;
type Edit=ReturnType<typeof useAttributes>;

// A linked record reads as its name, opens with a click and is chosen in place.
function Linked({item,label=item.field.name,placeholder,onChange}:{item:BoundField,label?:string,placeholder?:string,onChange?:(next?:Ref)=>Promise<unknown>}){
  const {project}=useSchema(),{onSelect,openWorkspace,notice}=useWorkspace();
  const ref=item.value&&typeof item.value==='object'?item.value as Ref:undefined,own=typeof item.value==='string'?item.value:undefined;
  const names=useLabels(onChange||!ref?[]:[ref]);
  const open=()=>{if(ref)ref.project===project?onSelect(ref.id):openWorkspace(ref)};
  if(!onChange)return ref?<button type="button" className="lp-linked" onClick={open}>{names(ref)??'Linked record'}</button>:<span>{own??placeholder}</span>;
  const change=(next?:Ref|string)=>void onChange(next as Ref).catch((error:Error)=>notice(error.message));
  return <Reference label={label} placeholder={placeholder} target={item.field.target} value={ref} words={own} own={item.field.open?{use:change}:undefined}
    onChange={change} chip={{open,...!item.field.required&&ref&&{clear:()=>change()}}}/>;
}
function Editable({bound,edit,name,label,placeholder,mono}:{bound:Bound,edit:Edit,name:unknown,label?:string,placeholder?:string,mono?:boolean}){
  const item=bound.get(name);
  if(!item)return null;
  if(item.type==='reference')return <Linked item={item} label={label} placeholder={placeholder} onChange={edit.editable?next=>edit.set(item.key,next):undefined}/>;
  const simple=['text','url','integer','number','decimal','date','enum'].includes(item.type);
  return <Inline label={label??item.field.name} value={words(item.value)} options={item.options} placeholder={placeholder} mono={mono}
    onSave={edit.editable&&simple?async text=>{
      if(!text)return edit.set(item.key,undefined);
      if(['integer','number'].includes(item.type)){
        const n=Number(text.replace(',','.'));
        if(!Number.isFinite(n)||item.type==='integer'&&!Number.isSafeInteger(n))throw Error('Enter a number.');
        return edit.set(item.key,n);
      }
      return edit.set(item.key,text);
    }:undefined}>{item.value===undefined||item.value===''?undefined:mono?<code>{bound.display(name)}</code>:bound.display(name)}</Inline>;
}
export function Status({bound,edit,name,plain}:{bound:Bound,edit:Edit,name:unknown,plain?:boolean}){
  const item=bound.get(name);
  if(!item)return null;
  const index=item.options?.findIndex(o=>o.id===item.value)??0;
  return <span className="lp-status" data-plain={plain||undefined} data-step={index<0?0:index%6}><Editable bound={bound} edit={edit} name={name} placeholder="Set status"/></span>;
}
function Profile({refId,category,layout}:PageProps){
  const bound=useBound(category,refId,boundKeys(layout)),edit=useAttributes(refId);
  const facts=Array.isArray(layout.facts)?layout.facts.filter(key=>isFact(bound.get(key)?.type??'')):[];
  if(!bound.ready)return null;
  return <div className="lp-profile">
    <p className="lp-subtitle"><Editable bound={bound} edit={edit} name={layout.subtitle}/><Status bound={bound} edit={edit} name={layout.status}/></p>
    {!!facts.length&&<dl className="lp-facts">{facts.map(key=><div key={String(key)}><dt>{bound.get(key)!.field.name}</dt>
      <dd><Editable bound={bound} edit={edit} name={key} placeholder="Not set"/></dd></div>)}</dl>}
  </div>;
}
function ColumnPage({refId,category,layout}:PageProps){
  const {project,editable}=useSchema();
  const {onSelect}=useWorkspace();
  const bound=useBound(category,refId,boundKeys(layout)),edit=useAttributes(refId);
  const result=useRequest({type:'get',ref:{project,id:refId}});
  const doc=useKept(result?.data,project+'/'+refId,result?.error)?.header as Entity|undefined;
  const edge=typeof layout.references==='string'?doc?.relations?.find(link=>link.type===layout.references):undefined;
  const target=edge?.target?.project===project?edge.target.id:undefined;
  const ids=[...new Set([doc?.parent,target].filter((id):id is string=>!!id))];
  const page=useRequest(ids.length?{type:'page',ids}:undefined);
  const names=useKept(page?.data,JSON.stringify([project,ids]),page?.error);
  const other=names?.items.find(item=>item.ref.id===target);
  const owner=useRequest(other?.parent?{type:'page',ids:[other.parent]}:undefined)?.data?.items[0];
  if(!bound.ready)return null;
  const type=words(bound.get(layout.type)?.value),Icon=sqlIcon(type);
  const flag=(key:unknown,on:string,off:string)=>{
    const item=bound.get(key);
    if(!item)return null;
    const value=item.value===true;
    return <Button className="lp-flag" aria-pressed={value} disabled={!edit.editable||!editable} aria-label={item.field.name} onClick={()=>void edit.set(item.key,!value).catch(()=>{})}>{value?on:off}</Button>;
  };
  return <div className="lp-column">
    <div className="lp-declaration"><Icon size={16}/><Editable bound={bound} edit={edit} name={layout.type} mono/>
      {flag(layout.primaryKey,'Primary key','Not a key')}{flag(layout.nullable,'Nullable','Not null')}</div>
    <dl className="lp-facts">
      {bound.get(layout.default)&&<div><dt>Default</dt><dd><Editable bound={bound} edit={edit} name={layout.default} mono placeholder="No default"/></dd></div>}
      {typeof layout.references==='string'&&<div><dt>References</dt><dd>{target?<Button className="lp-link" onClick={()=>onSelect(target)}><Link2 size={14}/>
        {(owner?.name?owner.name+'.':'')+(other?.name??'…')}<ArrowUpRight size={13}/></Button>:<span className="lp-blank">Nothing</span>}</dd></div>}
    </dl>
    {bound.get(layout.note)&&<p className="lp-note"><Editable bound={bound} edit={edit} name={layout.note} placeholder="Add a note"/></p>}
  </div>;
}
function DocumentPage({refId,category,layout,full}:PageProps){
  const bound=useBound(category,refId,boundKeys(layout)),edit=useAttributes(refId);
  const {project}=useSchema();
  const lines=bound.get(layout.lines);
  const request=useRequest(category&&lines?{type:'editFields',owner:category,keys:[lines.key]}:undefined);
  const schema=useKept(request?.data,project+'/'+category,request?.error);
  if(!bound.ready)return null;
  const rows=rowsOf(lines?.value),currency=bound.display(layout.currency);
  const quantity=words(layout.quantity)||'quantity',price=words(layout.price)||'price';
  const amount=(row:Record<string,unknown>)=>multiply(row[quantity]??1,row[price]??0);
  const base=lines&&schema?recordColumns(lines.field,schema.types):undefined;
  const columns=base&&[...base.map(c=>c.key===price?{...c,display:(value:unknown)=>money(words(value)||'0')}:c),
    {key:'amount',label:'Amount',computed:true,align:'end' as const,width:'minmax(90px,.8fr)',display:(_:unknown,row:Record<string,unknown>)=>money(amount(row))}];
  const facts=['number','party','issued','due'].filter(key=>bound.get(layout[key]));
  return <div className="lp-document">
    <div className="lp-subtitle"><strong className="lp-total">{money(sum(rows.map(amount)),currency)}</strong><Status bound={bound} edit={edit} name={layout.status}/></div>
    <dl className="lp-facts">{facts.map(key=><div key={key}><dt>{bound.get(layout[key])!.field.name}</dt><dd><Editable bound={bound} edit={edit} name={layout[key]} placeholder="Not set"/></dd></div>)}</dl>
    {columns&&<RecordGrid label={lines!.field.name} noun="line" columns={columns} rows={rows} editable={edit.editable} compact={!full}
      onChange={next=>edit.set(lines!.key,next)} footer={!!rows.length&&<p className="lp-sum"><span>Total</span><strong>{money(sum(rows.map(amount)),currency)}</strong></p>}/>}
  </div>;
}

function Step({item,index,last,layout,outcomes,names,move}:{
  item:Summary,index:number,last:boolean,layout:Layout,outcomes:{target:string,note?:string}[],names:Map<string,string>,move?:(by:number)=>void
}){
  const {onSelect}=useWorkspace();
  const keys=['owner','time','state'].flatMap(key=>typeof layout[key]==='string'?[layout[key] as string]:[]);
  const bound=useBound(item.category,item.ref.id,keys),edit=useAttributes(item.ref.id);
  const state=bound.get(layout.state);
  return <li data-last={last||undefined} data-condition={state&&state.options&&state.value!==state.options[0]?.id||undefined}>
    <span className="lp-number">{index+1}</span>
    <div>
      <div className="lp-step"><Button className="lp-step-name" onClick={()=>onSelect(item.ref.id)}>{item.name}</Button>
        {state&&<Status plain={state.value===state.options?.[0]?.id} bound={bound} edit={edit} name={layout.state}/>}
        {move&&<span className="lp-move"><Button variant="icon" aria-label={'Move '+item.name+' up'} disabled={!index} onClick={()=>move(-1)}><ArrowUp size={13}/></Button>
          <Button variant="icon" aria-label={'Move '+item.name+' down'} disabled={last} onClick={()=>move(1)}><ArrowDown size={13}/></Button></span>}</div>
      <p className="lp-meta">{bound.get(layout.owner)&&<span><UserRound size={13}/><Editable bound={bound} edit={edit} name={layout.owner} placeholder="No owner"/></span>}
        {bound.get(layout.time)&&<span><Clock3 size={13}/><Editable bound={bound} edit={edit} name={layout.time} placeholder="No time"/></span>}</p>
      {!!outcomes.length&&<ul className="lp-outcomes">{outcomes.map((o,i)=><li key={i}><ArrowRight size={13}/>{o.note&&<em>{o.note}</em>}
        <Button className="lp-link" onClick={()=>onSelect(o.target)}>{names.get(o.target)??'Next step'}</Button></li>)}</ul>}
    </div>
  </li>;
}
function Process({refId,layout}:PageProps){
  const {project,base,editable}=useSchema();
  const {client,create,writeRows,notice}=useWorkspace();
  const page=useWindow({type:'page',parent:refId,ordered:true,limit:50});
  const steps=useKept(page.data,project+'/'+refId,page.error)?.items;
  const ids=steps?.map(item=>item.ref.id)??[];
  const request=useRequest(ids.length?{type:'links',ids}:undefined);
  const edges=useKept(request?.data,project+'/'+refId,request?.error)?.edges??[];
  if(!steps)return null;
  const names=new Map(steps.map(item=>[item.ref.id,item.name??'Step']));
  const next=words(layout.next),noun=words(layout.noun)||'step';
  // Rewrite positions once, so repeated moves never collide on equal numbers.
  async function move(index:number,by:number){
    const list=steps!.slice();
    list.splice(index+by,0,...list.splice(index,1));
    try{
      await writeRows('steps/'+refId,base,async()=>{
        const ops:Operation[]=[],undo:Operation[]=[];
        for(const [order,item] of list.entries()){
          if(item.order===order+1)continue;
          const doc=await readDocument(client,item.ref,base);
          ops.push({op:'put',doc:{...doc,order:order+1}});undo.push({op:'put',doc});
        }
        return {ops,undo};
      });
    }catch{notice('Could not reorder. Save or cancel other edits first.')}
  }
  return <section className="lp-process" aria-label="Steps">
    <Heading>{steps.length} {steps.length===1?noun:noun+'s'}</Heading>
    <ol>{steps.map((item,i)=><Step key={item.ref.id} item={item} index={i} last={i===steps.length-1} layout={layout} names={names}
      outcomes={edges.filter(e=>e.source.id===item.ref.id&&e.type===next).map(e=>({target:e.target.id,note:e.note}))} move={editable&&!page.next&&!page.previous?by=>void move(i,by):undefined}/>)}</ol>
    <More {...page} label="steps"/>
    {editable&&<Button className="lp-add" onClick={()=>create(refId)}><Plus size={14}/>Add {noun}</Button>}
  </section>;
}

export function EndpointList({items,layout,category}:{items:Summary[],layout:Layout,category:string}){
  const {onSelect}=useWorkspace();
  const keys=['method','path','auth'].flatMap(key=>typeof layout[key]==='string'?[layout[key] as string]:[]);
  const request=useRequest({type:'editFields',owner:category,ids:items.map(item=>item.ref.id),keys,compact:true});
  const data=useKept(request?.data,JSON.stringify([category,items.map(item=>item.ref.id)]),request?.error);
  const read=(id:string,key:unknown)=>{
    const item=data?.items.find(entry=>entry.field.key===key);
    return words(item?.values[id]?.value??item?.field.default);
  };
  return <section className="lp-methods" aria-label="API methods">
    <Heading><Braces size={16}/>API methods <small>{items.length}</small></Heading>
    <div>{items.map(item=>{
      const id=item.ref.id,path=read(id,layout.path);
      return <Button key={id} onClick={()=>onSelect(id)}><Verb value={read(id,layout.method)}/><span><code>{path||'No path'}</code><small>{item.name}</small></span>
        {read(id,layout.auth)&&<KeyRound size={13} aria-label="Requires authorization"/>}<ArrowUpRight size={14}/></Button>;
    })}</div>
  </section>;
}

export function LayoutPage(props:PageProps){
  switch(props.layout.kind){
    case 'endpoint':return <EndpointPage {...props}/>;
    case 'profile':return <Profile {...props}/>;
    case 'column':return <ColumnPage {...props}/>;
    case 'document':return <DocumentPage {...props}/>;
    case 'process':return <Process {...props}/>;
  }
  return null;
}
