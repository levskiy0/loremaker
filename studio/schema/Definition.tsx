import {Fragment,useMemo,useRef,useState} from 'react';
import {ArrowDown,ArrowRight,ArrowUp,Crosshair,Plus,SlidersHorizontal,Trash2} from 'lucide-react';
import {Button,Combobox,Field,Weight,type Option} from '../kit/Controls';
import {Switch} from '../kit/Inputs';
import {Group} from '../kit/Group';
import {Confirmation} from '../kit/Overlays';
import {SidePanel,SideLink} from '../entities/SidePanel';
import {kindOf,kinds as fieldKinds} from '../entities/Properties';
import {PictureTabs,hasPicture} from '../entities/Picture';
import {passing,settled,useKept,useRequest,useSteady,useWorkspace} from '../entities/data';
import {explainIssue} from '../entities/useEditing';
import {CategoryAppearance} from '../views/ViewEditor';
import {readDocument,type Operation,type Ref} from '../host';
import type {SchemaEdge,SchemaNode} from '../pages/types';
import {DefinitionPicker,SchemaContext,Select,TextField,Typed,useSchema} from './controls';
import {merge,useDefinitionDraft} from './draft';
import {asList,dependencies,freeKey,primitiveNames,type Attribute,type Definition as Doc} from './model';
import {ReadingLayout} from './ReadingLayout';
import {EnumOptions,FieldScope,InPlace,TypeLook,ValueEditor,look} from './TypeBuilder';
import {kinds,typeOf} from './SchemaGraph';

