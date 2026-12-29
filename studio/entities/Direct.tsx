import {useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode,type Ref as ReactRef} from 'react';
import {ArrowDownUp,CornerLeftUp,Folder,Tags,type LucideIcon} from 'lucide-react';
import {Button,TagInput} from '../kit/Controls';
import {DefinitionPicker,useSchema} from '../schema/controls';
import {readDocument} from '../host';
import type {Attribute,Definition} from '../schema/model';
import type {Edge,Entity} from './Drafts';
import {Editor,LinkEditor,Reference} from './Fields';
import {replaced,useAhead,useStaged,type Save} from './inline';
import {useWorkspace} from './data';

// The name is its own input. There is no separate form to open.
export function NameEdit({value,save,open,buttonRef}:{value:string,save:Save,open?:number,buttonRef?:ReactRef<HTMLButtonElement>}){
  const [shown,run]=useAhead(value);
  const [draft,edit]=useState<string>();
  const [error,warn]=useState('');
  const started=useRef(value);
  const {hold,notice}=useWorkspace();
  const token=useRef({});
  // The keyboard returns to the name it came from.
  const returning=useRef(false);
  const button=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(draft===undefined&&returning.current){returning.current=false;button.current?.focus({preventScroll:true})}},[draft]);
  const begin=(text=shown)=>{started.current=value;warn('');edit(text)};
  useEffect(()=>{if(open)begin()},[open]);
  const latest=useRef<{draft?:string,commit:(text:string,quiet?:boolean)=>void}>(null!);
  function commit(text:string,quiet=false){
    const next=text.trim();
    hold(token.current,false);
    if(!quiet)edit(undefined);
    if(!next||next===started.current)return;
    run(next,()=>save(doc=>replaced(doc,'name',started.current,next))).catch((e:Error)=>{
      if(quiet)notice('Not saved. '+e.message);else{hold(token.current,true);edit(next);warn(e.message)}
    });
  }
  latest.current={draft,commit};
  // Selecting another record can remove the field before it loses focus.
  useEffect(()=>()=>{const {draft,commit}=latest.current;if(draft!==undefined)commit(draft,true)},[]);
  if(draft===undefined)return <h2 aria-label={shown}><button type="button" aria-label={'Rename '+shown} ref={node=>{button.current=node;if(typeof buttonRef==='function')buttonRef(node);else if(buttonRef)buttonRef.current=node}} className="ld-text" title="Click to rename" onClick={()=>begin()}>{shown}</button></h2>;
  return <div className="ld-name"><input autoFocus aria-label="Entity name" className="le-name" value={draft} onFocus={e=>e.currentTarget.select()}
    onChange={e=>{hold(token.current,true);edit(e.target.value)}} onBlur={()=>commit(draft)} onKeyDown={e=>{
      if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();returning.current=true;e.currentTarget.blur()}
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();returning.current=true;hold(token.current,false);latest.current.draft=undefined;edit(undefined)}
    }}/>{error&&<p role="alert" className="lk-error">{error}</p>}</div>;
}

// The page holds only part of a long article, so editing loads all of it.
export function ArticleEdit({refId,save,whole,children,label='Article',rows=6}:{refId:string,save:Save,whole?:string,children:(edit?:()=>void)=>ReactNode,label?:string,rows?:number}){
  const {client,base,project}=useSchema();
  const {notice}=useWorkspace();
  const [body,open]=useState<string>();
  async function begin(){
    if(whole!==undefined){open(whole);return}
    if(!client)return;
    try{open(((await readDocument(client,{project,id:refId},base)) as Entity).body??'')}
    catch{notice('The article is not available right now. Try again in a moment.')}
  }
  return body===undefined?<>{children(()=>void begin())}</>:<ArticleText key={refId} label={label} rows={rows} body={body} close={()=>open(undefined)}
    save={(before,next)=>save(doc=>replaced(doc,'body',before,next))}/>;
}
function ArticleText({body,label,rows,close,save}:{body:string,label:string,rows:number,close:()=>void,save:(before:string,next:string)=>Promise<unknown>}){
  const before=useRef(body);
  const {value,change,flush,cancel,error,dirty}=useStaged(body,async next=>{await save(before.current,next);before.current=next},undefined,1500);
  const hint=useId();
  return <div className="ld-article">
    <textarea autoFocus className="lk-input" onFocus={e=>{const end=e.target.value.length;e.target.setSelectionRange(end,end)}} aria-label={label} aria-describedby={hint} rows={rows} value={value} placeholder="Write in Markdown"
      onChange={e=>change(e.target.value)} onBlur={async()=>{if(await flush())close()}}
      onKeyDown={e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();close()}
        if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();e.currentTarget.blur()}
      }}/>
    <small id={hint}>{dirty?'Saves by itself':'Markdown'} · Esc cancels typing</small>
    {error&&<p role="alert" className="lk-error">{error}</p>}
  </div>;
}

