import {createContext,Fragment,useContext,useId,useState} from 'react';
import {ArrowDown,ArrowUp,Boxes,ChevronRight,Plus,SlidersHorizontal,Trash2} from 'lucide-react';
import {Button,Field,Pager,TagInput,pageSize,pageStart} from '../kit/Controls';
import {RadioGroup,Switch} from '../kit/Inputs';
import {DefinitionPicker,SchemaContext,Select,Sheet,TextField,Typed,useNames,useSchema} from './controls';
import {valid} from './draft';
import {asList,createDefinition,dependencies,descriptor,fieldType,freeKey,isPrimitive,keyFor,optionKey,optionName,primitiveNames,
  type Attribute,type Definition,type Descriptor,type EnumOption} from './model';
import {templateFields,renderTemplate} from './template';

// The value resolver checks uniqueness only for named members with a
// category origin. Propagate relation scope through nested composites.
// In the panel of a definition a field unfolds under its row. A form is only for something new.
export const InPlace=createContext(false);
export const FieldScope=createContext<'category'|'relation'>('category');

const choices=Object.entries(primitiveNames).map(([id,name])=>({id,name}));
const numeric=(type:string)=>['number','integer','decimal'].includes(type);
export function EnumOptions({value=[],onChange}:{value?:EnumOption[],onChange:(options:EnumOption[])=>void}){
  const id=useId();
  return <Field label="Options" htmlFor={id}>
    <TagInput id={id} item="option" label="Options" value={value.map(optionKey)}
      onChange={keys=>onChange(keys.map(key=>value.find(item=>optionKey(item)===key)??key))}/>
  </Field>;
}

