import {useRef,useState} from 'react';
import {ArrowRight,Crosshair,Plus,SlidersHorizontal,Trash2} from 'lucide-react';
import {Button,Combobox,Field,MultiSelect,TagInput,type Option} from '../kit/Controls';
import {Group} from '../kit/Group';
import {Confirmation} from '../kit/Overlays';
import {SidePanel,SideLink} from '../entities/SidePanel';
import {kindOf,kinds as fieldKinds} from '../entities/Properties';
import {passing,settled,useSteady,useWorkspace} from '../entities/data';
import {explainIssue} from '../entities/useEditing';
import {readDocument,type Operation,type Ref} from '../host';
import type {SchemaEdge,SchemaNode} from '../pages/types';
import {useSchema} from './controls';
import {asList,keyFor,primitiveNames,type Attribute,type Definition as Doc} from './model';
import {kinds,typeOf} from './SchemaGraph';

type SchemaField=NonNullable<SchemaNode['fields']>[number];
type Ask={title:string,text:string,action:string,run:()=>void};
// A key is only for files and links. People choose the name, the key follows.
export function freeKey(name:string,used:Iterable<string>){
  const taken=new Set(used),base=keyFor(name)||'field';
  let key=base;
  for(let i=2;taken.has(key);i++)key=base+'_'+i;
  return key;
}
// Another type keeps what is common to all of them and drops the old limits.
export function retype(field:Attribute,choice:string):Attribute{
  const {key,name,required}=field,common={key,name,...(required&&{required})};
  if(choice.startsWith('in:'))return {...common,type:'reference',target:choice.slice(3)};
  return {...common,type:choice,...(choice==='list'?{items:'text'}:choice==='map'?{values:'text'}:{})};
}
// Two quick edits in a row: the second one waits until the first is in place.
const simple=['text','markdown','integer','number','decimal','boolean','date','datetime','url','enum','reference','image','file','list'];

