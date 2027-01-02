import {createContext,useContext,useEffect,useId,useRef,useState,type ReactNode,type ComponentProps} from 'react';
import {createPortal} from 'react-dom';
import {Button,Combobox,Field,MultiSelect,type Option} from '../kit/Controls';
import {PlainText} from '../entities/PlainText';
import {Confirmation,Drawer,type DrawerProps} from '../kit/Overlays';
import type {DefinitionKind,Page,SessionClient} from '../host';
import {asList,compactId,type Definition} from './model';
import {Stepper} from '../kit/Inputs';
import {useArriving} from '../kit/Arrival';
import './schema.css';

type Context={
  client?:SessionClient,base:string,project:string,editable:boolean,
  // The project is taking in a save. Nobody lost access, however long it takes.
  refreshing?:boolean,
  // Counts what the project told of itself, also when its revision stayed.
  news?:number,
  // Icons, colors and names of fields may be read, also by someone who only looks.
  readable?:boolean,
  staged:Definition[],stage:(doc:Definition)=>void,dirty:(id:string,value:boolean)=>void
};
export const SchemaContext=createContext<Context>({base:'',project:'',editable:true,staged:[],stage:()=>{},dirty:()=>{}});
export function useSchema(){return useContext(SchemaContext)}
export function useReadable(){const {readable,editable}=useSchema();return readable??editable}
export function message(error:unknown) {
  return /STALE_BASE|CONFLICT|INDEX_PENDING|UNREVIEWED_PATCH|CURSOR_EXPIRED/.test(String(error))?
    'The project changed. Your draft is still here. Reopen to load the latest version.':
    'Unavailable. Check your project access and try again.';
}

// Portal drawers out of the caller's form. The caller stays mounted and the
// native modal restores its original trigger, including after nested Escape.
export function Sheet({dirty,onClose,onSubmit,busy,...props}:DrawerProps & {busy?:boolean}){
  const [confirm,setConfirm]=useState(false);
  const {dirty:mark}=useSchema();
  const id=useId();
  useEffect(()=>{if(dirty)mark(id,true);return ()=>mark(id,false)},[id,mark,dirty]);
  return createPortal(<>
    <Drawer {...props} asks dirty={dirty} open onOpenChange={()=>{if(!busy)dirty?setConfirm(true):onClose()}}
      onSubmit={event=>{event.stopPropagation();if(!busy)onSubmit?.(event)}}>
      <div className="ls-schema" inert={busy}>{props.children}</div>
    </Drawer>
    {confirm&&<Confirmation title="Discard changes?" action="Discard" onCancel={()=>setConfirm(false)} onConfirm={onClose}>
      <p>Unsaved changes in this editor will be lost.</p>
    </Confirmation>}
  </>,document.body);
}
export function TextField({label,hint,value,onChange,initial,error,unit,stepper,...props}:{
  label:string,hint?:string,value?:string|number,onChange:(text:string)=>void,initial?:boolean,error?:string,unit?:string,stepper?:boolean
}&Omit<ComponentProps<'input'>,'onChange'|'value'>){
  const id=useId();
  const input=<input id={id} data-initial-focus={initial||undefined} className="lk-input" value={value??''} onChange={e=>onChange(e.target.value)}
    aria-invalid={!!error} aria-describedby={error?id+'-error':undefined} {...props}/>;
  stepper??=props.type==='number';
  const limit=(value?:string|number)=>value===undefined?undefined:Number(value);
  return <Field label={label} hint={hint} htmlFor={id} error={error}>
    {stepper?<Stepper label={label} unit={unit} value={String(value??'')} min={limit(props.min)} max={limit(props.max)} onStep={onChange}>{input}</Stepper>:
      unit?<div className="lk-affixed">{input}<span>{unit}</span></div>:input}
  </Field>;
}
export function Select({label,hint,value,options,onChange,own}:{own?:ComponentProps<typeof Combobox>['own'],label:string,hint?:string,value?:string,options:Option[],onChange:(id:string)=>void}){
  const id=useId();
  return <Field label={label} hint={hint} htmlFor={id}>
    <Combobox id={id} label={label} value={value??''} options={options} onChange={onChange} own={own}/>
  </Field>;
}
// Names identify definitions. A shortened ID only separates equal names.
const named=(items:Page['items'])=>items.map(({name,ref})=>({id:ref.id,name:name??'Untitled',
  detail:name&&items.filter(item=>item.name===name).length>1?compactId(ref.id):undefined}));
