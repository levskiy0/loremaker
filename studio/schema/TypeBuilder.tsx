import {createContext,useContext,useEffect,useId,useState} from 'react';
import {ArrowDown,ArrowUp,Boxes,ChevronRight,Plus,SlidersHorizontal,Trash2} from 'lucide-react';
import {Button,Field,Pager,TagInput,pageSize,pageStart} from '../kit/Controls';
import {RadioGroup,Switch} from '../kit/Inputs';
import {DefinitionPicker,Navigation,SchemaContext,Select,Sheet,TextField,message,useNames,useSchema} from './controls';
import {asList,createDefinition,dependencies,descriptor,fieldType,isPrimitive,keyFor,optionKey,optionName,primitiveNames,
  type Attribute,type Definition,type Descriptor,type EnumOption} from './model';
import type {ResponseFor} from '../host';
import {templateFields,renderTemplate} from './template';

// The value resolver checks uniqueness only for named members with a
// category origin. Propagate relation scope through nested composites.
// The field to open at once when its list is set up from a record.
export const OpenField=createContext<string|undefined>(undefined);
export const FieldScope=createContext<'category'|'relation'>('category');

const choices=Object.entries(primitiveNames).map(([id,name])=>({id,name}));
const numeric=(type:string)=>['number','integer','decimal'].includes(type);
function EnumOptions({value=[],onChange}:{value?:EnumOption[],onChange:(options:EnumOption[])=>void}){
  const id=useId();
  return <Field label="Options" htmlFor={id}>
    <TagInput id={id} item="option" label="Options" value={value.map(optionKey)}
      onChange={keys=>onChange(keys.map(key=>value.find(item=>optionKey(item)===key)??key))}/>
  </Field>;
}

function Rules({value,onChange,member}:{value:Descriptor,onChange:(next:Partial<Descriptor>)=>void,member:boolean}){
  const scope=useContext(FieldScope);
  const {type='composite'}=value;
  function bound(text:string){return !text?undefined:type==='decimal'?text:Number(text)}
  return <>
    {member&&<div className="ls-line">
      <Switch label="Required" checked={!!value.required} onChange={required=>onChange({required})}/>
      {scope==='category'&&<Switch label="Unique" checked={!!value.unique} onChange={unique=>onChange({unique})}/>}
    </div>}
    {numeric(type)&&<>
      {type==='decimal'&&<TextField label="Precision" type="number" min="0" step="1" value={value.precision}
        onChange={text=>onChange({precision:text?Number(text):undefined})}/>}
      {(['min','max'] as const).map(key=><TextField key={key} label={key==='min'?'Minimum':'Maximum'}
        type={type==='decimal'?'text':'number'} inputMode="decimal" step={type==='integer'?1:'any'}
        value={value[key]} onChange={text=>onChange({[key]:bound(text)})}/>)}
      <TextField label="Unit" value={value.unit} onChange={unit=>onChange({unit:unit||undefined})}/>
    </>}
    {member&&(type==='boolean'?<Select label="Default" value={value.default===undefined?'':String(value.default)}
      options={[{id:'',name:'Unset'},{id:'true',name:'True'},{id:'false',name:'False'}]}
      onChange={v=>onChange({default:v?v==='true':undefined})}/>:
    type==='enum'?<Select label="Default" value={String(value.default??'')}
      options={[{id:'',name:'Unset'},...(value.options??[]).map(o=>({id:optionKey(o),name:optionName(o)}))]}
      onChange={v=>onChange({default:v||undefined})}/>:
    isPrimitive(type)&&!['reference','map','list','composite'].includes(type)&&
      <TextField label="Default" type={type==='date'?'date':type==='integer'||type==='number'?'number':'text'}
        step={type==='integer'?1:'any'} value={String(value.default??'')} placeholder="Unset"
        onChange={text=>onChange({default:numeric(type)?bound(text):text||undefined})}/>)}
    {member&&value.default!==undefined&&<Button onClick={()=>onChange({default:undefined})}>Clear default</Button>}
  </>;
}

