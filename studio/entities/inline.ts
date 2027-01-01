import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {hasPendingNumber,type Entity} from './Drafts';
import {useWorkspace} from './data';

export type Save=(update:(doc:Entity)=>Entity)=>Promise<unknown>;
const text=(value:unknown)=>JSON.stringify(value)??'';
// Shows a change at once and keeps showing it until the project answers.
// Several quick changes count as one, so nothing flickers back in between.
// With a name the change is shared: the same field in another view starts from
// what was just typed, not from what the project has not replaced yet.
type Early={ahead?:{value:unknown,over?:string},pending:number,batch:{from:string,size:number},latest:unknown,watchers:Set<()=>void>};
const shared=new Map<string,Early>();
const early=(latest:unknown):Early=>({pending:0,batch:{from:'',size:0},latest,watchers:new Set()});
export function useAhead<T>(value:T,name?:string){
  const [own]=useState(()=>early(value));
  const state=(name!==undefined?shared.get(name):undefined)??own;
  const [,redraw]=useState(0);
  useLayoutEffect(()=>{
    if(name!==undefined&&!shared.has(name))shared.set(name,state);
    const watcher=()=>redraw(n=>n+1);
    state.watchers.add(watcher);
    return ()=>{
      state.watchers.delete(watcher);
      forget(name,state);
    };
  },[name,state]);
  useLayoutEffect(()=>{state.latest=value});
  const set=(ahead:Early['ahead'])=>{if(state.ahead===ahead)return;state.ahead=ahead;for(const watcher of [...state.watchers])watcher()};
  const now=text(value),{ahead}=state;
  const {undone}=useWorkspace(),seen=useRef(undone);
  // Once the project shows something else, or the edit is undone, the early copy is spent.
  useEffect(()=>{if(ahead?.over!==undefined&&ahead.over!==now)set(undefined)},[now,ahead]);
  useEffect(()=>{if(seen.current===undone)return;seen.current=undone;if(!state.pending)set(undefined)},[undone]);
  const shown=ahead&&(ahead.over===undefined||ahead.over===now)?ahead.value as T:value;
  async function run(next:T,save:()=>Promise<unknown>){
    if(!state.pending++)state.batch={from:text(state.latest),size:0};
    state.batch.size++;
    set({value:next});
    let failure:unknown;
    try{await save()}catch(e){failure=e}
    // One edit whose answer is already here is over, even if the project merged
    // it into something else. After several, the answer may belong to an older one.
    const answered=state.batch.size===1&&text(state.latest)!==state.batch.from;
    if(!--state.pending)set(failure||answered||text(state.latest)===text(next)?undefined:{value:next,over:text(state.latest)});
    forget(name,state);
    if(failure)throw failure;
  }
  return [shown,run] as const;
}
// Nobody shows the field any more. The answer comes within moments, and a
// copy kept longer could hide a change made somewhere else.
function forget(name:string|undefined,state:Early){
  if(name===undefined||state.watchers.size||state.pending)return;
  setTimeout(()=>{if(!state.watchers.size&&!state.pending&&shared.get(name)===state)shared.delete(name)},state.ahead?3000:0);
}

// The same for a page that draws many records from one answer. A change of what is
// drawn is laid over the answer at once and taken away when an answer holds it.
// `save` resolves with the revision it made.
type Coming<T>={change:(now:T)=>T,saved?:string};
export function useComing<T>(answer:T|undefined,revision?:string){
  const [waiting,wait]=useState<Coming<T>[]>([]);
  const latest=useRef(revision);
  latest.current=revision;
  const {undone}=useWorkspace();
  // An answer read after a save holds that save, and every one before it.
  useEffect(()=>wait(old=>old.some(item=>item.saved)?old.filter(item=>!item.saved):old),[answer,revision,undone]);
  const over=useMemo(()=>(now:T)=>waiting.reduce((now,{change})=>{
    // What the page does not show cannot be laid over it. It arrives with the answer.
    try{return change(now)}catch{return now}
  },now),[waiting]);
  async function run(change:(now:T)=>T,save:()=>Promise<unknown>){
    const item:Coming<T>={change};
    wait(old=>[...old,item]);
    let revision:unknown;
    try{revision=await save()}
    catch(error){wait(old=>old.filter(other=>other!==item));throw error}
    // The answer can be here before the save says that it is over.
    if(revision===latest.current)wait(old=>old.filter(other=>other!==item));
    else item.saved=String(revision);
  }
  return [over,run] as const;
}

