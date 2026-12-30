import {useEffect,useState} from 'react';
import {Braces,Columns3,Contact,FileText,ReceiptText,Table2,Workflow,type LucideIcon} from 'lucide-react';
import {Field,MultiSelect} from '../kit/Controls';
import type {FieldSummary} from '../host';
import type {Column} from '../views/registry';
import {isColumns,nameColumn} from '../views/rowModel';
import {kinds,layoutOf,type Binding,type Kind} from '../presentations/model';
import {DefinitionPicker,Select,message,useSchema} from './controls';
import type {Definition} from './model';

const icons:Record<Kind,LucideIcon>={article:FileText,profile:Contact,endpoint:Braces,table:Table2,column:Columns3,process:Workflow,document:ReceiptText};
type Choice=Pick<FieldSummary,'key'|'name'|'type'> & {origin?:string};

// Fields a category gives its entities, including inherited ones. The first
// fifty cover every bundled layout, and a bound key stays listed regardless.
function useCategoryFields(parent?:string,bundles?:string[]){
  const {client,base,editable}=useSchema();
  const [fields,setFields]=useState<Choice[]>([]);
  const [error,setError]=useState('');
  const query=JSON.stringify([parent,bundles]);
  // A save only reads the same question again, so the last answer stays until the new one.
  useEffect(()=>{setFields([])},[client,query]);
  useEffect(()=>{
    setError('');
    if(!client||!editable||!parent&&!bundles?.length)return;
    const abort=new AbortController();
    client.query({type:'definitionFields',parent,bundles},abort.signal).then(page=>{
      if(!abort.signal.aborted&&page.revision===base)setFields(page.items.map(({ref,...f})=>({...f,origin:ref.id})));
    },e=>{if(!abort.signal.aborted)setError(message(e))});
    return ()=>abort.abort();
  },[client,base,editable,query]);
  return {fields,error};
}
export function ReadingLayout({doc,patch,bare}:{bare?:boolean,doc:Definition,patch:(change:Partial<Definition>)=>void}){
  const own=doc.presentation as Record<string,unknown>|undefined;
  const layout=layoutOf({presentation:own});
  const inherited=useCategoryFields(doc.parent,doc.bundles);
  const rows=typeof layout.rows==='string'?layout.rows:undefined;
  const child=useCategoryFields(rows);
  const local:Choice[]=[...(doc.attributes??[]).filter(f=>f.key).map(f=>({key:f.key!,name:f.name??f.key!,type:String(f.type),origin:doc.id})),...inherited.fields];
  const definition=kinds[layout.kind];
  const set=(change:Record<string,unknown>)=>{
    const next:Record<string,unknown>={...own,kind:layout.kind,...change};
    for(const key of Object.keys(next))if(next[key]===undefined)delete next[key];
    patch({presentation:next});
  };
  function options(binding:Binding){
    const source=layout.kind==='process'?child.fields:local,bound=[layout[binding.key]].flat();
    return source.filter(f=>!binding.types||binding.types.includes(f.type)||bound.includes(f.key)).map(f=>({id:f.key,name:f.name}));
  }
  function control(binding:Binding){
    const value=layout[binding.key];
    if(binding.definition)return <DefinitionPicker key={binding.key} kind={binding.definition} label={binding.name} value={typeof value==='string'?value:undefined}
      options={[{id:'',name:'Not set'}]} onChange={id=>set({[binding.key]:id||undefined,...(binding.key==='rows'?{columns:undefined}:{})})}/>;
    if(binding.many)return <Field key={binding.key} label={binding.name}><MultiSelect label={binding.name} placeholder="Choose fields" options={options(binding)}
      value={Array.isArray(value)?value as string[]:[]} onChange={keys=>set({[binding.key]:keys})}/></Field>;
    return <Select key={binding.key} label={binding.name} value={typeof value==='string'?value:''} options={[{id:'',name:'Not shown'},...options(binding)]}
      onChange={key=>set({[binding.key]:key||undefined})}/>;
  }
  const columns:Column[]=isColumns(layout.columns)?layout.columns:[];
  const available=[...new Map([nameColumn,...child.fields.map(f=>({key:f.key,label:f.name,type:f.type,origin:f.origin}) as Column),...columns].map(c=>[c.key,c])).values()];
  return <section className={bare?undefined:'ls-section'}>
    {!bare&&<h3>How it reads</h3>}
    <div role="radiogroup" aria-label="Page layout" className="ls-layouts">
      {(Object.keys(kinds) as Kind[]).map(kind=>{
        const Icon=icons[kind];
        return <label key={kind}><input type="radio" name="layout" checked={layout.kind===kind}
          onChange={()=>patch({presentation:kind==='article'&&!doc.parent?undefined:{kind}})}/>
          <Icon size={16}/><span>{kinds[kind].name}<small>{kinds[kind].detail}</small></span></label>;
      })}
    </div>
    {!own&&doc.parent&&<p>Uses the parent category's layout until you choose one.</p>}
    {definition.bindings.map(control)}
    {layout.kind==='table'&&rows&&<Field label="Columns"><MultiSelect label="Columns" placeholder="Name only" options={available.map(c=>({id:c.key,name:c.label}))}
      value={columns.map(c=>c.key)} onChange={keys=>set({columns:keys.flatMap(key=>available.find(c=>c.key===key)??[])})}/></Field>}
    {(inherited.error||child.error)&&<p role="alert">{inherited.error||child.error}</p>}
  </section>;
}