function valid(value:Descriptor):boolean {
  if(value.type==='enum')return !!value.options?.length;
  if(value.type==='map'||value.type==='list')return valid(descriptor(value.type==='map'?value.values:value.items));
  return true;
}

// Each mounted field or inline type owns its pending definitions. Only an
// explicit Apply transfers referenced definitions to the caller above it.
function useInlineTypes<T extends Partial<Descriptor>>(onSave:(value:T)=>void) {
  const parent=useSchema();
  const [pending,setPending]=useState<Definition[]>([]);
  const context={...parent,staged:[...parent.staged,...pending],stage:(doc:Definition)=>setPending(list=>[...list,doc])};
  function apply(value:T){
    dependencies(value,pending).forEach(parent.stage);
    onSave(value);
  }
  return {context,apply};
}
function InlineType({onSave,...props}:EditorProps){
  const {context,apply}=useInlineTypes(onSave);
  return <SchemaContext.Provider value={context}><TypeBuilder {...props} inline onSave={apply}/></SchemaContext.Provider>;
}

const fillable=(type:string)=>['text','enum','reference'].includes(type);
// The same choice in plain words: type anything, pick from a list, or both.
function Filling({value,onChange}:{value:Descriptor,onChange:(next:Descriptor)=>void}){
  const listed=value.type!=='text',way=!listed?'text':value.open?'both':'list';
  const {items,values,attributes,...base}=value;
  function fill(way:string){
    if(way==='text'){const {options,target,open,default:_,...rest}=base;onChange({...rest,type:'text'})}
    else if(listed)onChange({...base,open:way==='both'||undefined});
    else{const {default:_,...rest}=base;onChange({...rest,type:'enum',open:way==='both'||undefined})}
  }
  return <>
    <Field label="Filled in"><RadioGroup segmented label="Filled in" value={way} onChange={fill}
      options={[{id:'text',name:'Any text'},{id:'list',name:'From a list'},{id:'both',name:'List or own text'}]}/></Field>
    {listed&&<Field label="The list"><RadioGroup segmented label="The list" value={value.type} onChange={type=>{
      if(type===value.type)return;
      const {options,target,default:_,...rest}=base;
      onChange({...rest,type});
    }} options={[{id:'enum',name:'Written here'},{id:'reference',name:'Records'}]}/></Field>}
  </>;
}

function ValueEditor({value,onChange,label='Field type',depth=0}:{
  value:Descriptor,onChange:(next:Descriptor)=>void,label?:string,depth?:number
}){
  const {staged,stage}=useSchema();
  const [creating,setCreating]=useState<Definition>();
  const patch=(next:Partial<Descriptor>)=>onChange({...value,...next});
  const change=(type:string)=>{
    if(type===value.type)return;
    const {items,values,attributes,options,open,target,precision,min,max,unit,default:initial,...common}=value;
    onChange({...common,type,...(type==='list'?{items:'text'}:type==='map'?{values:'text'}:{})});
  };
  const nested=value.type==='list'?'items':value.type==='map'?'values':undefined;
  const inline=staged.map(({id,name})=>({id,name}));
  return <>
    <DefinitionPicker kind="type" label={label} value={value.type} options={[...choices,...inline]} onChange={change}/>
    {fillable(value.type)&&<Filling value={value} onChange={onChange}/>}
    <div className="ls-end"><Button onClick={()=>setCreating(createDefinition('type'))}><Plus size={15}/>New type</Button></div>
    {creating&&<InlineType draft={creating} onCancel={()=>setCreating(undefined)} onSave={doc=>{
      stage(doc);change(doc.id);setCreating(undefined);
    }}/>}
    {value.type==='reference'&&<DefinitionPicker multiple kind="category" label="Target categories"
      placeholder="Any entity" options={[{id:'entity',name:'Any entity'},{id:'project',name:'Project'}]}
      value={asList(value.target)} onChange={ids=>patch({target:ids.length?ids:undefined})}/>}
    {value.type==='enum'&&<EnumOptions value={value.options} onChange={options=>patch({options})}/>}
    {value.type==='composite'&&<Fields fields={value.attributes} onChange={attributes=>patch({attributes})}/>}
    {nested&&depth<15&&<div className="ls-inner" key={nested}>
      <ValueEditor label={nested==='items'?'List item type':'Map value type'} depth={depth+1} value={descriptor(value[nested])}
        onChange={next=>patch({[nested]:next})}/>
    </div>}
    <Rules value={value} onChange={patch} member={depth===0}/>
  </>;
}

