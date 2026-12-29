import {lazy,Suspense,useId,useState,type ComponentProps,type ReactNode} from 'react';
import {ArrowDown,ArrowUp,ArrowUpRight,Pin,Plus,RotateCcw,Trash2,X} from 'lucide-react';
import {Group,fold} from '../kit/Group';
import {Button,Combobox,Field,Pager,Weight,pageSize,pageStart,type Option} from '../kit/Controls';
import {RadioGroup} from '../kit/Inputs';
import {Dialog,TooltipButton} from '../kit/Overlays';
import {DefinitionPicker,Select,TextField,useSchema} from '../schema/controls';
import {FileValue} from './FileValue';
import type {Asset} from '../pages/types';
import {asList,descriptor,isPrimitive,optionKey,optionName,type Descriptor,type Definition} from '../schema/model';
import {address,compactId,projectLabels} from '../Workspace';
import type {Ref,Resolved,ResponseFor} from '../host';
import {More,useFaces,useFields,useQualified,useRequest,useWindow} from './data';
import {newEdge,pendingNumber,type Attributes,type Edge} from './Drafts';

const Structured=lazy(()=>import('./Structured'));
type Schema=ResponseFor<{type:'editFields',owner:string}>;
type Change=(value:unknown)=>void;
const map=(v:unknown):v is Attributes=>!!v&&typeof v==='object'&&!Array.isArray(v);
function changed(values:Attributes,key:string,value:unknown){
  const next={...values,[key]:value};
  if(value===undefined)delete next[key];
  return next;
}
function initial(field:Descriptor):unknown{
  switch(field.type){
    case 'list':return [];
    case 'map':case 'composite':return {};
    case 'boolean':return false;
    case 'number':case 'integer':return 0;
    default:return '';
  }
}

