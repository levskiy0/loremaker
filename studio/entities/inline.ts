import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {hasPendingNumber,type Entity} from './Drafts';
import {useWorkspace} from './data';

export type Save=(update:(doc:Entity)=>Entity)=>Promise<unknown>;
const text=(value:unknown)=>JSON.stringify(value)??'';
// Shows a change at once and keeps showing it until the project answers.
// Several quick changes count as one, so nothing flickers back in between.
export function useAhead<T>(value:T){
  const [ahead,set]=useState<{value:T,over?:string}>();
  const latest=useRef(value);
  const pending=useRef(0);
  const batch=useRef({from:'',size:0});
  useLayoutEffect(()=>{latest.current=value});
  const now=text(value);
  const {undone}=useWorkspace();
  // Once the project shows something else, or the edit is undone, the early copy is spent.
  useEffect(()=>{set(old=>old?.over!==undefined&&old.over!==now?undefined:old)},[now]);
  useEffect(()=>{if(!pending.current)set(undefined)},[undone]);
  const shown=ahead&&(ahead.over===undefined||ahead.over===now)?ahead.value:value;
  async function run(next:T,save:()=>Promise<unknown>){
    if(!pending.current++)batch.current={from:text(latest.current),size:0};
    batch.current.size++;
    set({value:next});
    let failure:unknown;
    try{await save()}catch(e){failure=e}
    // One edit whose answer is already here is over, even if the project merged
    // it into something else. After several, the answer may belong to an older one.
    const answered=batch.current.size===1&&text(latest.current)!==batch.current.from;
    if(!--pending.current)set(failure||answered||text(latest.current)===text(next)?undefined:{value:next,over:text(latest.current)});
    if(failure)throw failure;
  }
  return [shown,run] as const;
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