function FieldForm({draft,onSave,onCancel,existing}:{draft:Attribute,onSave:(field:Attribute)=>void,onCancel:()=>void,existing:boolean}){
  const {context,apply}=useInlineTypes(onSave);
  const [field,setField]=useState(draft);
  const [keyEdited,setKeyEdited]=useState(existing);
  const keyError=field.key.includes('.')||['__proto__','prototype','constructor','<<'].includes(field.key)?'Choose another key.':undefined;
  return <Sheet title={existing?'Edit field':'Add field'} icon={SlidersHorizontal} action="Apply field"
    dirty={field!==draft} onClose={onCancel} disabled={!field.name.trim()||!field.key.trim()||!!keyError||!valid(field)}
    onSubmit={()=>apply({...field,name:field.name.trim(),key:field.key.trim()})}>
    <TextField label="Field name" initial required value={field.name}
      onChange={name=>setField({...field,name,key:keyEdited?field.key:keyFor(name)})}/>
    <TextField label="Field key" value={field.key} error={keyError} required readOnly={existing}
      onChange={key=>{setKeyEdited(true);setField({...field,key})}}/>
    <OpenField.Provider value={undefined}><SchemaContext.Provider value={context}>
      <ValueEditor value={field} onChange={next=>setField({...next,name:field.name,key:field.key})}/>
    </SchemaContext.Provider></OpenField.Provider>
  </Sheet>;
}

function constraints(field:Attribute,category:boolean) {
  const info=[field.required?'Required':'Optional'];
  if(category&&field.unique)info.push('Unique');
  if(field.precision!==undefined)info.push(field.precision+' decimal places');
  if(field.min!==undefined)info.push('Min '+field.min);
  if(field.max!==undefined)info.push('Max '+field.max);
  if(field.options)info.push(field.options.length+' options');
  if(field.default!==undefined)info.push('Default '+JSON.stringify(field.default));
  return info.join(' · ');
}