// Holds typing for a moment, then saves it. Leaving the field, the record or
// the view saves right away. A refused value stays in the field.
export function useStaged<T>(value:T,save:(value:T)=>Promise<unknown>,ready:(value:T)=>boolean=()=>true,delay=700){
  const [staged,set]=useState<{value:T}>();
  const [error,warn]=useState('');
  const [shown,run]=useAhead(value);
  const {hold,notice}=useWorkspace();
  const timer=useRef<ReturnType<typeof setTimeout>>(undefined);
  const id=useRef({});
  const gone=useRef(false);
  const latest=useRef({staged,save,ready});
  useLayoutEffect(()=>{latest.current={staged,save,ready}});
  async function flush():Promise<boolean>{
    clearTimeout(timer.current);
    const {staged,save,ready}=latest.current;
    if(!staged||hasPendingNumber(staged.value)||!ready(staged.value))return !staged;
    latest.current.staged=undefined;
    set(undefined);warn('');
    hold(id.current,false);
    try{await run(staged.value,()=>save(staged.value));return true}catch(failure){
      const e=failure as Error;
      if(gone.current){notice('Not saved. '+e.message);return false}
      if(!latest.current.staged){latest.current.staged=staged;set(staged);hold(id.current,true)}
      warn(e.message);
      return false;
    }
  }
  function change(next:T){
    latest.current.staged={value:next};
    set({value:next});
    hold(id.current,true);
    clearTimeout(timer.current);
    timer.current=setTimeout(()=>void flush(),delay);
  }
  function cancel(){
    clearTimeout(timer.current);
    latest.current.staged=undefined;
    set(undefined);warn('');hold(id.current,false);
  }
  const finish=useRef(flush);
  finish.current=flush;
  useEffect(()=>{
    gone.current=false;
    const token=id.current;
    return ()=>{gone.current=true;void finish.current();hold(token,false)};
  },[]);
  return {value:staged?staged.value:shown,change,flush,cancel,error,dirty:!!staged};
}

// A field changed by someone else while it was being typed is not overwritten.
export function replaced<K extends keyof Entity>(doc:Entity,key:K,before:Entity[K],next:Entity[K]):Entity{
  if(text(doc[key])!==text(before)&&text(doc[key])!==text(next))throw Error('This changed somewhere else. Your text is still here.');
  const out={...doc,[key]:next};
  if(next===undefined)delete out[key];
  return out;
}

// Each save starts from the text the one before it left. Two quick ones would
// otherwise take each other for a change made somewhere else.
export function ordered(before:{current:string},save:(before:string,next:string)=>Promise<unknown>){
  let last:Promise<unknown>=Promise.resolve();
  return (next:string)=>{
    const turn=last.then(async()=>{await save(before.current,next);before.current=next});
    last=turn.catch(()=>{});
    return turn;
  };
}

// The letter under the pointer, so an edit starts where the reader pointed.
export function caretAt(box:Element,x:number,y:number):number|undefined{
  const seen=document as Document & {caretPositionFromPoint?:(x:number,y:number)=>{offsetNode:Node,offset:number}|null};
  const at=seen.caretPositionFromPoint?.(x,y);
  return at&&at.offsetNode.nodeType===3&&box.contains(at.offsetNode)?at.offset:undefined;
}