type SchemaField=NonNullable<SchemaNode['fields']>[number];
type Question=Pick<Ask,'title'|'action'>;
type Ask={title:string,text:string,action:string,answer:(yes:boolean)=>void};
// Another type keeps what is common to all of them and drops the old limits.
export function retype(field:Attribute,choice:string):Attribute{
  const {key,name,required}=field,common={key,name,...(required&&{required})};
  if(choice.startsWith('in:'))return {...common,type:'reference',target:choice.slice(3)};
  return {...common,type:choice,...(choice==='list'?{items:'text'}:choice==='map'?{values:'text'}:{})};
}
// Two quick edits in a row: the second one waits until the first is in place.
const simple=['text','markdown','integer','number','decimal','boolean','date','datetime','url','enum','reference','image','file','list','map','composite'];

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
// The same panel over any page: opened from the list of definitions or from a field of a record.
export function DefinitionPanel({id:first,field,close}:{id:string,field?:string,close:()=>void}){
  const {project}=useSchema();
  const [at,go]=useState({id:first,field});
  const near=useRequest({type:'schemaWindow',id:at.id,depth:1}),all=useRequest({type:'schemaWindow'});
  const around=useKept(near?.data,project+'/'+at.id,near?.error),whole=useKept(all?.data,project,all?.error);
  const nodes=useMemo(()=>[...new Map([...whole?.nodes??[],...around?.nodes??[]].map(node=>[node.ref.id,node])).values()],[whole,around]);
  const edges=useMemo(()=>[...new Map([...whole?.edges??[],...around?.edges??[]].map(edge=>[edge.id,edge])).values()],[whole,around]);
  const names=useMemo(()=>new Map(nodes.map(node=>[node.ref.id,node.name])),[nodes]);
  const node=around?.nodes.find(node=>node.ref.id===at.id);
  return node?<Definition key={at.id} node={node} nodes={nodes} edges={edges} names={names} complete={whole?.complete} field={at.field} pick={id=>id?go({id,field:undefined}):close()}/>:
    near?.error&&!passing(near.error)?<SidePanel label="Definition" kind="Definition" icon={<SlidersHorizontal size={18}/>} close={close}><p role="alert">This definition is not available.</p></SidePanel>:null;
}
export function Definition({node,nodes,edges,names,pick,around,field:asked,complete}:{field?:string,complete?:boolean,node:SchemaNode,nodes:SchemaNode[],edges:SchemaEdge[],names:Map<string,string>,pick:(id?:string)=>void,around?:()=>void}){
  const {client,write,notice}=useWorkspace(),context=useSchema(),{base,...schema}=context;
  const editable=useSteady(schema.editable);
  const {name:kind,icon:Icon,color}=kinds[node.kind],id=node.ref.id;
  const [ask,setAsk]=useState<Ask>(),[opened,unfold]=useState(asked);
  // Data types made on the way are saved together with the field that uses them.
  const [staged,stage]=useState<Doc[]>([]),fresh=useRef(staged);
  const live=useRef(base);live.current=base;
  // The check tells what a change would do to the records before it happens.
  async function apply(build:(doc:Doc)=>Doc|undefined,question:Question={title:'Change it anyway?',action:'Change'},extra:Doc[]=[]):Promise<boolean>{
    const cleared=new Map<string,{ref:Ref,fields:{path:string,source?:string}[]}>();
    try{
      const {next,counts,blocking}=await settled(async()=>{
        const revision=live.current,next=build(await readDocument(client,node.ref,revision) as Doc);
        const ops=[...extra.map(doc=>({op:'put',doc})),next?{op:'put',doc:JSON.parse(JSON.stringify(next))}:{op:'remove',id}] as Operation[];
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
        return {ops:[...extra.map(doc=>({op:'put',doc})),changed?{op:'put',doc:changed}:{op:'remove',id},...records.map(({next})=>({op:'put',doc:next}))] as Operation[],
          undo:[...[before,...records.map(({old})=>old)].map(doc=>({op:'put',doc})),...extra.map(({id})=>({op:'remove',id}))] as Operation[]};
      }).then(()=>{if(!next)pick(undefined);return true},(e:Error)=>{notice('Not saved. '+e.message);return false});
      const text=cleared.size?(cleared.size===1?'1 record has a value here. It is':cleared.size+' records have a value here. They are')+' removed together with the field. Undo brings everything back.':
        counts.review?(counts.review===1?'1 value':counts.review+' values')+' in the records will not fit this. Nothing is erased: the values stay in the files, and Undo brings everything back.':'';
      if(text&&!await new Promise<boolean>(answer=>setAsk({...question,text,answer})))return false;
      return await run();
    }catch(e){notice('Not saved. '+(passing(e)?'The project changed. Try again.':(e as Error).message));return false}
  }
  const {doc,change,events}=useDefinitionDraft(node.ref,async(from,next)=>{
    const turned=next.attributes?.find(field=>from.attributes?.some(old=>old.key===field.key&&old.type!==field.type)),extra=dependencies(next,fresh.current);
    const saved=await apply(now=>merge(from,next,now),turned&&{title:'Change the type of “'+turned.name+'”?',action:'Change type'},extra);
    if(saved&&extra.length)stage(fresh.current=fresh.current.filter(item=>!extra.includes(item)));
    return saved;
  });
  const patch=(next:Partial<Doc>)=>change(doc=>({...doc,...next}));
  const adjust=(key:string,edit:(field:Attribute)=>Attribute)=>change(doc=>({...doc,attributes:doc.attributes?.map(field=>field.key===key?edit(field):field)}));
  function move(key:string,by:number){change(doc=>{
    const list=[...doc.attributes??[]],at=list.findIndex(field=>field.key===key);
    list.splice(at+by,0,...list.splice(at,1));
    return {...doc,attributes:list};
  })}
  const attribute=(key:string,change:(field:Attribute)=>Attribute|undefined,question?:Question)=>apply(doc=>({...doc,attributes:doc.attributes?.flatMap(field=>field.key===key?change(field)??[]:field)}),question);
  const below=new Set([id]);
  for(let size=0;size!==below.size;){size=below.size;for(const edge of edges)if(edge.family==='inherits'&&below.has(edge.target.id))below.add(edge.source.id)}
  const endpoints=[{id:'entity',name:'Any entity'},{id:'project',name:'Project'}];
  const end=(key:'source'|'target',label:string)=><DefinitionPicker multiple kind="category" label={label} placeholder="Any record" known={names} options={endpoints}
    value={asList(doc?.[key])} onChange={ids=>patch({[key]:ids.length?ids:undefined})}/>;
  const bundles=<DefinitionPicker multiple kind="field" label="Includes" placeholder="No shared fields" exclude={id} known={names}
    value={doc?.bundles??[]} onChange={ids=>patch({bundles:ids.length?ids:undefined})}/>;
  const mark=(other:string)=>{const found=kinds[nodes.find(item=>item.ref.id===other)?.kind??'category'],Mark=found.icon;return <Mark size={16} style={{color:found.color}}/>};
  const uses=edges.flatMap(edge=>{
    const out=edge.source.id===id,other=out?edge.target.id:edge.source.id;
    // What it points at itself is already said in the rows above.
    if(!out&&edge.target.id!==id||out&&edge.family!=='bundle')return [];
    return {id:edge.id,other,title:families[edge.family]?.[out?'out':'into']??edge.family,field:edge.name??edge.key};
  });
  // A data type that is a list of choices, or a bundle of one value, has no rows of its own.
  const single=node.kind==='field'&&doc?.key!==undefined,choices=node.kind==='type'&&!!doc&&look(doc).enumeration;
  // Fields of an included bundle name this definition as their owner, but are kept in the bundle.
  const own=(field:SchemaField)=>field.definitionRef.id===id&&(!doc||single||!!doc.attributes?.some(item=>item.key===field.key));
  const origin=(field:SchemaField)=>names.get(field.definitionRef.id===id?doc?.bundles?.find(bundle=>nodes.find(item=>item.ref.id===bundle)?.fields?.some(item=>item.key===field.key))??'':field.definitionRef.id)??'another definition';
  const rows=!single&&!choices;
  // The picture lists the first fields only. The rest of its own fields are listed here too.
  const listed:SchemaField[]=[...node.fields??[],...(doc?.attributes??[]).filter(field=>!node.fields?.some(other=>other.key===field.key))
    .map(field=>({key:field.key,name:field.name,type:field.type,definitionRef:node.ref,inherited:false}) as SchemaField)];
  const types:Option[]=[...simple.map(type=>({id:type,name:primitiveNames[type]})),
    ...nodes.filter(item=>item.kind==='type'&&item.ref.id!==id).map(item=>({id:item.ref.id,name:item.name,detail:'Data type'})),
    ...nodes.filter(item=>item.kind==='category').map(item=>({id:'in:'+item.ref.id,name:item.name,detail:'Records'}))];
  // A choice needs its list first, so its settings unfold right away.
  function choose(field:SchemaField,choice:string){
    if(choice==='enum')unfold(field.key);
    adjust(field.key,old=>retype(old,choice));
  }
  function add(name:string){
    const text=name.trim();
    if(text)void apply(doc=>({...doc,attributes:[...doc.attributes??[],{key:freeKey(text,[...doc.attributes??[],...node.fields??[]].map(field=>field.key)),name:text,type:'text'}]}));
  }
  const settings={...context,editable,staged,stage:(item:Doc)=>stage(fresh.current=[...fresh.current,item])};
  return <SchemaContext.Provider value={settings}><InPlace.Provider value={true}><FieldScope.Provider value={node.kind==='relation'?'relation':'category'}><SidePanel events={events} label={kind+' '+node.name} kind={kind} icon={<Icon size={18}/>} color={color} name={node.name} close={()=>pick(undefined)}
    rename={editable?name=>apply(doc=>({...doc,name})):undefined} actions={<>
      {around&&<Button variant="icon" aria-label="Show around it" title="Show only what is connected to it" onClick={around}><Crosshair size={16}/></Button>}
      {editable&&<Button variant="icon" aria-label={'Delete '+kind.toLowerCase()} title="Delete" onClick={()=>void apply(()=>undefined,{title:'Delete “'+node.name+'”?',action:'Delete'})}><Trash2 size={16}/></Button>}</>}>
    {doc&&node.kind!=='type'&&<fieldset className="la-form le-properties" disabled={!editable}>
      {node.kind==='category'&&<><DefinitionPicker kind="category" label="Kind of" exclude={below} known={names} value={doc.parent??''} options={[{id:'',name:'Nothing, stands on its own'}]} onChange={parent=>patch({parent:parent||undefined})}/>
        {bundles}
        <Field label="Records inside"><Switch label="Only of chosen categories" checked={doc.allowedChildren!==undefined} onChange={on=>patch({allowedChildren:on?[]:undefined})}/></Field>
        {doc.allowedChildren!==undefined&&<DefinitionPicker multiple kind="category" label="Can contain" placeholder="Nothing" known={names} value={asList(doc.allowedChildren)} onChange={allowedChildren=>patch({allowedChildren})}/>}</>}
      {node.kind==='field'&&bundles}
      {node.kind==='relation'&&<>{end('source','From')}{end('target','To')}
        <TextField label="Read backwards" placeholder="For example, Owned by" value={doc.inverse} onChange={inverse=>patch({inverse:inverse||undefined})}/>
        <Field label="Weight"><Weight value={String(doc.weight??1)} onChange={weight=>patch({weight:Number(weight)})}/></Field>
        <Field label="Loops"><Switch label="Prevent cycles" checked={!!doc.acyclic} onChange={acyclic=>patch({acyclic})}/></Field></>}</fieldset>}
    {doc&&node.kind==='type'&&<fieldset className="la-form le-properties" disabled={!editable}>
      <Select label="Structure" value={choices?'enum':'composite'} options={[{id:'composite',name:'Group of fields'},{id:'enum',name:'Choice'}]}
        onChange={type=>{if(type!==(choices?'enum':'composite'))patch({type,attributes:undefined,options:undefined,display:undefined})}}/>
      {choices&&<><EnumOptions value={doc.options} onChange={options=>patch({options})}/>
        {!doc.options?.length&&<p className="la-hint">Add an option to save this list.</p>}
        <Field label="Own text"><Switch label="Allow own text" checked={!!doc.open} onChange={open=>patch({open:open||undefined})}/></Field></>}</fieldset>}
    {doc&&single&&<Group id="definition/value" title="Value"><fieldset className="la-form ls-schema" disabled={!editable}>
      <ValueEditor value={doc as Attribute} onChange={next=>change(()=>next as Doc)}/></fieldset></Group>}
    {rows&&<Group id="definition/fields" title="Fields" count={Math.max(node.fieldCount??0,listed.length)}>
      <table className="lp-props la-fields" aria-label="Fields">
        <thead><tr><th>Name</th><th>Type</th><th/></tr></thead>
        <tbody>{listed.map(field=>{
          const type=typeOf(field,node,edges,names),FieldIcon=fieldKinds[kindOf(field.type)][1],mine=own(field),local=mine?doc?.attributes?.find(item=>item.key===field.key):undefined,at=local?doc!.attributes!.indexOf(local):-1,open=opened===field.key&&!!local;
          const target=type.id&&names.has(type.id)?type.id:undefined,value=local&&local.type!==field.type?local.type:field.type==='reference'&&target?'in:'+target:field.typeRef?.id??(field.type==='list'&&target?'':field.type);
          return <Fragment key={field.key}><tr data-field={field.key} data-open={open||undefined}>
            <th scope="row"><FieldIcon size={14}/>{mine&&editable?<Typed label={'Name of '+field.name} value={field.name} save={name=>attribute(field.key,old=>({...old,name}))}/>:<span>{field.name}</span>}</th>
            <td>{mine&&editable?<Combobox label={'Type of '+field.name} value={value} placeholder={type.name} options={types} onChange={choice=>choose(field,choice)}/>:<span>{type.name}</span>}
              {!mine&&<small>from {origin(field)}</small>}</td>
            <td><span className="la-tools">{target&&<Button variant="icon" aria-label={'Go to '+names.get(target)} title={'Go to '+names.get(target)} onClick={()=>pick(target)}><ArrowRight size={14}/></Button>}
              {mine&&editable&&<><Button variant="icon" aria-label={'Settings of '+field.name} aria-expanded={open} title="Limits, unit, default and more" onClick={()=>unfold(open?undefined:field.key)}><SlidersHorizontal size={13}/></Button>
                <Button variant="icon" aria-label={'Remove '+field.name} title="Remove field" onClick={()=>void attribute(field.key,()=>undefined,{title:'Remove “'+field.name+'”?',action:'Remove field'})}><Trash2 size={13}/></Button></>}</span></td></tr>
            {open&&<tr className="la-options"><td colSpan={3}><fieldset className="la-form la-set ls-schema" aria-label={'Settings of '+field.name} disabled={!editable}>
              {/* With more types than one window holds, the search below finds the rest. */}
              <ValueEditor typed={complete} value={local!} onChange={next=>adjust(field.key,old=>({...next,key:old.key,name:old.name}))}/>
              {local!.type==='enum'&&!local!.options?.length&&<p className="la-hint">Add an option to save this list.</p>}
              {doc!.attributes!.length>1&&<div className="ls-end"><Button disabled={!at} aria-label={'Move '+field.name+' up'} onClick={()=>move(field.key,-1)}><ArrowUp size={14}/>Move up</Button>
                <Button disabled={at===doc!.attributes!.length-1} aria-label={'Move '+field.name+' down'} onClick={()=>move(field.key,1)}><ArrowDown size={14}/>Move down</Button></div>}
            </fieldset></td></tr>}</Fragment>;
        })}
          {editable&&<tr className="la-new"><th scope="row" colSpan={3}><Plus size={14}/><Typed label="New field" placeholder="Add field" value="" save={async name=>add(name)} again/></th></tr>}</tbody></table></Group>}
    {doc&&node.kind==='category'&&<>
      <Group id="definition/reads" title="How it reads"><fieldset className="la-form ls-schema" disabled={!editable}><ReadingLayout bare doc={doc} patch={patch}/></fieldset></Group>
      <Group closed id="definition/picture" title="Picture"><fieldset className="la-form ls-schema" aria-label="Picture" disabled={!editable}>
        <p>Records of this category show it until they get their own.</p>
        <PictureTabs value={doc} change={({symbol,asset})=>patch({symbol,asset})} remove={hasPicture(doc)?()=>patch({symbol:undefined,asset:undefined}):undefined}/></fieldset></Group>
      <Group closed id="definition/look" title="On the graph"><fieldset className="la-form ls-schema" disabled={!editable}><CategoryAppearance bare id={id} name={doc.name} style={doc} parent={doc.parent} patch={patch}/></fieldset></Group></>}
    {doc&&node.kind==='type'&&!choices&&<Group id="definition/values" title="How values look"><fieldset className="la-form ls-schema" disabled={!editable}><TypeLook doc={doc} update={patch}/></fieldset></Group>}
    {[...Map.groupBy(uses,use=>use.title)].map(([title,items])=><Group key={title} id={'definition/'+title} title={title} count={items.length}>
      <div role="list">{items.map(item=><SideLink key={item.id} name={names.get(item.other)??'Hidden definition'} detail={item.field} icon={mark(item.other)} open={()=>pick(item.other)}/>)}</div></Group>)}
    {ask&&<Confirmation title={ask.title} action={ask.action} onCancel={()=>{ask.answer(false);setAsk(undefined)}} onConfirm={()=>{ask.answer(true);setAsk(undefined)}}><p>{ask.text}</p></Confirmation>}
  </SidePanel></FieldScope.Provider></InPlace.Provider></SchemaContext.Provider>;
}
export const families:Record<string,{out:string,into:string}>={
  inherits:{out:'Kind of',into:'Kinds'},bundle:{out:'Includes',into:'Included in'},field:{out:'Uses type',into:'Used by'},
  reference:{out:'Refers to',into:'Referred to by'},children:{out:'Contains',into:'Can be inside'},source:{out:'Starts at',into:'Start of'},target:{out:'Ends at',into:'End of'}
};