function Rules({value,onChange,member}:{value:Descriptor,onChange:(next:Partial<Descriptor>)=>void,member:boolean}){
  const scope=useContext(FieldScope),inPlace=useContext(InPlace);
  const {type='composite'}=value;
  function bound(text:string){return !text?undefined:type==='decimal'?text:Number(text)}
  const typed=isPrimitive(type)&&!['reference','map','list','composite'].includes(type);
  const usual=!member?null:type==='boolean'?<Select label="Default" value={value.default===undefined?'':String(value.default)}
      options={[{id:'',name:'Unset'},{id:'true',name:'True'},{id:'false',name:'False'}]}
      onChange={v=>onChange({default:v?v==='true':undefined})}/>:
    type==='enum'?<Select label="Default" value={String(value.default??'')}
      options={[{id:'',name:'Unset'},...(value.options??[]).map(o=>({id:optionKey(o),name:optionName(o)}))]}
      onChange={v=>onChange({default:v||undefined})}/>:
    typed&&<TextField label="Default" type={type==='date'?'date':type==='integer'||type==='number'?'number':'text'}
        step={type==='integer'?1:'any'} value={String(value.default??'')} placeholder="Unset"
        onChange={text=>onChange({default:numeric(type)?bound(text):text||undefined})}/>;
  const flags=member&&<div className="ls-line">
    <Switch label="Required" checked={!!value.required} onChange={required=>onChange({required})}/>
    {scope==='category'&&<Switch label="Unique" checked={!!value.unique} onChange={unique=>onChange({unique})}/>}
  </div>;
  return <>
    {!inPlace&&flags}
    {numeric(type)?<div className="ls-numbers">
      {(['min','max'] as const).map(key=><TextField key={key} label={key==='min'?'Minimum':'Maximum'}
        type={type==='decimal'?'text':'number'} inputMode="decimal" step={type==='integer'?1:'any'}
        value={value[key]} onChange={text=>onChange({[key]:bound(text)})}/>)}
      <TextField label="Unit" value={value.unit} onChange={unit=>onChange({unit:unit||undefined})}/>
      {type==='decimal'&&<TextField label="Precision" type="number" min="0" step="1" value={value.precision}
        onChange={text=>onChange({precision:text?Number(text):undefined})}/>}
      {usual}
    </div>:usual}
    {/* In the panel an emptied box already means no default. */}
    {member&&value.default!==undefined&&!(inPlace&&typed)&&<Button onClick={()=>onChange({default:undefined})}>Clear default</Button>}
    {/* In the panel they share the last line with the order of the field. */}
    {inPlace&&flags}
  </>;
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
  return <SchemaContext.Provider value={context}><InPlace.Provider value={false}><TypeBuilder {...props} inline onSave={apply}/></InPlace.Provider></SchemaContext.Provider>;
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

export function ValueEditor({value,onChange,label='Field type',depth=0,typed}:{
  // The type is already chosen next to the name.
  typed?:boolean,value:Descriptor,onChange:(next:Descriptor)=>void,label?:string,depth?:number
}){
  const {staged,stage}=useSchema(),inPlace=useContext(InPlace);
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
    {!typed&&<DefinitionPicker kind="type" label={label} value={value.type} options={[...choices,...inline]} onChange={change}/>}
    {fillable(value.type)&&<Filling value={value} onChange={onChange}/>}
    {!typed&&<div className="ls-end"><Button onClick={()=>setCreating(createDefinition('type'))}><Plus size={15}/>New type</Button></div>}
    {creating&&<InlineType draft={creating} onCancel={()=>setCreating(undefined)} onSave={doc=>{
      stage(doc);change(doc.id);setCreating(undefined);
    }}/>}
    {value.type==='reference'&&<DefinitionPicker multiple kind="category" label="Target categories"
      placeholder="Any entity" options={[{id:'entity',name:'Any entity'},{id:'project',name:'Project'}]}
      value={asList(value.target)} onChange={ids=>patch({target:ids.length?ids:undefined})}/>}
    {value.type==='enum'&&<EnumOptions value={value.options} onChange={options=>patch({options})}/>}
    {value.type==='enum'&&inPlace&&!value.options?.length&&<p className="la-hint">Add an option to save this list.</p>}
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
    <SchemaContext.Provider value={context}>
      <ValueEditor value={field} onChange={next=>setField({...next,name:field.name,key:field.key})}/>
    </SchemaContext.Provider>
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
  const inPlace=useContext(InPlace),[open,setOpen]=useState<string>();
  const [editing,setEditing]=useState<{index:number,draft:Attribute}>();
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
      {!single&&!validation&&!inPlace&&<Button variant="secondary" onClick={()=>setEditing({index:fields.length,draft:{key:'',name:'',type:'text'}})}>
        <Plus size={15}/>Add field
      </Button>}
    </div>
    {!fields.length&&!inPlace&&<p>Choose a built-in type, a typed list or a reusable composite.</p>}
    {visible.map((field,i)=>{
      const index=offset+i;
      const key=JSON.stringify([field.key,visible.slice(0,i).filter(item=>item.key===field.key).length]),change=(next:Descriptor)=>onChange(fields.map((old,i)=>i===index?{...next,name:(next as Attribute).name??field.name,key:field.key}:old));
      return <Fragment key={key}><div className="ls-line ls-definition">
        <Button className="ls-expand" aria-label={'Edit '+field.name} aria-expanded={inPlace?open===key:undefined}
          onClick={()=>inPlace?setOpen(open===key?undefined:key):setEditing({index,draft:field})}>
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
      </div>
      {inPlace&&open===key&&<div className="ls-inner"><TextField label="Field name" value={field.name} onChange={name=>change({...field,name} as Descriptor)}/>
        <ValueEditor value={field} onChange={change}/></div>}</Fragment>;
    })}
    {inPlace&&!single&&!validation&&<div className="ls-add"><Plus size={14}/><Typed label="New inner field" placeholder="Add field" value="" again
      save={async name=>onChange([...fields,{key:freeKey(name,fields.map(field=>field.key)),name,type:'text'}])}/></div>}
    <Pager offset={offset} total={fields.length} onChange={setStart}/>
    {editing&&<FieldForm {...editing} existing={editing.index<fields.length} onCancel={()=>setEditing(undefined)}
      onSave={field=>{
        const next=[...fields];next[editing.index]=field;onChange(next);setStart(pageStart(editing.index));setEditing(undefined);
      }}/>}
  </section>;
}

// How a value of this type is typed in and printed, with sample data to try it.
export function TypeLook({doc,update}:{doc:Definition,update:(patch:Partial<Definition>)=>void}){
  const [samples,setSamples]=useState(new Map<string,string>());
  const [offset,setOffset]=useState(0);
  const {enumeration,fields,template}=look(doc);
  const preview=renderTemplate(template,fields,samples);
  return <>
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
  </>;
}
// Only the controls use fallbacks. Unknown hints stay in the source
// document unless the author explicitly edits them.
export function look(doc:Definition){
  const fields=templateFields(doc.attributes??[]);
  return {enumeration:(doc.type??(doc.options?'enum':'composite'))==='enum',fields,
    template:typeof doc.display==='string'?doc.display:fields.map(f=>'{'+f.key+'}').join(' ')};
}

export type EditorProps={
  draft:Definition,onSave:(next:Definition)=>void,onCancel?:()=>void,inline?:boolean,
  busy?:boolean,error?:string,isNew?:boolean
};
export function TypeBuilder({draft,onSave,onCancel=()=>{},inline=false,isNew=false,busy,error}:EditorProps){
  const [doc,setDoc]=useState(draft);
  const {editable}=useSchema();
  const [tab,setTab]=useState('Fields');
  const update=(patch:Partial<Definition>)=>setDoc({...doc,...patch});
  const {enumeration,fields,template}=look(doc);
  const invalid=enumeration?!doc.options?.length:renderTemplate(template,fields,new Map())===undefined;
  return <Sheet title={inline||isNew?'New type':'Edit type'} icon={Boxes} action={inline?'Use type':'Review changes'}
    dirty={doc!==draft} busy={busy} error={error} onClose={onCancel} disabled={!editable||busy||!doc.name?.trim()||invalid||doc===draft}
    onSubmit={()=>onSave({...doc,name:doc.name.trim()})}>
    <TextField initial label="Type name" required value={doc.name} onChange={name=>update({name})}/>
    <RadioGroup segmented label="Type settings" value={tab} onChange={setTab}
      options={['Fields','Appearance','Validation'].map(name=>({id:name,name}))}/>
    {tab==='Fields'&&<>
      <Select label="Structure" value={enumeration?'enum':'composite'}
        options={[{id:'composite',name:'Composite'},{id:'enum',name:'Enum'}]} onChange={type=>{
          if(type!==(enumeration?'enum':'composite'))update({type,attributes:undefined,options:undefined,display:undefined});
        }}/>
      {enumeration?<><EnumOptions value={doc.options} onChange={options=>update({options})}/>
        <Switch label="Allow own text" checked={!!doc.open} onChange={open=>update({open:open||undefined})}/></>:
        <Fields fields={doc.attributes} onChange={attributes=>update({attributes})}/>}
    </>}
    {tab==='Appearance'&&<TypeLook doc={doc} update={update}/>}
    {tab==='Validation'&&<>
      {enumeration?<><p>Only the listed option keys are valid.</p>
        <EnumOptions value={doc.options} onChange={options=>update({options})}/></>:<>
        <p>Open a field to edit its rules. Set uniqueness on named category fields.</p>
        <Fields validation title="Field rules" fields={doc.attributes} onChange={attributes=>update({attributes})}/>
      </>}
    </>}
    {invalid&&tab!=='Appearance'&&<p className="lk-error">{enumeration?'Add an option.':'Check the template in Appearance.'}</p>}
  </Sheet>;
}
