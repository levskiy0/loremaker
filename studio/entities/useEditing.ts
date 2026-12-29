import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {readDocument,type Manifest,type Operation,type Ref,type SessionClient} from '../host';
import {Drafts,documentForSave,entity,modified,newEdge,type Entity} from './Drafts';
import {derivedPlacement,placementKey} from '../views/Projection';
import type {Cell,Change,Paste,RowDraft} from '../views/rowModel';
import type {Placement} from '../views/registry';
import {Camera,Layout,type View as CameraView} from '../views/layout';
import type {Point,View} from './data';

type Position={selection?:string,view:View,focus?:string,placementKey?:string};
type Step={position:Position,trigger:Element|null,camera:CameraView};
export function useEditing(client:SessionClient,manifest:Manifest|undefined,editable:boolean,notice:(text:string)=>void,pageRevision?:string){
  const [drafts]=useState(()=>new Drafts());
  useSyncExternalStore(drafts.subscribe,drafts.snapshot);
  const [position,move]=useState<Position>({view:'Graph'});
  const [history,setHistory]=useState<Step[]>([]);
  const [busy,setBusy]=useState(false);
  const [removal,setRemoval]=useState<{id:string,base:string}>();
  const [positions,setPositions]=useState(()=>new Map<string,Point>());
  const [camera]=useState(()=>new Camera());
  const [layout]=useState(()=>new Layout());
  const [error,setError]=useState('');
  const running=useRef(false);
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
  const dirty=drafts.all.some(modified)||pendingRows;
  const modalDirty=useRef(false);
  const guarded=useMemo(()=>client.desktop?{...client,desktop:{...client.desktop,dirty:(flag:boolean)=>{
    modalDirty.current=flag;
    client.desktop?.dirty?.(flag||drafts.all.some(modified)||pendingRows);
  }}}:client,[client,drafts,pendingRows]);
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
    if(running.current)return;
    active.current?.abort();
    if(current&&!modified(current)&&selection!==next.selection)drafts.drop(current.ref);
    if(position.view!==next.view||position.selection!==next.selection||position.placementKey!==next.placementKey){
      const step={position,trigger:document.activeElement,camera:camera.view};
      setHistory([...history.slice(-49),step]);
    }
    setError('');
    move(next);
  }
  function select(id?:string,next=view,key=id&&id===selection?position.placementKey:undefined){
    navigate({selection:id,view:next,focus:id===selection?position.focus:undefined,placementKey:key});
    if(!id&&selection)requestAnimationFrame(()=>{
      const nodes=document.querySelectorAll<HTMLElement>('[data-entity="'+selection+'"]');
      const active=[...nodes].find(node=>node.dataset.placementKey===position.placementKey);
      (active??nodes[0])?.focus();
    });
  }
  function back(){
    const last=history.at(-1);
    if(!last||running.current)return;
    active.current?.abort();
    if(current&&!modified(current)&&last.position.selection!==selection)drafts.drop(current.ref);
    const previous=document.activeElement;
    setHistory(history.slice(0,-1));move(last.position);setError('');
    if(last.position.view==='Graph')camera.set(last.camera);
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
  function create(parent?:string,point?:Point,category=''){
    if(!editable||!base||busy)return;
    const id='ent-'+crypto.randomUUID();
    try{
      drafts.put(ref(id),base,{lore:2,kind:'entity',id,name:'',category,body:'',parent});
      if(point)place(derivedKey(id),point);
      navigate({view,selection:id});
    }catch(e){notice((e as Error).message)}
  }
  async function edit(id:string,focus?:string,key=id===selection?position.placementKey:undefined,appendRelation=false,target?:string){
    if(!editable||!base||busy)return;
    const existing=drafts.read(ref(id));
    active.current?.abort();
    const controller=new AbortController();
    active.current=controller;
    try{
      if(!existing){
        const doc=await readDocument(client,ref(id),base,controller.signal);
        if(controller.signal.aborted||!writable.current||doc.kind!=='entity')return;
        drafts.put(ref(id),base,{},doc as Entity);
      }
      if(appendRelation){
        const draft=drafts.read(ref(id))!;
        const edge={...newEdge(),...target&&{target:ref(target)}};
        drafts.put(draft.ref,draft.base,{relations:[...(entity(draft).relations??[]),edge]});
        focus='relation:'+edge.id;
      }
      navigate({selection:id,view,focus,placementKey:key});
    }catch(e){if(!controller.signal.aborted)notice(String(e).includes('Eight pending')?(e as Error).message:'Cannot open this entity. Check the latest revision.')}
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
  }

  function canUndoRows(key:string){
    const last=changes.current.at(-1);
    return last?.key===key&&last.base===base;
  }
  async function writeRows(key:string,revision:string,build?:()=>Promise<Change>){
    if(!writable.current||revision!==base||!build&&!canUndoRows(key))throw Error('STALE_BASE');
    if(running.current)throw Error('Wait for the current save to finish.');
    if(drafts.all.some(modified))throw Error('Save or discard pending entity drafts first.');
    if([...rowDrafts].some(([other,draft])=>other!==key&&(draft.cell||draft.paste||draft.config)))
      throw Error('Save or cancel pending table edits first.');
    running.current=true;setBusy(true);
    const removedKeys:string[]=[];
    let removing=false;
    try{
      const last=changes.current.at(-1);
      const {ops,undo}=build?await build():{ops:last!.undo,undo:[]};
      // Undo of untouched new entities cannot have acquired overrides:
      // another save would have changed its revision.
      if(build)for(const op of [...ops])if(op.op==='remove')await detach(op.id,revision,ops,removedKeys,undo);
      const review=await client.preview(JSON.parse(JSON.stringify(ops)),revision);
      if(review.counts.blocking)throw Error(review.blocking.map(issue=>
        (issue.path?issue.path+' · ':'')+issue.code.toLowerCase().replaceAll('_',' ')).join(', '));
      if(!writable.current||drafts.all.some(modified))throw Error('STALE_BASE');
      const deleted=ops.find(op=>op.op==='remove'&&op.id===selection);
      if(deleted&&selection){removing=true;setRemoval({id:selection,base:revision});move({view})}
      const receipt=await client.commit(review.reviewId);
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
      notice(build?'Saved':'Row change undone');
      return receipt.revision;
    }catch(error){
      if(removing){setRemoval(undefined);move(position)}
      throw error;
    }finally{running.current=false;setBusy(false)}
  }
  async function publish(remove=false){
    if(!selection||!editable||!base||running.current||!remove&&!current)return;
    const change=drafts.read(ref(selection));
    if(change&&change.base!==base){
      setError('The project changed. Review the latest version before saving or deleting this entity.');
      return;
    }
    setBusy(true);running.current=true;setError('');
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
        if(change.patch.categoryShape!==undefined){
          const category=await readDocument(client,ref(doc.category),change.base);
          ops.push({op:'put',doc:{...category,shape:change.patch.categoryShape||undefined}});
        }
        ops.push({op:'put',doc});
      }
      const review=await client.preview(JSON.parse(JSON.stringify(ops)),change?.base??base);
      if(review.counts.blocking){
        setError(review.blocking.map(issue=>(issue.path?issue.path+' · ':'')+issue.code.toLowerCase().replaceAll('_',' ')).join(', '));
        return;
      }
      if(!writable.current)throw Error('paused');
      // A revision notification may arrive before the commit receipt. Avoid
      // reloading a deleted selection or using it as the page's graph anchor.
      if(remove){setRemoval({id:selection,base});move({view})}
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
    }finally{running.current=false;setBusy(false)}
  }
  function save(){
    const active=document.activeElement;
    if(active instanceof HTMLInputElement&&active.closest('.lk-add-tag'))active.blur();
    void publish();
  }
  return {...position,positions,place,canBack:!!history.length,back,onSelect:select,create,edit,layout,camera,trail,addRelation:(id:string,key?:string,target?:string)=>edit(id,undefined,key,true,target),discard,save,remove:()=>publish(true),
    drafts,busy,error,guarded,current,removal,tableViews,chooseView,rowDrafts,stageRows,writeRows,canUndoRows};
}