export function useDefinitions(kind:DefinitionKind,enabled=true,limit=50) {
  const {client,base}=useSchema(),readable=useReadable();
  const [text,setText]=useState('');
  const [cursors,setCursors]=useState<(string|null)[]>([null]);
  const cursor=cursors.at(-1);
  const [result,setResult]=useState<Page>();
  const [error,setError]=useState('');
  useEffect(()=>{
    setResult(undefined);
    setError('');
    if(!client||!enabled||!readable)return;
    const abort=new AbortController();
    async function read(session:SessionClient){
      // Rare matches can fall beyond an empty scan window. Keep the original
      // cursor in history so Back returns to the preceding *visible* page.
      let after=cursor;
      for(let empty=0;!abort.signal.aborted;empty++){
        const page=await session.query({type:'definitions',kind,text,cursor:after,limit},abort.signal);
        if(abort.signal.aborted)return;
        if(page.revision!==base)throw Error('STALE_BASE');
        if(!text.trim()||page.items.length||!page.next||empty===3){setResult(page);return}
        after=page.next;
      }
    }
    let timer:ReturnType<typeof setTimeout>;
    // Right after a save the index needs a moment. Ask again before giving up.
    const attempt=(tries:number)=>{read(client).catch(e=>{
      if(abort.signal.aborted)return;
      if(tries<8&&/INDEX_PENDING|BUSY|STALE_BASE/.test(String(e)))timer=setTimeout(()=>attempt(tries+1),100*(tries+1));
      else setError(message(e));
    })};
    attempt(0);
    return ()=>{clearTimeout(timer);abort.abort()};
  },[client,enabled,readable,base,cursor,kind,text,limit]);
  const next=result?.next;
  return {items:result?.items??[],text,search:(value:string)=>{setText(value);setCursors([null])},
    previous:cursor?()=>setCursors(cursors.slice(0,-1)):undefined,
    next:next?()=>setCursors([...cursors,next]):undefined,
    status:!readable?'Editing paused.':error||(!result&&client?'Loading…':undefined)};
}
export function useNames(kind:DefinitionKind,ids:string[]){
  const {client,base}=useSchema(),readable=useReadable();
  const query=JSON.stringify([...new Set(ids)].slice(0,50));
  const [names,setNames]=useState<Map<string,string>>(new Map()),[asking,ask]=useState(ids.length>0&&!!client&&readable);
  useArriving(asking);
  useEffect(()=>{
    const ids:string[]=JSON.parse(query);
    setNames(new Map());ask(ids.length>0&&!!client&&readable);
    if(!ids.length||!client||!readable)return;
    const abort=new AbortController();
    client.query({type:'definitions',kind,ids},abort.signal).then(result=>{
      if(!abort.signal.aborted&&result.revision===base)setNames(new Map(result.items.map(item=>[item.ref.id,item.name??'Untitled'])));
    },()=>{ /* Whoever asked shows its own words while there is no name. */ }).finally(()=>{if(!abort.signal.aborted)ask(false)});
    return ()=>abort.abort();
  },[client,base,readable,kind,query]);
  return names;
}
// The caller can pass names it already shows, so they never blink while a save settles.
export function DefinitionPicker({label,kind,value,onChange,options=[],exclude,placeholder,multiple,known}:{
  label:string,kind:DefinitionKind,options?:Option[],exclude?:string|Set<string>,placeholder?:string,known?:Map<string,string>
}&({multiple?:false,value?:string,onChange:(id:string)=>void}|{multiple:true,value:string[],onChange:(ids:string[])=>void})){
  const id=useId();
  const [open,setOpen]=useState(false);
  const remote=useDefinitions(kind,open,Math.max(1,50-options.length));
  const selected=asList(value);
  const names=useNames(kind,selected.filter(id=>id&&!options.some(item=>item.id===id)));
  const local=remote.previous?[]:options.filter(item=>item.name.toLowerCase().includes(remote.text.toLowerCase().trim()));
  const display=selected.slice(0,50).map(id=>options.find(o=>o.id===id)?.name??names.get(id)??known?.get(id)??'…').join(', ')+(selected.length>50?'…':'');
  const common={id,label,placeholder,open,onOpenChange:setOpen,remote:{...remote,display},
    options:[...local,...named(remote.items.filter(item=>typeof exclude==='object'?!exclude.has(item.ref.id):item.ref.id!==exclude))]};
  return <Field label={label} htmlFor={id}>
    {multiple?<MultiSelect {...common} value={value} onChange={onChange}/>:
      <Combobox {...common} value={value??''} onChange={onChange}/>}
  </Field>;
}
// Text that is always ready to be typed in and looks like plain text until then.
export function Typed({label,value,placeholder,save,again}:{label:string,value:string,placeholder?:string,save:(text:string)=>Promise<unknown>,again?:boolean}){
  const [text,setText]=useState<string>();
  const cancel=useRef(false);
  function commit(){
    const next=text?.trim();
    if(cancel.current||!next||next===value){cancel.current=false;setText(undefined);return}
    if(again)setText(undefined);
    // The new words stay until the project has them, so the old ones never flash.
    // A name that was refused comes back into its empty field.
    void save(next).then(saved=>saved!==false,()=>false).then(saved=>setText(now=>again?(saved?now:now??next):now===text?undefined:now));
  }
  return <PlainText still className="la-typed" {...{label,placeholder}} value={text??value} onChange={setText} onBlur={commit} onKeyDown={event=>{
    if(event.nativeEvent.isComposing)return;
    if(event.key==='Enter'){event.preventDefault();if(again)commit();else (event.target as HTMLElement).blur()}
    if(event.key==='Escape'&&text!==undefined){event.preventDefault();event.stopPropagation();cancel.current=true;(event.target as HTMLElement).blur()}
  }}/>;
}
export function Navigation({previous,next}:{previous?:()=>void,next?:()=>void}){
  return previous||next?<div className="lk-pages">
    <Button disabled={!previous} onClick={previous}>Previous</Button>
    <Button disabled={!next} onClick={next}>Next</Button>
  </div>:null;
}