export function Fields({fields=[],onChange,title='Fields',single=false,validation=false}:{
  fields?:Attribute[],title?:string,onChange:(fields:Attribute[])=>void,single?:boolean,validation?:boolean
}){
  const scope=useContext(FieldScope);
  const wanted=useContext(OpenField),at=fields.findIndex(field=>field.key===wanted);
  const [editing,setEditing]=useState<{index:number,draft:Attribute}>();
  // The panel below has to stand before a second one opens over it.
  useEffect(()=>{if(at>=0)setEditing({index:at,draft:fields[at]})},[]);
  const [start,setStart]=useState(0);
  const {staged}=useSchema();
  const offset=Math.min(start,pageStart(fields.length-1));
  const visible=fields.slice(offset,offset+pageSize);
  const ids=visible.map(field=>{
    let item:Descriptor=field;
    while(item.type==='list'||item.type==='map')item=descriptor(item.type==='list'?item.items:item.values);
    return item.type;
  }).filter(id=>!isPrimitive(id));
  const savedNames=useNames('type',ids.filter(id=>!staged.some(doc=>doc.id===id)));
  const names=new Map([...savedNames,...staged.map(d=>[d.id,d.name] as const)]);
  function move(from:number,to:number) {
    const sorted=[...fields];
    sorted.splice(to,0,...sorted.splice(from,1));
    onChange(sorted);
    setStart(pageStart(to));
  }
  return <section className="ls-section">
    <div className="ls-heading"><h3>{title}</h3>
      {!single&&!validation&&<Button variant="secondary" onClick={()=>setEditing({index:fields.length,draft:{key:'',name:'',type:'text'}})}>
        <Plus size={15}/>Add field
      </Button>}
    </div>
    {!fields.length&&<p>Choose a built-in type, a typed list or a reusable composite.</p>}
    {visible.map((field,i)=>{
      const index=offset+i;
      return <div className="ls-line ls-definition" key={JSON.stringify([field.key,visible.slice(0,i).filter(item=>item.key===field.key).length])}>
        <Button className="ls-expand" aria-label={'Edit '+field.name} onClick={()=>setEditing({index,draft:field})}>
          <span>{field.name}<small>{validation?constraints(field,scope==='category'):fieldType(field,names)+(field.required?' · Required':'')}</small></span><ChevronRight size={14}/>
        </Button>
        {!single&&!validation&&<>
          <Button variant="icon" aria-label={'Move '+field.name+' up'} title="Move up" disabled={!index}
            onClick={()=>move(index,index-1)}><ArrowUp size={15}/></Button>
          <Button variant="icon" aria-label={'Move '+field.name+' down'} title="Move down" disabled={index===fields.length-1}
            onClick={()=>move(index,index+1)}><ArrowDown size={15}/></Button>
          <Button variant="icon" aria-label={'Remove '+field.name} title="Remove field"
            onClick={()=>onChange(fields.filter((_,i)=>i!==index))}><Trash2 size={15}/></Button>
        </>}
      </div>;
    })}
    <Pager offset={offset} total={fields.length} onChange={setStart}/>
    {editing&&<FieldForm {...editing} existing={editing.index<fields.length} onCancel={()=>setEditing(undefined)}
      onSave={field=>{
        const next=[...fields];next[editing.index]=field;onChange(next);setStart(pageStart(editing.index));setEditing(undefined);
      }}/>}
  </section>;
}

function Usages({id,isNew}:{id:string,isNew:boolean}){
  const {client,project,base,editable}=useSchema();
  const [stack,setStack]=useState<(string|null)[]>([null]);
  const cursor=stack.at(-1);
  const [offset,setOffset]=useState(0);
  const [result,setResult]=useState<ResponseFor<{type:'impact',ref:{id:string,project:string}}>>();
  const [error,setError]=useState('');
  useEffect(()=>{
    if(isNew||!client||!editable)return;
    const controller=new AbortController();
    setResult(undefined);setOffset(0);setError('');
    client.query({type:'impact',ref:{project,id},cursor,fresh:true},controller.signal).then(page=>{
      if(controller.signal.aborted)return;
      if(page.revision!==base)setError(message('STALE_BASE'));
      else setResult(page);
    },e=>{if(!controller.signal.aborted)setError(message(e))});
    return ()=>controller.abort();
  },[id,client,base,project,cursor,isNew,editable]);
  if(isNew||!client)return <p>No saved usages yet.</p>;
  if(error||!editable)return <p role="alert">{error||'Editing paused.'}</p>;
  if(!result)return <p role="status">Loading usages…</p>;
  const nodes=result.nodes.filter(row=>row.ref.id!==id);
  return <>
    {nodes.slice(offset,offset+pageSize).map(row=><p key={row.ref.id}>{row.name??'Untitled'}</p>)}
    {!nodes.length&&result.complete&&<p>No saved usages.</p>}
    {!result.complete&&!result.next&&<p role="status">Only part of the usage list is available.</p>}
    <Pager offset={offset} total={nodes.length} onChange={setOffset}/>
    <Navigation previous={cursor?()=>setStack(stack.slice(0,-1)):undefined}
      next={result.next?()=>setStack([...stack,result.next]):undefined}/>
  </>;
}