export function Reference({label,hint,value,onChange,exclude,target,names,resolved,initialOpen,onClose,placeholder,chip,words,own}:{
  // The person's own words in place of a record, and what may be done with new ones.
  words?:string,own?:ComponentProps<typeof Combobox>['own'],
  // Shown as a chip inside a table cell. Another project is chosen elsewhere.
  chip?:{open?:()=>void,clear?:()=>void,elsewhere?:()=>void,muted?:boolean},
  placeholder?:string,
  initialOpen?:boolean,onClose?:()=>void,
  label:string,value?:Ref,onChange:(next?:Ref)=>void,exclude?:string,target?:string|string[],names?:Map<string,string>,resolved?:Resolved,hint?:string
}){
  const {project}=useSchema();
  if(value&&(typeof value.project!=='string'||typeof value.id!=='string'))value=undefined;
  const [open,setOpen]=useState(!!initialOpen);
  const toggle=(next:boolean)=>{setOpen(next);if(!next)onClose?.()};
  const [text,search]=useState('');
  const targets=asList(target);
  const allowProject=targets.includes('project');
  const onlyProject=allowProject&&targets.length===1;
  // Parent ownership is always local. Other references keep both identity
  // components, including while browsing a project with colliding IDs.
  const projects=useWindow(exclude?undefined:{type:'workspace',limit:49} as const);
  const [choosing,showProjects]=useState(false);
  const [browse,setBrowse]=useState<string>();
  const [filter,setFilter]=useState('');
  const selected=browse??value?.project??project;
  const local=selected===project;
  const refs=(projects.data?.items??[]).filter(item=>item.state==='ready').map(item=>item.ref);
  const namesPage=useRequest((choosing||browse)&&refs.length?{type:'workspaceLabels',refs}:undefined);
  const titles=projectLabels(refs,namesPage?.data?.items);
  const choices=[{id:project,name:'This project'},...refs.map((ref,i)=>({id:ref.project,name:titles[i]}))];
  const restrict=target!==undefined&&!targets.includes('entity');
  const constraints=restrict?targets:undefined;
  const list=useWindow(!open||onlyProject?undefined:local?
    {type:'search',text,targets:constraints,limit:49} as const:
    {type:'workspacePage',project:selected,text,targets:constraints,limit:49} as const);
  const current=useRequest(!names&&value?.project===project&&!onlyProject?{type:'page',ids:[value.id]}:undefined);
  const found=(list.data?.items??[]).filter(item=>!local||item.ref.id!==exclude);
  // The category tells equal names apart in words.
  const {faces}=useFaces(open&&local?found.map(item=>item.ref.id):[]);
  const qualified=useQualified(local?[...(open?found:[]),...(current?.data?.items??[])]:[]);
  const options:Option[]=found.map(({ref,...item})=>({id:ref.id,name:local?qualified({ref,...item}):item.name??'Untitled',detail:local&&!(restrict&&targets.length===1)?faces.get(ref.id)?.categoryName:undefined}));
  const attribute=useRequest(!names&&value&&value.project!==project?{type:'workspaceLabels',refs:[value]}:undefined);
  const linked=resolved??attribute?.data?.items[0];
  const title=linked?.state==='ready'&&linked.ref.project===selected?
    linked.kind==='project'?linked.name:linked.projectName:undefined;
  const projectLabel=title??choices.find(item=>item.id===selected)?.name??compactId(selected);
  if(allowProject&&!list.previous&&projectLabel.toLowerCase().includes(text.toLowerCase()))
    options.unshift({id:selected,name:projectLabel});
  const elsewhere=chip?.elsewhere&&(choices.length>1||!!projects.next);
  if(elsewhere)options.push({id:':elsewhere',name:'From another project…'});
  const id=useId();
  const display=value?.project===project?(value.id===project?'This project':names?.get(value.id)??(current?.data?.items[0]?qualified(current.data.items[0]):current?.data?'Missing record':'…')):
    value?linked?.state==='ready'?linked.name??compactId(value.id):compactId(value.id):words;
  const unavailable=list.error||list.data&&'state' in list.data&&list.data.state!=='ready';
  const switching=!!value&&selected!==value.project;
  const cancel=()=>{setBrowse(undefined);toggle(false);search('')};
  const status=unavailable?'Unavailable':!onlyProject&&!list.data?'Loading…':undefined;
  if(chip){
    const box=<Combobox label={label} placeholder={placeholder} value={value?.project===selected?value.id:''} options={options} open={open} onOpenChange={toggle}
      own={own} onChange={id=>id===':elsewhere'?chip.elsewhere!():onChange({project:selected,id})} remote={{search,display,next:list.next,previous:list.previous,status}}/>;
    return value||words?<span className="lk-tag lp-chip" data-words={!value||undefined} data-default={chip.muted||undefined}>{box}
      {value&&chip.open&&<button type="button" aria-label={'Open '+display} title={'Open '+display} onClick={chip.open}><ArrowUpRight size={13}/></button>}
      {chip.clear&&<button type="button" aria-label={'Remove '+display} title="Remove" onClick={chip.clear}><X size={13}/></button>}</span>:
      <span className="lp-chip" data-empty>{box}</span>;
  }
  const picker=<Field label={label} hint={hint} htmlFor={id}>
    <div className="la-line lk-joined" >
      <Combobox id={id} label={label} placeholder={placeholder} initialFocus={switching} value={value?.project===selected?value.id:''}
        options={options} open={open} onOpenChange={toggle}
        own={own} onChange={id=>{onChange({project:selected,id});setBrowse(undefined)}} remote={{search,
          display:switching?undefined:display,next:list.next,previous:list.previous,
          status}}/>
      {(value||words)&&!switching&&<Button variant="icon" aria-label={'Clear '+label}
        onClick={()=>{onChange();setBrowse(undefined)}}><X size={14}/></Button>}
    </div>
  </Field>;
  return <>
    {!exclude&&(choices.length>1||!local||projects.previous||projects.next)&&<Field label={label+' project'}>
      <Combobox label={label+' project'} value={selected} open={choosing} onOpenChange={showProjects}
        options={choices.filter(item=>item.name.toLowerCase().includes(filter.toLowerCase()))}
        remote={{search:setFilter,display:projectLabel,next:projects.next,previous:projects.previous}}
        onChange={id=>{
          if(onlyProject){onChange({project:id,id});setBrowse(undefined)}
          else setBrowse(id===value?.project?undefined:id);
        }}/>
    </Field>}
    {switching?<Dialog open title={'Choose target in '+projectLabel} onOpenChange={cancel}>
      <p>Current target · {display}</p>
      {picker}
      <Button onClick={cancel}>Cancel target change</Button>
    </Dialog>:picker}
  </>;
}

