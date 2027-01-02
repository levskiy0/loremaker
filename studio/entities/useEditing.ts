import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {readDocument,type Manifest,type Operation,type Ref,type SessionClient} from '../host';
import {Drafts,documentForSave,entity,modified,type Entity} from './Drafts';
import {derivedPlacement,placementKey} from '../views/Projection';
import type {Cell,Change,Paste,RowDraft} from '../views/rowModel';
import type {Placement} from '../views/registry';
import {Camera,Layout,type View as CameraView} from '../views/layout';
import {passing,settled,type Point,type View} from './data';
import type {Page} from '../pages/types';
import {withoutRecord} from '../pages/detach';
import {printOf,Unsaved,type Kept} from './unsaved';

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
  const changes=useRef<{key:string,base:string,undo:Operation[],of?:object}[]>([]);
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
  // Right after a save the project is read again, and is not answered for a moment.
  // Nothing has been sent by then, so the same question is simply asked once more.
  async function steady<T>(ask:()=>Promise<T>){
    for(let tries=0;;tries++){
      try{return await ask()}
      catch(e){if(tries>=20||!/INDEX_PENDING/.test(String(e)))throw e;await new Promise(done=>setTimeout(done,Math.min(300,50*(tries+1))))}
    }
  }
  async function writeRows(key:string,revision:string,build?:()=>Promise<Change>,quiet=false){
    if(!writable.current||revision!==base||!build&&!canUndoRows(key))throw Error('STALE_BASE');
    if(running.current)throw Error('Wait for the current save to finish.');
    if([...rowDrafts].some(([other,draft])=>other!==key&&(draft.cell||draft.paste||draft.config)))
      throw Error('Save or cancel pending table edits first.');
    running.current=true;sent.current=false;setBusy(true);
    const removedKeys:string[]=[];
    let removing=false,laid:((revision?:string)=>void)|undefined;
    try{
      const last=changes.current.at(-1);
      const {ops,undo,steps}:Change=build?await steady(build):{ops:last!.undo,undo:[]};
      const keep=(at:string)=>{
        changes.current.push(...(steps??[{key,undo}]).map(step=>({...step,base:at})));
        let bytes=0;
        for(let i=changes.current.length-1;i>=0;i--){
          bytes+=JSON.stringify(changes.current[i].undo).length;
          if(i<changes.current.length-1&&(bytes>4*1024*1024||changes.current.length-i>50)){
            changes.current.splice(0,i+1);break;
          }
        }
      };
      if(!ops.length){
        // Nothing to write, yet each of these steps can be taken back: a copy that
        // was deleted again before its save.
        if(build&&steps?.length){if(last&&last.base!==revision)changes.current=[];keep(revision)}
        return revision;
      }
      // One changed record cannot invalidate a new entity that is still being
      // filled in. Anything larger waits until that form is saved or closed.
      const single=ops.length===1&&ops[0].op==='put';
      if(!single&&drafts.all.some(modified))throw Error('Save or discard pending entity drafts first.');
      // Undo of untouched new entities cannot have acquired overrides:
      // another save would have changed its revision.
      if(build)for(const op of [...ops])if(op.op==='remove')await detach(op.id,revision,ops,removedKeys,undo);
      // Its result is known here. It is shown now, and the files follow.
      laid=client.coming?.write(JSON.parse(JSON.stringify(ops)),!!steps);
      const review=await steady(()=>client.preview(JSON.parse(JSON.stringify(ops)),revision));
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
      if(build)keep(receipt.revision);
      else{
        changes.current.pop();
        const previous=changes.current.at(-1);
        if(previous)previous.base=receipt.revision;
      }
      laid?.(receipt.revision);
      if(!quiet)notice(build?'Saved':'Change undone');
      return receipt.revision;
    }catch(error){
      laid?.();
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
  type Edit={id:string,change:(doc:Entity)=>Entity};
  type Gathered={key:string,edits:Edit[],laid?:(revision?:string)=>void,started?:boolean,over?:boolean,failed?:boolean,undone?:boolean,undo?:Operation[],done:(revision:string)=>void,fail:(error:unknown)=>void};
  const gathering=useRef<Gathered[]>(undefined),underway=useRef(new Set<Gathered>());
  const [,redraw]=useState(0),draw=()=>redraw(n=>n+1);
  const [unsaved,setUnsaved]=useState<Unsaved>();
  const keeper=useRef(unsaved);keeper.current=unsaved;
  const explain=(e:unknown)=>Error(/STALE_BASE|CONFLICT|INDEX_PENDING/.test(String(e))?'The project changed. Try the edit again.':(e as Error).message);
  function enqueue(job:()=>Promise<string>){
    gathering.current=undefined;
    // Closing the window has to warn until the file is written.
    const token={};
    hold(token,true);
    const next=queue.current.catch(()=>{}).then(job).finally(()=>hold(token,false)).catch(e=>{throw explain(e)});
    queue.current=next;
    return next;
  }
  // The project may start to read something else while an edit is prepared. It is
  // prepared again from the latest text. What was sent is never sent twice.
  async function attempt(save:(now:{base:string,writeRows:typeof writeRows})=>Promise<string>){
    for(let tries=0,began=Date.now();;tries++){
      const now=await turn();
      sent.current=false;
      try{return {base:now.base,revision:await save(now)}}
      catch(e){if(sent.current||!passing(e)||tries>=40||tries>=4&&Date.now()-began>20000)throw e;await new Promise(done=>setTimeout(done,Math.min(500,100*(tries+1))))}
    }
  }
  // Several records change together only when one edit needs both of them.
  // Edits made while a save is under way gather, and leave together in the next one.
  const update=(key:string,edits:Edit[])=>new Promise<string>((done,fail)=>{
    const item:Gathered={key,edits,done,fail,laid:client.coming?.add(edits)};
    underway.current.add(item);draw();
    for(const {id,change} of edits)keeper.current?.wait(id,change,
      ()=>settled(()=>readDocument(client,ref(id),live.current.base??'') as Promise<Entity>),()=>!!item.started||!!item.over);
    if(gathering.current){gathering.current.push(item);return}
    const items=[item];
    enqueue(()=>together(items)).catch(error=>{for(const item of items)settle(item,error)});
    gathering.current=items;
  });
  function settle(item:Gathered,error?:unknown,revision=''){
    if(item.over)return;
    item.over=true;
    underway.current.delete(item);item.failed=!!error;draw();
    keeper.current?.end(item.edits.map(edit=>edit.id),id=>[...underway.current].some(other=>other.edits.some(edit=>edit.id===id)));
    if(!item.undone)item.laid?.(error?undefined:revision);
    if(error)item.fail(error);else item.done(revision);
  }
  async function together(items:Gathered[]):Promise<string>{
    try{
      const {base,revision}=await attempt(({base,writeRows})=>writeRows(items[0].key,base,async()=>{
        if(gathering.current===items)gathering.current=undefined;
        for(const item of items)item.started=true;
        const ids=[...new Set(items.flatMap(item=>item.edits.map(edit=>edit.id)))];
        const docs=new Map(await Promise.all(ids.map(async id=>[id,await readDocument(client,ref(id),base) as Entity] as const))),first=new Map(docs);
        const steps:NonNullable<Change['steps']>=[];
        for(const item of items){
          const before=new Map<string,Entity>();
          for(const {id,change} of item.edits){
            const doc=docs.get(id)!,next=JSON.parse(JSON.stringify(change(doc))) as Entity;
            if(!before.has(id))before.set(id,doc);
            docs.set(id,next);
          }
          const undo=[...before].filter(([id,doc])=>JSON.stringify(doc)!==JSON.stringify(docs.get(id))).map(([,doc])=>({op:'put' as const,doc}));
          item.undo=undo;
          if(undo.length)steps.push({key:item.key,undo,of:item});
          if(item.undone)unlay(item);
        }
        const changed=ids.filter(id=>JSON.stringify(first.get(id))!==JSON.stringify(docs.get(id)));
        keeper.current?.begin(changed.map(id=>({id,before:first.get(id)!,after:docs.get(id)!})));
        return {ops:changed.map(id=>({op:'put' as const,doc:docs.get(id)!})),undo:[],steps};
      },true));
      if(revision!==base)await turn(base).catch(()=>{});
      for(const item of items)settle(item,undefined,revision);
      return revision;
    }catch(error){
      // It can fail before it began. Whatever comes next needs a save of its own.
      if(gathering.current===items)gathering.current=undefined;
      // One of them may be the reason. Each is tried alone, so a good edit never pays for a bad one.
      if(items.length<2||sent.current)throw error;
      let last='';
      for(const item of items)try{last=await together([item])}catch(error){settle(item,explain(error))}
      return last;
    }
  }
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
  // What is on screen can be ahead of the project. Whatever the project works out
  // from it, such as a trial run, waits for the edits made before it.
  const written=()=>queue.current.then(()=>{},()=>{});
  // Edits that a window left behind when it closed without warning.
  const [lost,setLost]=useState<Kept[]>();
  useEffect(()=>{
    if(!project)return;
    const mine=new Unsaved(project);
    setUnsaved(mine);
    return ()=>mine.close();
  },[project]);
  const looked=useRef<Unsaved>(undefined);
  useEffect(()=>{
    if(!unsaved||!editable||!base||looked.current===unsaved)return;
    looked.current=unsaved;
    void (async()=>{
      const found=await unsaved.orphans(),ready:Kept[]=[],moved:Kept[]=[];
      for(const item of found){
        const doc=await settled(()=>readDocument(client,ref(item.id),live.current.base??'')).catch(()=>undefined);
        const now=doc&&await printOf(doc);
        if(now===await printOf(item.after))unsaved.settle([item]);
        else if(now&&item.before.includes(now))ready.push(item);else moved.push(item);
      }
      if(ready.length)await bring(ready,true).then(()=>notice(ready.length===1?'An edit that had not been saved is back.':ready.length+' edits that had not been saved are back.'),()=>moved.push(...ready));
      if(moved.length)setLost(moved);
    })().catch(()=>{/* They stay kept for the next visit. */});
  },[unsaved,editable,base]);
  const bring=async(items:Kept[],same=false)=>{
    await write('unsaved',async base=>{
      const undo:Operation[]=[];
      for(const {id,before} of items){
        const doc=await readDocument(client,ref(id),base).catch(error=>{if(passing(error)||same)throw error;return undefined});
        if(same&&!before.includes(await printOf(doc)))throw Error('CONFLICT');
        undo.push(doc?{op:'put',doc}:{op:'remove',id});
      }
      return {ops:items.map(({after})=>({op:'put' as const,doc:after})),undo};
    });
    unsaved?.settle(items);
  };
  async function recover(use:boolean){
    const items=lost??[];
    setLost(undefined);
    if(!use){unsaved?.settle(items);return}
    await bring(items).then(()=>notice('Saved'),(e:Error)=>{setLost(items);notice('Not saved. '+e.message)});
  }
  const erase=(id:string)=>enqueue(async()=>(await attempt(({base,writeRows})=>writeRows('attributes/'+id,base,async()=>{
    const doc=await readDocument(client,ref(id),base);
    return {ops:[{op:'remove',id}],undo:[{op:'put',doc}]};
  },true))).revision).then(()=>notice('Entity deleted'),(e:Error)=>notice('Not deleted. '+e.message));
  const [undone,count]=useState(0),undoing=useRef(0),aimed=useRef(new WeakSet<object>());
  // The last saved step that no step back is on its way to yet.
  const standing=()=>[...changes.current].reverse().find(item=>!aimed.current.has(item)&&!(item.of as Gathered|undefined)?.undone);
  // An edit is on screen before it is in the files, and can be taken back as soon.
  const canUndo=!!base&&(underway.current.size>0||undoing.current>0||changes.current.at(-1)?.base===base&&!busy)&&
    (!!standing()||[...underway.current].some(item=>!item.undone));
  const undo=()=>{
    const waited=[...underway.current].reverse().find(item=>!item.undone);
    if(waited){
      waited.undone=true;unlay(waited);
      // What is changed from here on must not slip into a save before this step back.
      gathering.current=undefined;
    }
    // What is saved already is put back on screen at once too. Its files follow.
    const step=waited?undefined:standing();
    if(step)aimed.current.add(step);
    const shown=step&&client.coming?.write(JSON.parse(JSON.stringify(step.undo)),false,true),end=(revision?:string)=>{waited?.laid?.(revision);shown?.(revision)};
    undoing.current++;draw();
    return enqueue(()=>stepBack(waited)).then(revision=>end(revision||undefined),(e:Error)=>{if(step)aimed.current.delete(step);end();notice(e.message)}).finally(()=>{undoing.current--;draw()});
  };
  // It leaves the screen at once, and stays off it while its save ends and is taken back.
  function unlay(item:Gathered){
    item.laid?.();
    item.laid=item.undo?.length?client.coming?.write(item.undo,false,true):undefined;
  }
  async function stepBack(waited?:Gathered){
    // An edit that was refused left no step, and the one before it stays. One that
    // changed nothing was never seen, so the step before it is the one meant.
    if(waited?.failed)return '';
    const {base,revision}=await attempt(async({base,writeRows})=>{
      const last=changes.current.at(-1);
      if(!last||last.base!==base)throw Error('There is nothing to undo.');
      return writeRows(last.key,base);
    });
    count(n=>n+1);
    // The next step back starts from the project as this one left it.
    if(revision!==base)await turn(base).catch(()=>{});
    return revision;
  }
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
    drafts,busy,error,guarded,current,removal,tableViews,chooseView,rowDrafts,stageRows,writeRows,canUndoRows,update,asset,hold,undo,undone,canUndo,erase,openFolder,openSection,openGraph,openPage,write,written,lost,recover};
}