// Values of a removed field have nowhere to live, so they leave with it.
// The path is the one the check reports: segments divided by dots.
export function without<T extends {attributes?:unknown}>(doc:T,path:string,source='attributes'):T{
  const next=JSON.parse(JSON.stringify(doc)) as T,keys=[''];
  for(let i=0;i<path.length;i++){
    if(path[i]==='.')keys.push('');
    else{if(path[i]==='\\'&&(path[i+1]==='.'||path[i+1]==='\\'))i++;keys[keys.length-1]+=path[i]}
  }
  const last=keys.pop()!;
  let place:any=source==='attributes'?next.attributes:next;
  for(const key of keys)place=place?.[key];
  if(place)delete place[last];
  return next;
}
const most=200;
export function Definition({node,nodes,edges,names,pick,around}:{node:SchemaNode,nodes:SchemaNode[],edges:SchemaEdge[],names:Map<string,string>,pick:(id?:string)=>void,around?:()=>void}){
  const {client,write,editSchema,notice}=useWorkspace(),{base,...schema}=useSchema();
  const editable=useSteady(schema.editable);
  const {name:kind,icon:Icon,color}=kinds[node.kind],id=node.ref.id;
  const [ask,setAsk]=useState<Ask>(),[options,setOptions]=useState<{key:string,list:string[]}>();
  const live=useRef(base);live.current=base;
  // The check tells what a change would do to the records before it happens.
  async function apply(build:(doc:Doc)=>Doc|undefined,question:Omit<Ask,'run'|'text'>={title:'Change it anyway?',action:'Change'}){
    const cleared=new Map<string,{ref:Ref,fields:{path:string,source?:string}[]}>();
    try{
      const {next,counts,blocking}=await settled(async()=>{
        const revision=live.current,next=build(await readDocument(client,node.ref,revision) as Doc);
        const ops=[next?{op:'put',doc:JSON.parse(JSON.stringify(next))}:{op:'remove',id}] as Operation[];
        const records=new Map<string,Doc>();cleared.clear();
        let result=await client.preview(ops,revision);
        while(next&&result.counts.blocking&&result.blocking.every(item=>item.code==='UNKNOWN_FIELD'&&item.ref&&item.path)){
          if(records.size+result.blocking.length>most)throw Error('More than '+most+' records use this field. Clear it in the table first.');
          for(const item of result.blocking){
            const key=item.ref!.id,before=records.get(key)??await readDocument(client,item.ref!,revision) as Doc;
            if(!cleared.has(key))cleared.set(key,{ref:item.ref!,fields:[]});
            cleared.get(key)!.fields.push({path:item.path!,source:item.source});
            records.set(key,without(before,item.path!,item.source));
          }
          result=await client.preview([...ops,...[...records.values()].map(doc=>({op:'put',doc}) as Operation)],revision);
        }
        return {next,...result};
      });
      if(counts.blocking)throw Error([...new Set(blocking.map(explainIssue))].join(' '));
      const run=()=>write('schema/'+id,async now=>{
        const before=await readDocument(client,node.ref,now) as Doc,changed=build(before);
        // The records are read again: they may have changed while the question was open.
        const records=await Promise.all([...cleared.values()].map(async({ref,fields})=>{
          const old=await readDocument(client,ref,now) as Doc;
          return {old,next:fields.reduce((doc,field)=>without(doc,field.path,field.source),old)};
        }));
        return {ops:[changed?{op:'put',doc:changed}:{op:'remove',id},...records.map(({next})=>({op:'put',doc:next}))] as Operation[],
          undo:[before,...records.map(({old})=>old)].map(doc=>({op:'put',doc})) as Operation[]};
      }).then(()=>{if(!next)pick(undefined)},(e:Error)=>notice('Not saved. '+e.message));
      if(cleared.size)setAsk({...question,text:(cleared.size===1?'1 record has a value here. It is':cleared.size+' records have a value here. They are')+' removed together with the field. Undo brings everything back.',run:()=>void run()});
      else if(counts.review)setAsk({...question,text:(counts.review===1?'1 value':counts.review+' values')+' in the records will no longer fit. Nothing is erased: the values stay in the files, and Undo brings everything back.',run:()=>void run()});
      else await run();
    }catch(e){notice('Not saved. '+(passing(e)?'The project changed. Try again.':(e as Error).message))}
  }
  const attribute=(key:string,change:(field:Attribute)=>Attribute|undefined,question?:Omit<Ask,'run'|'text'>)=>apply(doc=>({...doc,attributes:doc.attributes?.flatMap(field=>field.key===key?change(field)??[]:field)}),question);
  const to=(family:string)=>edges.filter(edge=>edge.source.id===id&&edge.family===family).map(edge=>edge.target.id);
  const categories=nodes.filter(item=>item.kind==='category');
  const named=(list:SchemaNode[]):Option[]=>list.map(item=>({id:item.ref.id,name:item.name}));
  const below=new Set([id]);
  for(let size=0;size!==below.size;){size=below.size;for(const edge of edges)if(edge.family==='inherits'&&below.has(edge.target.id))below.add(edge.source.id)}
  const several=(key:'allowedChildren'|'source'|'target',label:string,family:string,empty:string)=><Field label={label}><MultiSelect label={label} placeholder={empty} value={to(family)} options={named(categories)}
    onChange={ids=>void apply(doc=>{
      // Targets that are not categories, such as a project, stay as they were.
      const next=ids.length?[...asList(doc[key]).filter(item=>!names.has(item)),...ids]:[];
      return {...doc,[key]:next.length?next:undefined};
    })}/></Field>;
  const mark=(other:string)=>{const found=kinds[nodes.find(item=>item.ref.id===other)?.kind??'category'],Mark=found.icon;return <Mark size={16} style={{color:found.color}}/>};
  const uses=edges.flatMap(edge=>{
    const out=edge.source.id===id,other=out?edge.target.id:edge.source.id;
    // What it points at itself is already said in the rows above.
    if(!out&&edge.target.id!==id||out&&edge.family!=='bundle')return [];
    return {id:edge.id,other,title:families[edge.family]?.[out?'out':'into']??edge.family,field:edge.name??edge.key};
  });
  const own=(field:SchemaField)=>field.definitionRef.id===id;
  // A data type that is a list of choices, or a bundle of one value, has no rows of its own.
  const rows=!!node.fields?.length||node.kind==='category'||node.kind==='relation';
  const types:Option[]=[...simple.map(type=>({id:type,name:primitiveNames[type]})),
    ...nodes.filter(item=>item.kind==='type'&&item.ref.id!==id).map(item=>({id:item.ref.id,name:item.name,detail:'Data type'})),
    ...categories.map(item=>({id:'in:'+item.ref.id,name:item.name,detail:'Records'}))];
  function choose(field:SchemaField,choice:string){
    if(choice==='enum'){setOptions({key:field.key,list:[]});return}
    setOptions(undefined);
    void attribute(field.key,old=>retype(old,choice),{title:'Change the type of “'+field.name+'”?',action:'Change type'});
  }
  function add(name:string){
    const text=name.trim();
    if(text)void apply(doc=>({...doc,attributes:[...doc.attributes??[],{key:freeKey(text,[...doc.attributes??[],...node.fields??[]].map(field=>field.key)),name:text,type:'text'}]}));
  }
  return <SidePanel label={kind+' '+node.name} kind={kind} icon={<Icon size={18}/>} color={color} name={node.name} close={()=>pick(undefined)}
    rename={editable?name=>apply(doc=>({...doc,name})):undefined} actions={<>
      {around&&<Button variant="icon" aria-label="Show around it" title="Show only what is connected to it" onClick={around}><Crosshair size={16}/></Button>}
      {editable&&<Button variant="icon" aria-label="All settings" title="All settings" onClick={()=>editSchema(node.kind,id)}><SlidersHorizontal size={16}/></Button>}
      {editable&&<Button variant="icon" aria-label={'Delete '+kind.toLowerCase()} title="Delete" onClick={()=>void apply(()=>undefined,{title:'Delete “'+node.name+'”?',action:'Delete'})}><Trash2 size={16}/></Button>}</>}>
    {node.kind==='category'&&<fieldset className="la-form le-properties" disabled={!editable}>
      <Field label="Kind of"><Combobox label="Kind of" value={to('inherits')[0]??''} options={[{id:'',name:'Nothing, stands on its own'},...named(categories.filter(item=>!below.has(item.ref.id)))]} onChange={parent=>void apply(doc=>({...doc,parent:parent||undefined}))}/></Field>
      {several('allowedChildren','Can contain','children','Anything')}</fieldset>}
    {node.kind==='relation'&&<fieldset className="la-form le-properties" disabled={!editable}>{several('source','From','source','Any record')}{several('target','To','target','Any record')}</fieldset>}
    {rows&&<Group id="definition/fields" title="Fields" count={node.fieldCount??0}>
      <table className="lp-props la-fields" aria-label="Fields">
        <thead><tr><th>Name</th><th>Type</th><th/></tr></thead>
        <tbody>{node.fields?.map(field=>{
          const type=typeOf(field,node,edges,names),FieldIcon=fieldKinds[kindOf(field.type)][1],mine=own(field);
          const target=type.id&&names.has(type.id)?type.id:undefined,value=field.type==='reference'&&target?'in:'+target:field.typeRef?.id??(field.type==='list'&&target?'':field.type);
          return [<tr key={field.key} data-field={field.key}>
            <th scope="row"><FieldIcon size={14}/>{mine&&editable?<Typed label={'Name of '+field.name} value={field.name} save={name=>attribute(field.key,old=>({...old,name}))}/>:<span>{field.name}</span>}</th>
            <td>{mine&&editable?<Combobox label={'Type of '+field.name} value={options?.key===field.key?'enum':value} placeholder={type.name} options={types} onChange={choice=>choose(field,choice)}/>:<span>{type.name}</span>}
              {!mine&&<small>from {names.get(field.definitionRef.id)??'another definition'}</small>}</td>
            <td><span className="la-tools">{target&&<Button variant="icon" aria-label={'Go to '+names.get(target)} title={'Go to '+names.get(target)} onClick={()=>pick(target)}><ArrowRight size={14}/></Button>}
              {mine&&editable&&<><Button variant="icon" aria-label={'Settings of '+field.name} title="Limits, unit, default and more" onClick={()=>editSchema(node.kind,id,field.key)}><SlidersHorizontal size={13}/></Button>
                <Button variant="icon" aria-label={'Remove '+field.name} title="Remove field" onClick={()=>void attribute(field.key,()=>undefined,{title:'Remove “'+field.name+'”?',action:'Remove field'})}><Trash2 size={13}/></Button></>}</span></td></tr>,
            options?.key===field.key&&<tr key={field.key+'/options'} className="la-options"><td colSpan={3}><Field label="Choices"><TagInput label={'Choices of '+field.name} item="option" value={options.list} onChange={list=>{
              setOptions({key:field.key,list});
              if(list.length)void attribute(field.key,old=>({...retype(old,'enum'),options:list}));
            }}/></Field></td></tr>];
        })}
          {editable&&<tr className="la-new"><th scope="row" colSpan={3}><Plus size={14}/><Typed label="New field" placeholder="Add field" value="" save={async name=>add(name)} again/></th></tr>}</tbody></table></Group>}
    {[...Map.groupBy(uses,use=>use.title)].map(([title,items])=><Group key={title} id={'definition/'+title} title={title} count={items.length}>
      <div role="list">{items.map(item=><SideLink key={item.id} name={names.get(item.other)??'Hidden definition'} detail={item.field} icon={mark(item.other)} open={()=>pick(item.other)}/>)}</div></Group>)}
    {ask&&<Confirmation title={ask.title} action={ask.action} onCancel={()=>setAsk(undefined)} onConfirm={()=>{ask.run();setAsk(undefined)}}><p>{ask.text}</p></Confirmation>}
  </SidePanel>;
}
// Text that is always ready to be typed in and looks like plain text until then.
function Typed({label,value,placeholder,save,again}:{label:string,value:string,placeholder?:string,save:(text:string)=>Promise<unknown>,again?:boolean}){
  const [text,setText]=useState<string>();
  const cancel=useRef(false);
  function commit(){
    const next=text?.trim();
    if(cancel.current||!next||next===value){cancel.current=false;setText(undefined);return}
    if(again)setText(undefined);
    // The new words stay until the project has them, so the old ones never flash.
    void save(next).finally(()=>setText(now=>now===text?undefined:now));
  }
  return <input className="la-typed" aria-label={label} placeholder={placeholder} value={text??value} onChange={event=>setText(event.target.value)} onBlur={commit} onKeyDown={event=>{
    if(event.nativeEvent.isComposing)return;
    if(event.key==='Enter'){event.preventDefault();if(again)commit();else event.currentTarget.blur()}
    if(event.key==='Escape'&&text!==undefined){event.preventDefault();event.stopPropagation();cancel.current=true;event.currentTarget.blur()}
  }}/>;
}
export const families:Record<string,{out:string,into:string}>={
  inherits:{out:'Kind of',into:'Kinds'},bundle:{out:'Includes',into:'Included in'},field:{out:'Uses type',into:'Used by'},
  reference:{out:'Refers to',into:'Referred to by'},children:{out:'Contains',into:'Can be inside'},source:{out:'Starts at',into:'Start of'},target:{out:'Ends at',into:'End of'}
};