function Collection({field,value,change,types}:EditorProps) {
  const list=field.type==='list';
  const item=descriptor(list?field.items:field.values);
  const child=resolveType(item,types);
  const [key,setKey]=useState('');
  const [start,setStart]=useState(0);
  const data=list&&Array.isArray(value)?value:map(value)?value:list?[]:{};
  const keys=Object.keys(data);
  const offset=Math.min(start,pageStart(keys.length-1));
  const blocked=!list&&(!key||Object.hasOwn(data,key)||['__proto__','constructor','prototype','<<'].includes(key));
  function move(index:number,to:number){
    if(!Array.isArray(data))return;
    const next=[...data];
    next.splice(to,0,...next.splice(index,1));
    change(next);setStart(pageStart(to));
  }
  return <div className="la-nested">
    <Pager total={keys.length} offset={offset} onChange={setStart}/>
    {keys.slice(offset,offset+pageSize).map((key,i)=>{
      const index=offset+i;
      const label=list?'Item '+(index+1):key;
      function update(next:unknown){
        if(Array.isArray(data)){
          const copy=[...data];
          if(next===undefined)copy.splice(index,1);else copy[index]=next;
          change(copy);
        }else change(changed(data,key,next));
      }
      return <div key={key} className="la-member">
        <Editor collectionItem label={label} field={item} value={Array.isArray(data)?data[index]:data[key]} change={update} types={types}/>
        <div className="la-line">
          {list&&<>
            <Button variant="icon" aria-label={'Move '+label+' up'} disabled={!index} onClick={()=>move(index,index-1)}><ArrowUp size={14}/></Button>
            <Button variant="icon" aria-label={'Move '+label+' down'} disabled={index===keys.length-1} onClick={()=>move(index,index+1)}><ArrowDown size={14}/></Button>
          </>}
          <Button variant="icon" aria-label={'Remove '+label} onClick={()=>update(undefined)}><Trash2 size={14}/></Button>
        </div>
      </div>;
    })}
    {!list&&<TextField label="Map key" value={key} onChange={setKey}/>}
    <Button disabled={blocked} onClick={()=>{
      const next=initial(child);
      change(Array.isArray(data)?[...data,next]:changed(data,key,next));
      setStart(pageStart(keys.length));setKey('');
    }}><Plus size={14}/>Add {list?'item':'entry'}</Button>
  </div>;
}
export function resolveType(field:Descriptor,types:Record<string,Definition>):Descriptor{
  const named=types[field.type];
  return !isPrimitive(field.type)&&Object.hasOwn(types,field.type)?
    {...field,type:named.options?'enum':'composite',attributes:named.attributes,options:named.options,open:field.open??named.open}:field;
}
type EditorProps={bare?:boolean,hint?:string,collectionItem?:boolean,label:string,field:Descriptor,value:unknown,change:Change,types:Record<string,Definition>,original?:unknown};
// Under a table row the name is already there, so the value starts unfolded.
function Fold({bare,label,hint,required,open,toggle,children}:{bare?:boolean,label:string,hint?:string,required?:boolean,open:boolean,toggle:(open:boolean)=>void,children:ReactNode}){
  if(bare)return <div role="group" aria-label={label}>{children}</div>;
  return <details className="la-nested" open={open} onToggle={event=>toggle(event.currentTarget.open)}>
    <summary title={hint}>{label}{required?' · Required':''}</summary>{children}</details>;
}
export function Editor(props:EditorProps) {
  const {label,hint,value,change,types,original}=props;
  const id=useId();
  const field=resolveType(props.field,types);
  const text=typeof value==='string'||typeof value==='number'?String(value):'';
  const {type}=field;
  const [open,toggle]=useState(!!value||!!props.bare);
  const [offset,setOffset]=useState(0);
  if(type==='composite'){
    const entries=map(value)?value:{};
    const members=field.attributes??[];
    return <Fold bare={props.bare} label={label} hint={hint} required={field.required&&!value} open={open} toggle={toggle}>
      {open&&<Pager label={label} offset={offset} total={members.length} onChange={setOffset}/>}
      {open&&members.slice(offset,offset+pageSize).map(item=><div key={item.key}>
        <Editor label={item.name} field={item} value={Object.hasOwn(entries,item.key)?entries[item.key]:item.default}
          types={types} change={v=>change(changed(entries,item.key,v))}/>
        {Object.hasOwn(entries,item.key)&&<Button onClick={()=>change(changed(entries,item.key,undefined))}>
          {item.default!==undefined?'Use default':'Unset'} {item.name}</Button>}
      </div>)}
      {!value&&!props.bare&&<Button onClick={()=>change({})}>Set {label}</Button>}
    </Fold>;
  }
  if(type==='list'||type==='map')return <Fold bare={props.bare} label={label} hint={hint} required={field.required&&!value} open={open} toggle={toggle}>
    {open&&<Collection {...props} bare={false} field={field}/>}
    {!value&&!props.bare&&<Button onClick={()=>change(initial(field))}>Set empty {type}</Button>}
  </Fold>;
  if(type==='reference')return <Reference label={label} hint={hint} target={field.target} value={map(value)?value as Ref:undefined} words={text||undefined} own={field.open?{use:change}:undefined} onChange={change}/>;
  if(type==='image'||type==='file')return <Field label={label} hint={hint}><FileValue label={label} type={type} value={map(value)?value as Asset:undefined} change={change} required={field.required}/></Field>;
  if(type==='boolean')return <Field label={label} hint={hint}>
    <RadioGroup segmented label={label} value={value===undefined?'':String(value)}
      options={[{id:'true',name:'Yes'},{id:'false',name:'No'}]} onChange={v=>change(v==='true')}/>
  </Field>;
  if(type==='enum')return <Select label={label} hint={hint} value={text} onChange={change} own={field.open?{use:change}:undefined}
    options={(field.options??[]).map(o=>({id:optionKey(o),name:optionName(o)}))}/>;
  if(type==='text'&&/\bjson\b/i.test(label)){
    return <Suspense fallback={<small>Loading JSON editor…</small>}>
      <Structured id={id} label={label} value={text} validate={original!==value} onChange={change}/>
    </Suspense>;
  }
  if(type==='markdown')return <Field label={label} hint={hint} htmlFor={id}>
    <textarea id={id} className="lk-input" rows={4} value={text} onChange={event=>change(event.target.value)}/>
  </Field>;
  const numeric=type==='number'||type==='integer';
  const precision=field.precision;
  const error=value===pendingNumber?'Enter a number or remove this entry.':type==='decimal'&&text&&(!/^-?\d+(?:\.\d+)?$/.test(text)||
    precision!==undefined&&(text.split('.')[1]?.length??0)>precision)?'Enter a decimal'+(precision===undefined?'': ' with up to '+precision+' fractional digits')+'.':undefined;
  return <TextField label={label} hint={hint} unit={field.unit} stepper={numeric||type==='decimal'} type={numeric?'number':type==='date'?'date':type==='url'?'url':'text'}
    step={type==='integer'?1:numeric?'any':undefined} min={numeric?field.min:undefined} max={numeric?field.max:undefined}
    inputMode={type==='decimal'?'decimal':undefined} value={text} error={error}
    placeholder={type==='datetime'?'YYYY-MM-DDThh:mm±hh:mm':field.required?'Required':undefined}
    onChange={v=>{
      if(!numeric)change(v);
      else if(v!==''&&Number.isFinite(Number(v)))change(Number(v));
      else change(props.collectionItem?pendingNumber:undefined);
    }}/>;
}

