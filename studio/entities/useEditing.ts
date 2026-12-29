import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {readDocument,type Manifest,type Operation,type Ref,type SessionClient} from '../host';
import {Drafts,documentForSave,entity,modified,newEdge,type Entity} from './Drafts';
import {derivedPlacement,placementKey} from '../views/Projection';
import type {Placement} from '../views/registry';
import type {Point,View} from './data';

type Position={selection?:string,view:View,focus?:string,placementKey?:string};
type Step={position:Position,trigger:Element|null};
export function useEditing(client:SessionClient,manifest:Manifest|undefined,editable:boolean,notice:(text:string)=>void,pageRevision?:string){
  const [drafts]=useState(()=>new Drafts());
  useSyncExternalStore(drafts.subscribe,drafts.snapshot);
  const [position,move]=useState<Position>({view:'Graph'});
  const [history,setHistory]=useState<Step[]>([]);
  const [busy,setBusy]=useState(false);
  const [removal,setRemoval]=useState<{id:string,base:string}>();
  const [positions,setPositions]=useState(()=>new Map<string,Point>());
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
  const dirty=drafts.all.some(modified);
  const modalDirty=useRef(false);
  const guarded=useMemo(()=>client.desktop?{...client,desktop:{...client.desktop,dirty:(flag:boolean)=>{
    modalDirty.current=flag;
    client.desktop?.dirty?.(flag||drafts.all.some(modified));
  }}}:client,[client,drafts]);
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
  function navigate(next:Position){
    if(running.current)return;
    active.current?.abort();
    if(current&&!modified(current)&&selection!==next.selection)drafts.drop(current.ref);
    if(position.view!==next.view||position.selection!==next.selection||position.placementKey!==next.placementKey){
      const step={position,trigger:document.activeElement};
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
  function create(parent?:string,point?:Point){
    if(!editable||!base||busy)return;
    const id='ent-'+crypto.randomUUID();
    try{
      drafts.put(ref(id),base,{lore:2,kind:'entity',id,name:'',category:'',body:'',parent});
      if(point)place(derivedKey(id),point);
      navigate({view,selection:id});
    }catch(e){notice((e as Error).message)}
  }
  async function edit(id:string,focus?:string,key=id===selection?position.placementKey:undefined,appendRelation=false){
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
        const edge=newEdge();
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
        // A display override must not become a permanent dependency. Remove
        // only that local ref in the same checked transaction. References
        // in other metadata, sheets and entities still block deletion.
        const target=ref(project);
        const {header,revision}=await client.query({type:'get',ref:target,fresh:true});
        if(revision!==base||header?.kind!=='project')throw Error('STALE_BASE');
        const graph=header.graph as {placements?:Placement[]}|undefined;
        const original=Array.isArray(graph?.placements)?graph.placements:[];
        const placements=original.filter(p=>{
          if(p?.ref?.project!==project||p.ref.id!==selection)return true;
          removedKeys.push(placementKey(project,p.id));
          return false;
        });
        if(removedKeys.length){
          const doc=await readDocument(client,target,base);
          ops.push({op:'put',doc:{...doc,graph:{...graph,placements}}});
        }else{
          // Match the projection's collision handling before dropping a
          // derived point. An explicit occurrence can own its usual ID.
          removedKeys.push(derivedKey(selection,new Set(original.map(p=>p?.id))));
        }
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
  return {...position,positions,place,canBack:!!history.length,back,onSelect:select,create,edit,addRelation:(id:string,key?:string)=>edit(id,undefined,key,true),discard,save,remove:()=>publish(true),
    drafts,busy,error,guarded,current,removal};
}
