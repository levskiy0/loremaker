import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Boxes,ChevronRight,Plus,Workflow} from 'lucide-react';
import {Button} from '../kit/Controls';
import {RadioGroup} from '../kit/Inputs';
import {readDocument,type DefinitionKind,type Operation,type Review,type SessionClient,type Summary} from '../host';
import {SchemaContext,Navigation,Sheet,TextField,message,useDefinitions} from './controls';
import {compactId,createDefinition,dependencies,groups,names,type Definition} from './model';
import {CategoryEditor} from './CategoryEditor';
import {OpenField,TypeBuilder} from './TypeBuilder';
import {RelationEditor} from './RelationEditor';
import {SchemaReview} from './SchemaReview';

function Directory({select,busy,error,diagram}:{diagram?:()=>void,select:(kind:DefinitionKind,item?:Summary)=>void,busy:boolean,error:string}){
  const [kind,setKind]=useState<DefinitionKind>('category');
  const page=useDefinitions(kind);
  return <>
    <RadioGroup segmented label="Schema" options={Object.entries(groups).map(([id,name])=>({id,name}))}
      value={kind} onChange={value=>{page.search('');setKind(value as DefinitionKind)}}/>
    {diagram&&<Button className="ls-expand" disabled={busy} onClick={diagram}><span><Workflow size={15}/>Show as a diagram</span><ChevronRight size={16}/></Button>}
    <TextField type="search" initial label="Search" maxLength={256} value={page.text} onChange={page.search}/>
    <div className="ls-heading">
      <h3>{groups[kind]}</h3>
      <Button variant="primary" disabled={busy} onClick={()=>select(kind)}>
        <Plus size={15}/>{kind==='category'?'Create':'New'} {names[kind].toLowerCase()}
      </Button>
    </div>
    {error&&<p role="alert">{error}</p>}
    {page.status?<p role="status">{page.status}</p>:
      !page.items.length?<p>{page.next?'Continue to the next page.':page.text?'No more matches.':'No definitions yet.'}</p>:
      page.items.map(item=><Button key={item.ref.id} className="ls-expand" disabled={busy} aria-label={item.name||'Untitled'}
        onClick={()=>select(kind,item)}>
        <span>{item.name||'Untitled'}{page.items.some(other=>other!==item&&other.name===item.name)&&<small>{compactId(item.ref.id)}</small>}</span><ChevronRight size={16}/>
      </Button>)}
    <Navigation {...page}/>
  </>;
}

type Props={client:SessionClient,base:string,project:string,editable:boolean,create:boolean,
  // Opened on one definition, from the diagram.
  open?:{kind:DefinitionKind,id?:string,field?:string},diagram?:()=>void,close:()=>void,saved:(message:string)=>void};