export function Fields({schema,values={},onChange,id,original={},focus}:{
  schema:Schema,values?:Attributes,onChange:(values:Attributes)=>void,id?:string,original?:Attributes,focus?:string
}){
  // A replacement may start with the exact invalid value (1 → 15).
  // Keep that input mounted until focus leaves the completed edit.
  const [replacements,setReplacements]=useState<Attributes>({});
  if(!map(values))values={};
  return schema.items.map(({field,origin,file,values:resolved})=>{
    const {key,name}=field;
    const hint=origin+' · '+file+' · '+key;
    const explicit=Object.hasOwn(values,key);
    const status=id?resolved[id]:undefined;
    const value=explicit?values[key]:field.default;
    const review=status?.state==='needs_review'&&explicit&&JSON.stringify(values[key])===JSON.stringify(status.raw);
    const repairing=Object.hasOwn(replacements,key);
    const finish=()=>setReplacements(old=>changed(old,key,undefined));
    const change=(next:unknown)=>{
      if(repairing)setReplacements(old=>({...old,[key]:next}));
      onChange(changed(values,key,next));
    };
    return <div className="la-attribute" key={key} data-active-field={focus===key||undefined}
      onBlur={event=>{
        if(repairing&&!review&&!event.currentTarget.contains(event.relatedTarget))finish();
      }}>
      {review&&<div className="la-review"><strong>{name} · Needs review</strong>
        <code>{JSON.stringify(status.raw)}</code>
        {!repairing&&<Button variant="secondary" onClick={()=>setReplacements(old=>({...old,[key]:undefined}))}>Set value</Button>}
      </div>}
      {(!review||repairing)&&<Editor label={name} hint={hint} field={field} value={repairing?replacements[key]:value}
        types={schema.types} change={change} original={original?.[key]}/>}
      {(explicit||value!==undefined)&&<TooltipButton className="la-inherit" data-own={explicit||undefined}
        label={!explicit?'Set value':field.default!==undefined?'Use default':'Unset'}
        onClick={()=>{if(!explicit)return change(value);finish();onChange(changed(values,key,undefined))}}>
        {explicit?<RotateCcw size={14}/>:<Pin size={14}/>}</TooltipButton>}
    </div>;
  });
}

