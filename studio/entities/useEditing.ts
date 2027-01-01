import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {readDocument,type Manifest,type Operation,type Ref,type SessionClient} from '../host';
import {Drafts,documentForSave,entity,modified,type Entity} from './Drafts';
import {derivedPlacement,placementKey} from '../views/Projection';
import type {Cell,Change,Paste,RowDraft} from '../views/rowModel';
import type {Placement} from '../views/registry';
import {Camera,Layout,type View as CameraView} from '../views/layout';
import {passing,type Point,type View} from './data';
import type {Page} from '../pages/types';
import {withoutRecord} from '../pages/detach';

// What stops a save, in words a person can act on.
const reasons:Record<string,string>={
  REFERENCED:'Other records still point to it.',PARENT_MISSING:'Records are still inside it.',
  PARENT_CYCLE:'A record cannot be inside itself.',MISSING_REQUIRED:'A required value is missing.',
  INVALID_VALUE:'A value does not fit its field.',INVALID_ENUM:'Choose one of the listed options.',
  CHILD_CATEGORY:'This category is not allowed inside that record.',PARENT_TYPE:'This record cannot be inside that one.',
  UNRESOLVED_REFERENCE:'A linked record no longer exists.',TARGET_TYPE:'The linked record has the wrong category.',
  UNKNOWN_CATEGORY:'Choose a category.'
};
export const explainIssue=({code,path}:{code:string,path?:string})=>reasons[code]??
  (path?path.replace(/^\/?attributes[/.]/,'').replaceAll('/',' · ')+': ':'')+code.toLowerCase().replaceAll('_',' ')+'.';
