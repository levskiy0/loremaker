import {useEffect,useState} from 'react';
import {ArrowUpRight,FolderTree,Layers3} from 'lucide-react';
import {Button} from '../kit/Controls';
import {Switch} from '../kit/Inputs';
import type {FieldSummary,Page,SessionClient} from '../host';
import {CategoryAppearance} from '../views/ViewEditor';
import {Picture,PictureTabs,hasPicture} from '../entities/Picture';
import {ReadingLayout} from './ReadingLayout';
import {DefinitionPicker,Navigation,Sheet,TextField,message,useSchema} from './controls';
import {Fields,type EditorProps} from './TypeBuilder';
import {asList,isPrimitive,names,primitiveNames,type Attribute,type Definition} from './model';

function Origin({source,close}:{source:FieldSummary,close:()=>void}){
  const {client,base}=useSchema();
  const [doc,setDoc]=useState<Definition>();
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!client)return;
    const controller=new AbortController();
    client.query({type:'get',ref:source.ref,fresh:true},controller.signal).then(({revision,header})=>{
      if(controller.signal.aborted)return;
      if(revision!==base||!header)setError(message('STALE_BASE'));
      else setDoc(header as Definition);
    },e=>{if(!controller.signal.aborted)setError(message(e))});
    return ()=>controller.abort();
  },[client,source,base]);
  const field=doc?.key?doc:doc?.attributes?.find(item=>item.key===source.key);
  return <Sheet title="Definition origin" icon={FolderTree} onClose={close} error={error}>
    {doc&&<TextField label={names[doc.kind]+' name'} value={doc.name??'Untitled'} readOnly onChange={()=>{}}/>}
    <h3>{source.name}</h3><p>{isPrimitive(source.type)?primitiveNames[source.type]:source.type}</p>
    {field?.required&&<p>Required</p>}
    {field?.default!==undefined&&<p>Default · {JSON.stringify(field.default)}</p>}
    <Button variant="secondary" onClick={close}>Back</Button>
  </Sheet>;
}
function Inherited({parent,bundles}:{parent?:string,bundles?:string[]}){
  const {client,base,editable}=useSchema();
  const [source,setSource]=useState<FieldSummary>();
  const [stack,setStack]=useState<(string|null)[]>([null]);
  const cursor=stack.at(-1);
  const [page,setPage]=useState<Page<FieldSummary>>();
  const [error,setError]=useState('');
  useEffect(()=>{
    if(!client||!editable)return;
    const abort=new AbortController();
    setError('');setPage(undefined);
    client.query({type:'definitionFields',parent,bundles,cursor},abort.signal).then(result=>{
      if(abort.signal.aborted)return;
      if(result.revision!==base)setError(message('STALE_BASE'));
      else setPage(result);
    },e=>{if(!abort.signal.aborted)setError(message(e))});
    return ()=>abort.abort();
  },[base,client,cursor,parent,bundles,editable]);
  return <section className="ls-section">
    <h3>Inherited fields</h3>
    {error?<p role="alert">{error}</p>:!page?<p>Reading definitions…</p>:
      !page.items.length&&!page.next?<p>No inherited fields.</p>:page.items.map((item,index)=>
        <Button className="ls-expand" key={index} aria-label={item.name+' from '+item.origin} onClick={()=>setSource(item)}>
          <span>{item.name}<small>From {item.origin}</small></span><ArrowUpRight size={15}/>
        </Button>)}
    <Navigation previous={cursor?()=>setStack(stack.slice(0,-1)):undefined}
      next={page?.next?()=>setStack([...stack,page.next]):undefined}/>
    {source&&<Origin source={source} close={()=>setSource(undefined)}/>}
  </section>;
}
export function CategoryEditor({category,onSave,onCancel=()=>{},isNew,busy,error}:Omit<EditorProps,'draft'> & {
  category:Definition,client?:SessionClient
}){
  const [doc,setDoc]=useState(category);
  const {editable}=useSchema();
  const bundle=doc.kind==='field';
  const simple=isNew&&!bundle&&!doc.parent&&!doc.bundles?.length&&!doc.attributes?.length&&doc.allowedChildren===undefined&&!doc.renderer&&!doc.presentation;
  const patch=(change:Partial<Definition>)=>setDoc({...doc,...change});
  const title=bundle?'bundle':'category';
  const single=bundle&&doc.key!==undefined;
  const fields=single?[doc as Attribute]:doc.attributes;
  return <Sheet title={(isNew?'Create ':'Edit ')+title} icon={bundle?Layers3:FolderTree} busy={busy}
    dirty={doc!==category} onClose={onCancel} action={simple?'Save':'Review changes'} error={error}
    disabled={!editable||busy||!doc.name?.trim()||doc===category}
    onSubmit={()=>onSave({...doc,name:doc.name.trim()})}>
    <TextField initial label={names[doc.kind]+' name'} required value={doc.name} onChange={name=>patch({name})}/>
    {!bundle&&<DefinitionPicker kind="category" label="Parent category" exclude={doc.id} value={doc.parent}
      options={[{id:'',name:'No parent'}]} onChange={parent=>patch({parent:parent||undefined})}/>}
    {(doc.parent||!!doc.bundles?.length)&&<Inherited key={JSON.stringify([doc.parent,doc.bundles])} parent={doc.parent} bundles={doc.bundles}/>}
    <Fields title={bundle?'Fields':'Local fields'} fields={fields} single={single}
      onChange={attributes=>single?setDoc(attributes[0] as Definition):patch({attributes})}/>
    <section className="ls-section">
      <h3>Field presets</h3>
      <DefinitionPicker kind="field" multiple label="Bundles" exclude={doc.id} value={doc.bundles??[]}
        placeholder="Attach a bundle" onChange={bundles=>patch({bundles:bundles.length?bundles:undefined})}/>
    </section>
    {!bundle&&!simple&&<section className="ls-section" aria-label="Picture">
      <div className="ls-heading"><h3>Picture</h3>{hasPicture(doc)&&<><span className="ls-picture"><Picture symbol={doc.symbol} asset={doc.asset}/></span>
        <Button onClick={()=>patch({symbol:undefined,asset:undefined})}>Remove picture</Button></>}</div>
      <p>Records of this category show it until they get their own.</p>
      <PictureTabs value={doc} change={({symbol,asset})=>patch({symbol,asset})}/>
    </section>}
    {!bundle&&<ReadingLayout doc={doc} patch={patch}/>}
    {!bundle&&<section className="ls-section">
      <h3>Child entities</h3>
      <Switch label="Restrict child categories" checked={doc.allowedChildren!==undefined}
        onChange={restrict=>patch({allowedChildren:restrict?[]:undefined})}/>
      {doc.allowedChildren!==undefined&&<DefinitionPicker multiple label="Allowed children" kind="category" value={asList(doc.allowedChildren)}
        placeholder="No child entities" onChange={allowedChildren=>patch({allowedChildren})}/>}
      <CategoryAppearance id={doc.id} name={doc.name} style={doc} parent={doc.parent} patch={patch}/>
    </section>}
  </Sheet>;
}