export type EditorProps={
  draft:Definition,onSave:(next:Definition)=>void,onCancel?:()=>void,inline?:boolean,
  busy?:boolean,error?:string,isNew?:boolean
};
export function TypeBuilder({draft,onSave,onCancel=()=>{},inline=false,isNew=false,busy,error}:EditorProps){
  const [doc,setDoc]=useState(draft);
  const {editable}=useSchema();
  const [tab,setTab]=useState('Fields');
  const [samples,setSamples]=useState(new Map<string,string>());
  const [offset,setOffset]=useState(0);
  const update=(patch:Partial<Definition>)=>setDoc({...doc,...patch});
  const enumeration=(doc.type??(doc.options?'enum':'composite'))==='enum';
  const fields=templateFields(doc.attributes??[]);
  // Only the controls use fallbacks. Unknown hints stay in the source
  // document unless the author explicitly edits them.
  const template=typeof doc.display==='string'?doc.display:fields.map(f=>'{'+f.key+'}').join(' ');
  const preview=renderTemplate(template,fields,samples);
  const invalid=enumeration?!doc.options?.length:preview===undefined;
  return <Sheet title={inline||isNew?'New type':'Edit type'} icon={Boxes} action={inline?'Use type':'Review changes'}
    dirty={doc!==draft} busy={busy} error={error} onClose={onCancel} disabled={!editable||busy||!doc.name?.trim()||invalid||doc===draft}
    onSubmit={()=>onSave({...doc,name:doc.name.trim()})}>
    <TextField initial label="Type name" required value={doc.name} onChange={name=>update({name})}/>
    <RadioGroup segmented label="Type settings" value={tab} onChange={setTab}
      options={['Fields','Appearance','Validation','Usages'].map(name=>({id:name,name}))}/>
    {tab==='Fields'&&<>
      <Select label="Structure" value={enumeration?'enum':'composite'}
        options={[{id:'composite',name:'Composite'},{id:'enum',name:'Enum'}]} onChange={type=>{
          if(type!==(enumeration?'enum':'composite'))update({type,attributes:undefined,options:undefined,display:undefined});
        }}/>
      {enumeration?<><EnumOptions value={doc.options} onChange={options=>update({options})}/>
        <Switch label="Allow own text" checked={!!doc.open} onChange={open=>update({open:open||undefined})}/></>:
        <Fields fields={doc.attributes} onChange={attributes=>update({attributes})}/>}
    </>}
    {tab==='Appearance'&&<>
      <Select label="Editor" value={doc.editor==='stacked'?'stacked':'inline'} options={[{id:'inline',name:'Inline'},{id:'stacked',name:'Stacked'}]}
        onChange={editor=>update({editor})}/>
      {enumeration?<p>Enum values display their option labels.</p>:<>
        <TextField label="Display template" value={template} onChange={display=>update({display})}
          error={preview===undefined?'Use only the field paths below, enclosed in braces.':undefined}/>
        <div className="ls-line">{fields.slice(offset,offset+pageSize).map(f=><Button key={f.key} onClick={()=>update({display:template+'{'+f.key+'}'})}>
          {'{'+f.key+'}'}
        </Button>)}</div>
        <section className="ls-section"><h3>Test data</h3>
          {fields.slice(offset,offset+pageSize).map(f=>{
            const props={label:'Sample '+f.name,value:samples.get(f.key)??'',onChange:(value:string)=>setSamples(new Map(samples).set(f.key,value))};
            return f.type==='enum'?<Select {...props} key={f.key} options={(f.options??[]).map(o=>({id:optionKey(o),name:optionName(o)}))}/>:
              <TextField {...props} key={f.key}/>;
          })}
          <Pager offset={offset} total={fields.length} onChange={setOffset}/>
          <output aria-label="Display preview">{preview||'Enter sample values'}</output>
        </section>
      </>}
    </>}
    {tab==='Validation'&&<>
      {enumeration?<><p>Only the listed option keys are valid.</p>
        <EnumOptions value={doc.options} onChange={options=>update({options})}/></>:<>
        <p>Open a field to edit its rules. Set uniqueness on named category fields.</p>
        <Fields validation title="Field rules" fields={doc.attributes} onChange={attributes=>update({attributes})}/>
      </>}
    </>}
    {tab==='Usages'&&<Usages id={doc.id} isNew={isNew||inline}/>}
    {invalid&&tab!=='Appearance'&&<p className="lk-error">{enumeration?'Add an option.':'Check the template in Appearance.'}</p>}
  </Sheet>;
}