type Position={page?:Page,folder?:string,selection?:string,view:View,focus?:string,ask?:number,placementKey?:string};
type Step={position:Position,trigger:Element|null,camera:CameraView};
export function useEditing(client:SessionClient,manifest:Manifest|undefined,editable:boolean,notice:(text:string)=>void,pageRevision?:string){
  const [drafts]=useState(()=>new Drafts());
  useSyncExternalStore(drafts.subscribe,drafts.snapshot);
  // A project opens on its overview: what it is about and what it holds.
  const [position,move]=useState<Position>({view:'Page',page:{kind:'home'}});
  const [history,setHistory]=useState<Step[]>([]);
  const [busy,setBusy]=useState(false);
  const [removal,setRemoval]=useState<{id:string,base:string}>();
  const [positions,setPositions]=useState(()=>new Map<string,Point>());
  const [camera]=useState(()=>new Camera());
  const [layout]=useState(()=>new Layout());
  const [error,setError]=useState('');
  const running=useRef(false);
  // Whether the save under way was already sent to the project.
  const sent=useRef(false);
  // Saving a field never stops people from moving on. Only a deletion does.
  const locked=useRef(false);
  const [held,setHeld]=useState<ReadonlySet<object>>(new Set());
  const [waiting,queueCreate]=useState<Parameters<typeof create>>();
  const active=useRef<AbortController>(undefined);
  const {selection,view}=position;
  const project=manifest?.project??'';
  const base=manifest?.revision;
  const writable=useRef(editable);
  writable.current=editable;
  const ref=(id:string):Ref=>({project,id});
  const derivedKey=(id:string,reserved?:Set<string>)=>placementKey(project,derivedPlacement(ref(id),reserved).id);
  const current=selection?drafts.read(ref(selection)):undefined;
  const [tableViews,setViews]=useState(new Map<string,string>());
  function chooseView(owner:string,id:string){setViews(old=>new Map(old).set(owner,id))}
  const [rowDrafts,setRowDrafts]=useState(new Map<string,RowDraft>());
  const changes=useRef<{key:string,base:string,undo:Operation[]}[]>([]);
  function stageRows(key:string,patch:Partial<RowDraft>,expected?:Cell|Paste){
    setRowDrafts(old=>{
      // A late receipt or validation failure belongs only to the submitted draft.
      const current=old.get(key);
      if(expected&&current?.cell!==expected&&current?.paste!==expected)return old;
      const map=new Map(old),next={...current,...patch};
      if(next.cell||next.config||next.paste||next.focus)map.set(key,next);else map.delete(key);
      return map;
    });
  }
  const pendingRows=[...rowDrafts.values()].some(d=>d.cell||d.paste||d.config);
  const dirty=drafts.all.some(modified)||pendingRows||!!held.size;
  const modalDirty=useRef(false);
  const guarded=useMemo(()=>client.desktop?{...client,desktop:{...client.desktop,dirty:(flag:boolean)=>{
    modalDirty.current=flag;
    client.desktop?.dirty?.(flag||dirty);
  }}}:client,[client,dirty]);
  useEffect(()=>{
    client.desktop?.dirty?.(dirty||modalDirty.current);
    function warn(e:BeforeUnloadEvent){if(dirty&&!client.desktop){e.preventDefault();e.returnValue=true}}
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[client,dirty]);
  useEffect(()=>()=>active.current?.abort(),[]);
  useEffect(()=>{
    if(removal&&pageRevision&&pageRevision!==removal.base)setRemoval(undefined);
  },[removal,pageRevision]);
  // A filtered list cannot decide if an ID still exists. Check the selected
  // ID separately on a revision change, retaining a locally modified copy.
  useEffect(()=>{
    if(!selection||!base||!manifest.complete||current&&!current.original)return;
    const abort=new AbortController();
    client.query({type:'page',ids:[selection]},abort.signal).then(result=>{
      if(abort.signal.aborted||result.revision!==base)return;
      const draft=drafts.read(ref(selection));
      if(draft&&!modified(draft)&&draft.base!==base)drafts.drop(draft.ref);
      if(!result.items.length&&(!draft||!modified(draft)))move(previous=>({...previous,selection:undefined}));
    },()=>{});
    return ()=>abort.abort();
  },[client,base,selection,manifest?.complete]);
  // The latest distinct stops of this visit, nearest first.
  const trail=[...new Set(history.slice().reverse().flatMap(({position:p})=>
    p.view==='Graph'&&p.selection&&p.selection!==selection?[p.selection]:[]))].slice(0,8);
  function navigate(next:Position){
    if(locked.current)return;
    active.current?.abort();
    if(current&&!modified(current)&&selection!==next.selection)drafts.drop(current.ref);
    if(position.view!==next.view||position.folder!==next.folder||position.page!==next.page||position.selection!==next.selection||position.placementKey!==next.placementKey){
      const step={position,trigger:document.activeElement,camera:camera.view};
      setHistory([...history.slice(-49),step]);
    }
    setError('');
    move(next);
  }
  function select(id?:string,next=view,key=id&&id===selection?position.placementKey:undefined){
    // The section stays chosen from one view to the next. In the wiki a link may lead out of it.
    navigate({selection:id,view:next,folder:next==='Page'||view==='Page'||id&&next==='Wiki'&&view==='Wiki'?undefined:position.folder,
      page:next==='Page'?position.page:undefined,placementKey:key});
    if(!id&&selection)requestAnimationFrame(()=>{
      const nodes=document.querySelectorAll<HTMLElement>('.la-main [data-entity="'+selection+'"]');
      const active=[...nodes].find(node=>node.dataset.placementKey===position.placementKey);
      (active??nodes[0])?.focus();
    });
  }
  // A folder opens as one table of its records.
  function openFolder(folder?:string,selection?:string){navigate({view:'Table',folder,selection})}
  // The same folder as a page of the wiki. Without one it is the first page.
  function openSection(folder?:string){navigate({view:'Wiki',folder})}
  // And as the part of the graph that is shown.
  function openGraph(folder?:string,selection?:string){navigate({view:'Graph',folder,selection,placementKey:selection&&selection===position.selection?position.placementKey:undefined})}
  function openPage(page:Page,selection?:string){navigate({view:'Page',page,selection})}
  function back(){
    const last=history.at(-1);
    if(!last||locked.current)return;
    active.current?.abort();
    if(current&&!modified(current)&&last.position.selection!==selection)drafts.drop(current.ref);
    const previous=document.activeElement;
    setHistory(history.slice(0,-1));move(last.position);setError('');
    if(last.position.view==='Graph'){
      if(last.position.selection!==selection||view!=='Graph')camera.restore(last.camera);else camera.set(last.camera);
    }
    requestAnimationFrame(()=>{
      // A faster follow-up action may already have opened a new menu.
      if(document.activeElement!==document.body&&document.activeElement!==previous)return;
      if(last.trigger instanceof HTMLElement&&last.trigger.isConnected)last.trigger.focus();
      else document.querySelector<HTMLElement>('.la-editor [data-initial-focus],.ls-modes [aria-pressed=true]')?.focus();
    });
  }
  // Session-only graph coordinates belong to the workspace. Switching
  // views must neither reset positions nor write them to an entity.
  function place(id?:string,point?:Point){
    setPositions(old=>{
      if(!id)return new Map();
      const next=new Map(old);
      if(point)next.set(id,point);else next.delete(id);
      return next;
    });
  }
  function create(parent?:string,point?:Point,category='',folder?:string){
    if(busy){queueCreate([parent,point,category,folder]);return}
    if(!editable||!base)return;
    const id='ent-'+crypto.randomUUID();
    try{
      drafts.put(ref(id),base,{lore:2,kind:'entity',id,name:'',category,body:'',parent,...folder&&{folder}} as Entity);
      if(point)place(derivedKey(id),point);
      navigate({view,folder:position.folder,page:position.page,selection:id});
    }catch(e){notice((e as Error).message)}
  }
  useEffect(()=>{
    if(busy||!editable||!waiting)return;
    queueCreate(undefined);create(...waiting);
  },[busy,editable,waiting]);
  // The panel is always editable. Asking to edit opens the record and puts
  // the cursor in one of its fields.
  function edit(id:string,focus='name',key=id===selection?position.placementKey:undefined){
    if(!editable)return;
    navigate({selection:id,view,folder:position.folder,page:position.page,focus,ask:(position.ask??0)+1,placementKey:key});
  }
  function hold(token:object,typing:boolean){
    setHeld(old=>{
      if(old.has(token)===typing)return old;
      const next=new Set(old);
      if(typing)next.add(token);else next.delete(token);
      return next;
    });
  }
  function discard(){
    if(!current||busy)return;
    drafts.drop(current.ref);
    setError('');
    if(!current.original){place(derivedKey(current.ref.id));back()}
    else move({...position,focus:undefined});
  }
  async function detach(id:string,base:string,ops:Operation[],removedKeys:string[],undo?:Operation[]){
    // A display override must not become a permanent dependency. Remove
    // only that local ref in the same checked transaction. References
    // in other metadata, sheets and entities still block deletion.
    const target=ref(project);
    const {header,revision}=await client.query({type:'get',ref:target,fresh:true});
    if(revision!==base||header?.kind!=='project')throw Error('STALE_BASE');
    const graph=header.graph as {placements?:Placement[]}|undefined;
    const original=Array.isArray(graph?.placements)?graph.placements:[];
    const placements=original.filter(p=>{
      if(p?.ref?.project!==project||p.ref.id!==id)return true;
      removedKeys.push(placementKey(project,p.id));
      return false;
    });
    if(removedKeys.length){
      const doc=await readDocument(client,target,base);
      undo?.push({op:'put',doc});
      ops.push({op:'put',doc:{...doc,graph:{...graph,placements}}});
    }else{
      // Match the projection's collision handling before dropping a
      // derived point. An explicit occurrence can own its usual ID.
      removedKeys.push(derivedKey(id,new Set(original.map(p=>p?.id))));
    }
    // Boards lose its card. A drawing keeps the shape and only forgets whose it is.
    for(let cursor:string|null=null;;){
      const page:{items:{ref:Ref}[],next:string|null}=await client.query({type:'sheetPage',mode:'containing',ref:ref(id),limit:100,cursor});
      for(const item of page.items){
        if(ops.some(op=>op.op==='remove'&&op.id===item.ref.id))continue;
        const waiting=ops.findIndex(op=>op.op==='put'&&op.doc.id===item.ref.id),change=ops[waiting];
        const doc=change?.op==='put'?change.doc:await readDocument(client,item.ref,base);
        const put={op:'put' as const,doc:withoutRecord(doc,ref(id))};
        if(waiting<0){ops.push(put);undo?.push({op:'put',doc})}else ops[waiting]=put;
      }
      if(!(cursor=page.next))break;
    }
  }

  function canUndoRows(key:string){
    const last=changes.current.at(-1);
    return last?.key===key&&last.base===base;
  }
  const canUndo=changes.current.at(-1)?.base===base&&!!base;
  async function writeRows(key:string,revision:string,build?:()=>Promise<Change>,quiet=false){
    if(!writable.current||revision!==base||!build&&!canUndoRows(key))throw Error('STALE_BASE');
    if(running.current)throw Error('Wait for the current save to finish.');
    if([...rowDrafts].some(([other,draft])=>other!==key&&(draft.cell||draft.paste||draft.config)))
      throw Error('Save or cancel pending table edits first.');
    running.current=true;sent.current=false;setBusy(true);
    const removedKeys:string[]=[];
    let removing=false;
    try{
      const last=changes.current.at(-1);
      const {ops,undo}=build?await build():{ops:last!.undo,undo:[]};
      // What changes nothing is not saved and leaves no step to undo.
      if(build&&!ops.length)return revision;
      // One changed record cannot invalidate a new entity that is still being
      // filled in. Anything larger waits until that form is saved or closed.
      const single=ops.length===1&&ops[0].op==='put';
      if(!single&&drafts.all.some(modified))throw Error('Save or discard pending entity drafts first.');
      // Undo of untouched new entities cannot have acquired overrides:
      // another save would have changed its revision.
      if(build)for(const op of [...ops])if(op.op==='remove')await detach(op.id,revision,ops,removedKeys,undo);
      const review=await client.preview(JSON.parse(JSON.stringify(ops)),revision);
      if(review.counts.blocking)throw Error(review.blocking.map(issue=>
        explainIssue(issue)).filter((text,i,all)=>all.indexOf(text)===i).join(' '));
      if(!writable.current||!single&&drafts.all.some(modified))throw Error('STALE_BASE');
      const deleted=ops.find(op=>op.op==='remove'&&op.id===selection);
      if(deleted&&selection){removing=locked.current=true;setRemoval({id:selection,base:revision});move({view,folder:position.folder,page:position.page})}
      sent.current=true;
      const receipt=await client.commit(review.reviewId);
      if(single)drafts.carry(ref(''),review.base,receipt.revision);
      if(removedKeys.length)setPositions(old=>{
        const next=new Map(old);
        for(const key of removedKeys)next.delete(key);
        return next;
      });
      if(last&&last.base!==revision)changes.current=[];
      if(build){
        changes.current.push({key,base:receipt.revision,undo});
        let bytes=0;
        for(let i=changes.current.length-1;i>=0;i--){
          bytes+=JSON.stringify(changes.current[i].undo).length;
          if(i<changes.current.length-1&&(bytes>4*1024*1024||changes.current.length-i>50)){
            changes.current.splice(0,i+1);break;
          }
        }
      }else{
        changes.current.pop();
        const previous=changes.current.at(-1);
        if(previous)previous.base=receipt.revision;
      }
      if(!quiet)notice(build?'Saved':'Change undone');
      return receipt.revision;
    }catch(error){
      if(removing){setRemoval(undefined);move(position)}
      throw error;
    }finally{running.current=locked.current=false;setBusy(false)}
  }
  // Every direct edit waits for its turn and starts from the latest text of
  // the record, so quick edits of several fields never replace each other.
  const reading=!!manifest&&(manifest.stale||!manifest.complete);
  const live=useRef({base,ready:false,reading,writeRows});
  useLayoutEffect(()=>{live.current={base,ready:editable&&!busy,reading,writeRows}});
  const queue=useRef<Promise<unknown>>(Promise.resolve());
  async function turn(after?:string){
    // A save is read for as long as the project needs. Only a lost connection or access ends the wait early.
    for(let i=0,idle=0;i<2000&&idle<150&&(!live.current.ready||running.current||live.current.base===after);i++){
      if(!live.current.reading&&!running.current&&live.current.base!==after)idle++;
      await new Promise(done=>setTimeout(done,30));
    }
    if(!live.current.ready||!live.current.base)throw Error('Editing is paused. Try again in a moment.');
    return {...live.current,base:live.current.base};
  }
  function enqueue(job:()=>Promise<string>){
    // Closing the window has to warn until the file is written.
    const token={};
    hold(token,true);
    const next=queue.current.catch(()=>{}).then(job).finally(()=>hold(token,false)).catch(e=>{throw Error(/STALE_BASE|CONFLICT|INDEX_PENDING/.test(String(e))?'The project changed. Try the edit again.':(e as Error).message)});
    queue.current=next;
    return next;
  }
  // The project may start to read something else while an edit is prepared. It is
  // prepared again from the latest text. What was sent is never sent twice.
  async function attempt(save:(now:{base:string,writeRows:typeof writeRows})=>Promise<string>){
    for(let tries=0;;tries++){
      const now=await turn();
      sent.current=false;
      try{return {base:now.base,revision:await save(now)}}
      catch(e){if(sent.current||!passing(e)||tries>=40)throw e;await new Promise(done=>setTimeout(done,Math.min(500,100*(tries+1))))}
    }
  }
  // Several records change together only when one edit needs both of them.
  const update=(key:string,edits:{id:string,change:(doc:Entity)=>Entity}[])=>enqueue(async()=>{
    const {base,revision}=await attempt(({base,writeRows})=>writeRows(key,base,async()=>{
      const originals=await Promise.all(edits.map(({id})=>readDocument(client,ref(id),base) as Promise<Entity>));
      return {ops:edits.map(({change},i)=>({op:'put' as const,doc:JSON.parse(JSON.stringify(change(originals[i])))})),undo:originals.map(doc=>({op:'put' as const,doc}))};
    },true));
    if(revision!==base)await turn(base).catch(()=>{});
    return revision;
  });
  // Any other change of project files: several documents, one undo step.
  const write=(key:string,build:(base:string)=>Promise<Change>|Change,done?:string)=>enqueue(async()=>{
    const {base,revision}=await attempt(({base,writeRows})=>writeRows(key,base,async()=>{
      const change=await build(base);
      return {ops:JSON.parse(JSON.stringify(change.ops)),undo:change.undo};
    },true));
    if(done)notice(done);
    if(revision!==base)await turn(base).catch(()=>{});
    return revision;
  });
  // An uploaded file joins the project between two edits. The edits before it
  // can still be undone, because it touches only its own collection.
  const asset:SessionClient['asset']=change=>{
    const job=queue.current.catch(()=>{}).then(async()=>{
      const {base}=await turn(),result=await client.asset(change),last=changes.current.at(-1);
      if(!result.revision)return result;
      if(last&&last.base===result.base)last.base=result.revision;
      await turn(base).catch(()=>{});
      return result;
    });
    queue.current=job;
    return job;
  };
  const erase=(id:string)=>enqueue(async()=>(await attempt(({base,writeRows})=>writeRows('attributes/'+id,base,async()=>{
    const doc=await readDocument(client,ref(id),base);
    return {ops:[{op:'remove',id}],undo:[{op:'put',doc}]};
  },true))).revision).then(()=>notice('Entity deleted'),(e:Error)=>notice('Not deleted. '+e.message));
  const [undone,count]=useState(0);
  const undo=()=>enqueue(async()=>{
    const {revision}=await attempt(async({base,writeRows})=>{
      const last=changes.current.at(-1);
      if(!last||last.base!==base)throw Error('There is nothing to undo.');
      return writeRows(last.key,base);
    });
    count(n=>n+1);
    return revision;
  }).catch((e:Error)=>notice(e.message));
  async function publish(remove=false){
    if(!selection||!editable||!base||running.current||!remove&&!current)return;
    const change=drafts.read(ref(selection));
    if(change&&change.base!==base){
      setError('The project changed. Review the latest version before saving or deleting this entity.');
      return;
    }
    setBusy(true);running.current=locked.current=true;setError('');
    try{
      const ops:Operation[]=[];
      const removedKeys:string[]=[];
      if(remove){
        ops.push({op:'remove',id:selection});
        await detach(selection,base,ops,removedKeys);
      }else if(change){
        const doc=documentForSave(change);
        const invalid=document.querySelector<HTMLElement>('.la-editor [aria-invalid=true],.la-editor :invalid');
        if(invalid){invalid.focus();throw Error('invalid')}
        if(!entity(change).name?.trim()||!doc.category)throw Error('invalid');
        ops.push({op:'put',doc});
      }
      const review=await client.preview(JSON.parse(JSON.stringify(ops)),change?.base??base);
      if(review.counts.blocking){
        setError(review.blocking.map(explainIssue).filter((text,i,all)=>all.indexOf(text)===i).join(' '));
        return;
      }
      if(!writable.current)throw Error('paused');
      // A revision notification may arrive before the commit receipt. Avoid
      // reloading a deleted selection or using it as the page's graph anchor.
      if(remove){setRemoval({id:selection,base});move({view,folder:position.folder,page:position.page})}
      const receipt=await client.commit(review.reviewId);
      if(ops.length===1&&!remove)drafts.committed(ref(selection),review.base,receipt.revision);
      else drafts.drop(ref(selection));
      if(remove){
        setPositions(old=>{
          const next=new Map(old);
          for(const key of removedKeys)next.delete(key);
          return next;
        });
      }
      notice(remove?'Entity deleted':'Entity saved');
    }catch(e){
      if(remove){setRemoval(undefined);move(position)}
      setError(/STALE_BASE|CONFLICT|UNREVIEWED_PATCH|INDEX_PENDING/.test(String(e))?
        'External changes. Your draft is still here. Review the latest version.':'Check the required fields, values and project access.');
    }finally{running.current=locked.current=false;setBusy(false)}
  }
  function save(){
    const active=document.activeElement;
    if(active instanceof HTMLInputElement&&active.closest('.lk-add-tag'))active.blur();
    void publish();
  }
  return {...position,positions,place,canBack:!!history.length,back,onSelect:select,create,edit,layout,camera,trail,addRelation:(id:string,key?:string,target?:string)=>edit(id,'relation:new'+(target?':'+target:''),key),discard,save,remove:()=>publish(true),
    drafts,busy,error,guarded,current,removal,tableViews,chooseView,rowDrafts,stageRows,writeRows,canUndoRows,update,asset,hold,undo,undone,canUndo,erase,openFolder,openSection,openGraph,openPage,write};
}