type LinkProps={
  edge:Edge,source?:string,ids:string[],names?:Map<string,string>,resolved?:Resolved,original?:Edge,focused:boolean,
  update:(edge:Edge)=>void,remove:()=>void
};
export function LinkEditor({edge,source,ids,names,resolved,original,focused,update,remove}:LinkProps) {
  const schema=useFields(edge.type,ids,false,undefined,ids.length?source:undefined);
  const choices=edge.type?[{id:edge.type,name:schema.data?.name??edge.type}]:[];
  return <div className="le-relation" data-active-field={focused||undefined}>
    <DefinitionPicker label="Relation type" kind="relation" value={edge.type} options={choices} exclude={edge.type}
      onChange={id=>{if(id!==edge.type)update({...edge,type:id})}}/>
    <Reference label="Target" value={edge.target} names={names} resolved={resolved} target={schema.data?.target??['entity','project']} onChange={target=>update({...edge,target})}/>
    <div className="le-line le-weights">
      <span aria-hidden="true">Weight</span><Weight value={String(edge.weight)} onChange={n=>update({...edge,weight:+n})}/>
      <TooltipButton label="Remove relation" onClick={remove}><Trash2 size={15}/></TooltipButton>
    </div>
    {schema.error&&<div role="alert">Relation properties unavailable. <Button onClick={schema.retry}>Retry properties</Button></div>}
    {schema.data&&<Fields schema={schema.data} id={edge.id} values={edge.attributes} original={original?.attributes}
      onChange={attributes=>update({...edge,attributes})}/>}
    <More {...schema} label="edge fields"/>
  </div>;
}
export function Relations({edges,onChange,source,original,focus}:{
  edges:Edge[],onChange:(edges:Edge[])=>void,source?:string,original?:Edge[],focus?:string
}){
  const {project}=useSchema();
  const [start,setPage]=useState(()=>pageStart(edges.findIndex(edge=>focus==='relation:'+edge.id)));
  const offset=Math.min(start,pageStart(edges.length-1));
  const visible=edges.slice(offset,offset+pageSize);
  const targets=[...new Set(visible.flatMap(({target})=>target?.project===project?[target.id]:[]))];
  const names=useWindow(targets.length?{type:'page',ids:targets}:undefined);
  const labels=new Map(names.data?.items.map(item=>[item.ref.id,item.name??'Untitled']));
  const remote=visible.flatMap(({target})=>target&&target.project!==project?[target]:[]);
  const linked=useRequest(remote.length?{type:'workspaceLabels',refs:remote}:undefined);
  const byAddress=new Map(remote.map((ref,i)=>[address(ref),linked?.data?.items[i]]));
  const existing=new Map((Array.isArray(original)?original:[]).filter(Boolean).map(edge=>[edge.id,edge]));
  const byType=new Map<string,string[]>();
  for(const edge of visible){
    if(existing.get(edge.id)?.type!==edge.type)continue;
    const ids=byType.get(edge.type)??[];
    ids.push(edge.id);
    byType.set(edge.type,ids);
  }
  return <Group id="edit/outgoing" title="Outgoing relations" count={edges.length||undefined} icon={<ArrowUpRight size={16}/>}
    open={!!focus?.startsWith('relation:')} className="le-relations" action={
      <Button className="le-add" onClick={()=>{
        setPage(pageStart(edges.length));
        fold('edit/outgoing',false);
        onChange([...edges,newEdge()]);
      }}><Plus size={15}/>Add relation</Button>}>
    {names.error&&<div role="alert">Target names unavailable. <Button onClick={names.retry}>Retry names</Button></div>}
    <Pager offset={offset} total={edges.length} onChange={setPage}/>
    {visible.map(edge=><LinkEditor key={edge.id} edge={edge} names={labels}
      resolved={edge.target&&byAddress.get(address(edge.target))} original={existing.get(edge.id)}
      source={source} ids={byType.get(edge.type)??[]} focused={focus==='relation:'+edge.id}
      update={next=>onChange(edges.map(old=>old===edge?next:old))} remove={()=>onChange(edges.filter(old=>old!==edge))}/>)}
  </Group>;
}