export function Details({doc,save}:{doc:Entity,save:Save}){
  const {project}=useSchema();
  const [error,warn]=useState('');
  const pick=<K extends 'category'|'parent'|'tags'>(key:K,before:Entity[K])=>(next:Entity[K])=>{
    warn('');
    return save(doc=>replaced(doc,key,before,next));
  };
  const failed=(e:Error)=>warn(e.message);
  const [category,setCategory]=useAhead(doc.category);
  const [parent,setParent]=useAhead(typeof doc.parent==='string'?doc.parent:undefined);
  const saved=Array.isArray(doc.tags)?doc.tags.filter(tag=>typeof tag==='string'):[];
  const [tags,setTags]=useAhead(saved);
  const order=useStaged(typeof doc.order==='number'?String(doc.order):'',next=>save(doc=>{
    const out={...doc,order:next===''?undefined:Number(next)};
    if(next==='')delete out.order;
    return out;
  }),next=>Number.isFinite(Number(next)));
  return <DetailsTable>
    <DetailRow name="Category" icon={Folder}><DefinitionPicker label="Category" kind="category" value={category}
      onChange={next=>{if(next!==category)setCategory(next,()=>pick('category',doc.category)(next)).catch(failed)}}/></DetailRow>
    <DetailRow name="Parent" icon={CornerLeftUp}><Reference label="Parent" placeholder="—" exclude={doc.id} value={parent?{project,id:parent}:undefined}
      onChange={next=>{setParent(next?.id,()=>pick('parent',doc.parent)(next?.id)).catch(failed)}}/></DetailRow>
    <DetailRow name="Tags" icon={Tags}><TagInput value={tags} onChange={next=>{
      // Tags added elsewhere stay. Only the difference is applied.
      setTags(next,()=>save(doc=>{
        const current=Array.isArray(doc.tags)?doc.tags:[];
        const list=[...current.filter(tag=>next.includes(tag)||!tags.includes(tag)),...next.filter(tag=>!current.includes(tag))];
        const out={...doc,tags:list};
        if(!list.length)delete (out as Partial<Entity>).tags;
        return out;
      })).catch(failed);
    }}/></DetailRow>
    <DetailRow name="Order" icon={ArrowDownUp}><input className="lk-input" type="number" step="any" aria-label="Order" placeholder="—" aria-invalid={!!order.error} value={order.value}
      onChange={e=>order.change(e.target.value)} onFocus={e=>e.target.select()} onBlur={()=>void order.flush()} onKeyDown={e=>{
        if(e.key==='Enter')e.currentTarget.blur();
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();order.cancel()}}}/>
      {order.error&&<div role="alert" className="lk-error">{order.error}</div>}</DetailRow>
    {error&&<tr><td colSpan={3}><p role="alert" className="lk-error">{error}</p></td></tr>}
  </DetailsTable>;
}
// The same table as Properties, so both columns line up down the whole card.
export const DetailsTable=({children}:{children:ReactNode})=><table className="lp-props" aria-label="Details">
  <thead><tr><th>Name</th><th>Value</th><th/></tr></thead><tbody>{children}</tbody></table>;
export const DetailRow=({name,icon:Icon,children}:{name:string,icon:LucideIcon,children:ReactNode})=><tr>
  <th scope="row"><Icon size={14}/><span>{name}</span></th><td colSpan={2}>{children}</td></tr>;

// Lists, objects and references open right under their row.
export function ValueEdit({field,value,types,save,close}:{
  field:Attribute,value:unknown,types:Record<string,Definition>,save:(value:unknown)=>Promise<unknown>,close:()=>void
}){
  const root=useRef<HTMLDivElement>(null);
  // Half-typed JSON or a broken number waits in its field and is never saved.
  const valid=useRef(true);
  const json=field.type==='text'&&/\bjson\b/i.test(field.name);
  const staged=useStaged(value,save,next=>{
    if(json&&typeof next==='string'&&next.trim())try{JSON.parse(next)}catch{return false}
    return valid.current;
  });
  useLayoutEffect(()=>{valid.current=!root.current?.querySelector('[aria-invalid=true]')});
  useEffect(()=>root.current?.querySelector<HTMLElement>('input,textarea,button')?.focus(),[]);
  return <div ref={root} className="le-inline ld-value" onKeyDown={e=>{
    // Escape in a dialog or a list opened from here closes only that.
    if(e.key==='Escape'&&!e.defaultPrevented&&root.current?.contains(e.target as Node)&&!(e.target as Element).closest('dialog')){e.preventDefault();e.stopPropagation();staged.cancel();close()}}}>
    <Editor bare label={field.name} field={field} types={types} value={staged.value} original={value} change={staged.change}/>
    {staged.error&&<p role="alert" className="lk-error">{staged.error}</p>}
    <footer><Button onClick={async()=>{if(await staged.flush())close()}}>Done</Button></footer>
  </div>;
}

export const complete=(edge:Edge)=>!!edge.type&&!!edge.target;
export function RelationEdit({edge,source,save,remove,close,fresh}:{
  edge:Edge,source:string,save:(edge:Edge)=>Promise<unknown>,remove:()=>void,close:()=>void,fresh?:boolean
}){
  const staged=useStaged(edge,save,complete);
  const known=!fresh&&staged.value.type===edge.type;
  return <div className="le-inline ld-value">
    <LinkEditor edge={staged.value} source={source} ids={known?[edge.id]:[]} original={fresh?undefined:edge} focused={!!fresh}
      update={staged.change} remove={()=>{staged.cancel();remove()}}/>
    {staged.error&&<p role="alert" className="lk-error">{staged.error}</p>}
    <footer>{fresh&&!complete(staged.value)&&<small>Choose a type and a target. It saves by itself.</small>}
      <Button onClick={async()=>{if(await staged.flush()||fresh)close()}}>Done</Button></footer>
  </div>;
}
