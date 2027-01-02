import {useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode,type Ref as ReactRef} from 'react';
import {flushSync} from 'react-dom';
import {ArrowDownUp,CornerLeftUp,Folder,Tags,type LucideIcon} from 'lucide-react';
import {Button,TagInput} from '../kit/Controls';
import {Stepper} from '../kit/Inputs';
import {DefinitionPicker,useSchema} from '../schema/controls';
import {readDocument} from '../host';
import type {Attribute,Definition} from '../schema/model';
import type {Entity} from './Drafts';
import {Editor,Reference} from './Fields';
import {ordered,replaced,useAhead,useStaged,type Save} from './inline';
import {useWorkspace} from './data';
import {PlainText} from './PlainText';

// Kept by hand: a lazy component shows its fallback once more after it has
// arrived, and the first letters would be typed into that.
let RichText:typeof import('./RichText').default|undefined;
const loadText=()=>import('./RichText').then(module=>{RichText=module.default});
// The same field of a record in the panel, on the page and in the next view.
function useShared(field:string,id?:string){const {project}=useSchema();return id&&JSON.stringify([project,id,field])}
// The name is typed right in the heading. Nothing opens, moves or changes size.
export function NameEdit({save,id,...props}:{id?:string,value:string,save:Save,open?:number,buttonRef?:ReactRef<HTMLElement>}){
  return <Heading label="Entity name" of={useShared('name',id)} commit={(before,next)=>save(doc=>replaced(doc,'name',before,next))} {...props}/>;
}
// What the record is, in a sentence or two. A longer text has its own place.
// Its words can be bold, slanted or a link, like those of the article.
// The editor takes the place of the plain words once they are not being typed in.
export function DescriptionEdit({id,value,editable=true,save}:{id?:string,value:string,editable?:boolean,save:Save}){
  return <LineEdit of={useShared('description',id)} label="Description" placeholder="Add a description…" {...{value,editable}}
    save={(before,next)=>save(doc=>replaced(doc,'description',before||undefined,next||undefined))}/>;
}
// A sentence or two with words that can be bold, slanted or a link.
export function LineEdit({of,value,label,placeholder,editable=true,save}:{of?:string,value:string,label:string,placeholder:string,editable?:boolean,save:(before:string,next:string)=>Promise<unknown>}){
  const box=useRef<HTMLDivElement>(null),[ready,set]=useState(!!RichText);
  // Words that are still on their way to the file are already the text.
  const [shown]=useAhead(value,of);
  useEffect(()=>{
    if(ready)return;
    let gone=false;
    const swap=()=>{if(!gone&&RichText&&!box.current?.contains(document.activeElement))flushSync(()=>set(true))},later=()=>setTimeout(swap,0),node=box.current;
    node?.addEventListener('focusout',later);
    void loadText().then(swap,()=>{ /* The plain field works on. */ });
    return ()=>{gone=true;node?.removeEventListener('focusout',later)};
  },[ready]);
  const plain=editable?<Heading optional {...{of,label,placeholder,value}} commit={save}/>:<p className="ld-lead">{value}</p>;
  return <div ref={box} className="ld-description">{!ready||!RichText?plain:<RichText line text={shown} {...{label,placeholder,editable}} fallback={plain} openSource={()=>{}}
    save={(before,next)=>save(before.trim(),next.replace(/\s+/g,' ').trim())}/>}</div>;
}
export function Heading({value,of,label,commit:write,open,buttonRef,optional,placeholder}:{optional?:boolean,of?:string,placeholder?:string,value:string,label:string,commit:(before:string,next:string)=>Promise<unknown>,open?:number,buttonRef?:ReactRef<HTMLElement>}){
  const [shown,run]=useAhead(value,of);
  const [dirty,mark]=useState(false);
  const [error,warn]=useState('');
  const started=useRef(value),field=useRef<HTMLElement>(null);
  const {hold,notice}=useWorkspace();
  const token=useRef({});
  // While it is being typed the text belongs to the person, not to the project.
  const [text,put]=useState<string>();
  useEffect(()=>{if(open&&field.current){field.current.focus({preventScroll:true});getSelection()?.selectAllChildren(field.current)}},[open]);
  const typed=useRef<string>(undefined);
  function commit(quiet=false){
    const next=typed.current?.replace(/\s+/g,' ').trim();
    if(next===undefined)return;
    hold(token.current,false);
    typed.current=undefined;
    if(!quiet){warn('');mark(false)}
    if(!next&&!optional||next===started.current)return;
    run(next,()=>write(started.current,next)).catch((e:Error)=>{
      if(quiet)notice('Not saved. '+e.message);else{typed.current=next;hold(token.current,true);mark(true);put(next);warn(e.message)}
    });
  }
  const latest=useRef(commit);
  latest.current=commit;
  // Selecting another record can remove the heading before it loses focus.
  useEffect(()=>()=>latest.current(true),[]);
  const words=<PlainText still textClass="ld-text" {...{label,placeholder}} value={dirty?text??shown:shown} invalid={!!error}
    node={node=>{field.current=node;if(typeof buttonRef==='function')buttonRef(node);else if(buttonRef)buttonRef.current=node}}
    onChange={next=>{if(typed.current===undefined)started.current=shown;typed.current=next;hold(token.current,true);put(next);mark(true)}}
    onBlur={()=>commit()} onKeyDown={e=>{
      if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();commit()}
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();
        // The first press takes the typing back, the next one leaves the heading.
        if(typed.current===undefined)(e.target as HTMLElement).blur();
        else{typed.current=undefined;hold(token.current,false);warn('');mark(false)}
      }
    }}/>;
  return <div className={optional?'ld-lead':'ld-name'}>{optional?words:<h2 aria-label={shown}>{words}</h2>}{error&&<p role="alert" className="lk-error">{error}</p>}</div>;
}

// The Markdown itself, for those who want it and for text the editor cannot keep.
export function SourceText({body,label,rows,close,save}:{body:string,label:string,rows:number,close?:()=>void,save:(before:string,next:string)=>Promise<unknown>}){
  const before=useRef(body),saving=useRef(save);
  saving.current=save;
  const [ordering]=useState(()=>ordered(before,(from,next)=>saving.current(from,next)));
  const {value,change,flush,cancel,error,dirty}=useStaged(body,ordering,undefined,1500);
  const hint=useId();
  return <div className="ld-article">
    <textarea autoFocus className="lk-input" onFocus={e=>{const end=e.target.value.length;e.target.setSelectionRange(end,end)}} aria-label={label} aria-describedby={hint} rows={rows} value={value} placeholder="Write in Markdown"
      onChange={e=>change(e.target.value)} onBlur={async()=>{if(await flush())close?.()}}
      onKeyDown={e=>{
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();close?.()}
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
    <DetailRow name="Order" icon={ArrowDownUp}><Stepper label="Order" value={order.value} onStep={order.change}><input className="lk-input" type="number" step="any" aria-label="Order" placeholder="—" aria-invalid={!!order.error} value={order.value}
      onChange={e=>order.change(e.target.value)} onFocus={e=>e.target.select()} onBlur={()=>void order.flush()} onKeyDown={e=>{
        if(e.key==='Enter')e.currentTarget.blur();
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();order.cancel()}}}/></Stepper>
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