type Preview={diff:Review,ops:Operation[],doc:Definition,offset:number};
export function Schema({client,base,project,editable,create,open,diagram,close,saved}:Props) {
  const [draft,setDraft]=useState<Definition|undefined>(()=>create?createDefinition('category'):open&&!open.id?createDefinition(open.kind):undefined);
  const [isNew,setNew]=useState(create||!!open&&!open.id);
  const [staged,setStaged]=useState<Definition[]>([]);
  const [preview,setPreview]=useState<Preview>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const running=useRef(false);
  // Pending reads and previews disable their buttons before the modal opens.
  // Save these two triggers before dispatch so native focus restoration has
  // an explicit fallback when the asynchronous layer is dismissed.
  const entry=useRef<Element|null>(null);
  const submit=useRef<Element|null>(null);
  function restore(trigger:Element|null){
    requestAnimationFrame(()=>{if(trigger instanceof HTMLElement&&trigger.isConnected)trigger.focus({preventScroll:true})});
  }
  const writable=useRef(editable);
  // Revocation can unmount this editor while a preview is still in flight.
  useLayoutEffect(()=>{
    writable.current=editable;
    return ()=>{writable.current=false};
  },[editable]);
  const dirtyIds=useRef(new Set<string>());
  const dirty=useCallback((id:string,flag:boolean)=>{
    const ids=dirtyIds.current;
    const previous=ids.size>0;
    if(flag)ids.add(id);else ids.delete(id);
    if(previous!==!!ids.size)client.desktop?.dirty(!!ids.size);
  },[client]);
  useEffect(()=>{
    const warn=(event:BeforeUnloadEvent)=>{
      if(dirtyIds.current.size&&!client.desktop){event.preventDefault();event.returnValue=true}
    };
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[client]);
  async function run(task:()=>Promise<void>){
    if(running.current||!writable.current)return;
    running.current=true;setBusy(true);setError('');
    try {await task()}
    catch(e){setError(message(e))}
    finally {running.current=false;setBusy(false)}
  }
  function select(kind:DefinitionKind,item?:Summary){
    entry.current=document.activeElement;
    void run(async()=>{
      const doc=item?await readDocument(client,item.ref,base):createDefinition(kind);
      if(doc.kind!==kind)throw Error('STALE_BASE');
      // Only project headers require a name. Keep nameless definitions blank
      // until the author supplies a display label, retaining their original ID.
      setNew(!item);
      setDraft({...doc,kind,name:typeof doc.name==='string'?doc.name:''});
    });
  }
  useEffect(()=>{if(open?.id)select(open.kind,{ref:{project,id:open.id}} as Summary)},[]);
  async function commit({diff,doc}:Preview){
    if(diff.counts.blocking||!writable.current)throw Error('ACCESS_DENIED');
    await client.commit(diff.reviewId);
    saved((isNew?'Created ':'Updated ')+names[doc.kind].toLowerCase()+' “'+doc.name+'”');
  }
  function review(doc:Definition){
    submit.current=document.activeElement;
    void run(async()=>{
      // Omit removed optional properties identically in native IPC and JSON.
      const ops:Operation[]=[...dependencies(doc,staged),doc].map(value=>({op:'put',doc:JSON.parse(JSON.stringify(value))}));
      const diff=await client.preview(ops,base);
      const next={diff,ops,doc,offset:0};
      if(isNew&&create&&ops.length===1&&doc.kind==='category'&&!doc.attributes?.length&&!doc.parent&&!doc.bundles?.length&&
        !doc.renderer&&doc.allowedChildren===undefined&&!diff.counts.blocking&&!diff.counts.review)await commit(next);
      else setPreview(next);
    });
  }
  function paginate(offset:number){
    if(!preview)return;
    void run(async()=>{
      const diff=await client.preview(preview.ops,base,{offset});
      if(diff.reviewId!==preview.diff.reviewId)throw Error('STALE_BASE');
      setPreview({...preview,diff,offset});
    });
  }
  function cancel(){
    if(create||open)close();
    else {setDraft(undefined);setError('');setStaged([]);restore(entry.current)}
  }
  const settings={isNew,busy,error:editable?error:'Saving is paused. Check your project access.',onSave:review,onCancel:cancel};
  return <SchemaContext.Provider value={{client,base,project,editable,dirty,staged,stage:doc=>setStaged(prev=>[...prev,doc])}}>
    {!create&&!open&&<Sheet title="Schema" icon={Boxes} onClose={close} busy={busy}>
      <Directory select={select} diagram={diagram} busy={busy||!editable} error={draft?'':error}/>
    </Sheet>}
    <OpenField.Provider value={open?.field}>{draft&&(draft.kind==='type'?<TypeBuilder draft={draft} {...settings}/>:
      draft.kind==='relation'?<RelationEditor draft={draft} {...settings}/>:
        <CategoryEditor category={draft} client={client} {...settings}/>)}</OpenField.Provider>
    {preview&&<SchemaReview diff={preview.diff} summary={preview.doc.name} offset={preview.offset} busy={busy}
      onConfirm={()=>run(()=>commit(preview))} error={settings.error} onPage={paginate}
      onCancel={()=>{setPreview(undefined);setError('');restore(submit.current)}}/>}
  </SchemaContext.Provider>;
}
