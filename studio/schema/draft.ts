import {useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {settled,useWorkspace} from '../entities/data';
import {readDocument,type Ref} from '../host';
import {useSchema} from './controls';
import {descriptor,type Attribute,type Definition,type Descriptor} from './model';
import {renderTemplate,templateFields} from './template';

const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
// A list without entries or a field without a name is not finished yet.
export function valid(value:Descriptor):boolean{
  if(value.type==='enum')return !!value.options?.length;
  if(value.type==='map'||value.type==='list')return valid(descriptor(value.type==='map'?value.values:value.items));
  return value.type!=='composite'||!value.attributes||value.attributes.every(named);
}
const named=(field:Attribute)=>!!field.name?.trim()&&!!field.key&&valid(field);
// Only what is finished goes to the project. The rest waits in the panel.
export function ready(from:Definition,next:Definition):Definition{
  if(next.kind==='field'&&next.key!==undefined)return named(next as Attribute)?next:from;
  if(next.kind==='type'&&next.type==='enum'&&!next.options?.length)return {...next,type:from.type,options:from.options,attributes:from.attributes,display:from.display};
  const out={...next,...(next.attributes&&{attributes:next.attributes.flatMap(field=>named(field)?field:from.attributes?.find(old=>old.key===field.key)??[])})};
  if(typeof next.display==='string'&&next.display!==from.display&&renderTemplate(next.display,templateFields(next.attributes??[]),new Map())===undefined)out.display=from.display;
  return out;
}
function fields(from:Attribute[]=[],next:Attribute[]=[],now:Attribute[]=[]){
  const was=new Map(from.map(field=>[field.key,field])),is=new Map(next.map(field=>[field.key,field]));
  const kept=now.filter(field=>is.has(field.key)||!was.has(field.key))
    .map(field=>is.has(field.key)&&!same(was.get(field.key),is.get(field.key))?is.get(field.key)!:field);
  const out=[...kept,...next.filter(field=>!was.has(field.key)&&!now.some(other=>other.key===field.key))];
  const order=(list:Attribute[])=>list.map(field=>field.key).filter(key=>was.has(key)&&is.has(key));
  if(same(order(from),order(next)))return out;
  const place=new Map(next.map((field,i)=>[field.key,i]));
  return out.sort((a,b)=>(place.get(a.key)??Infinity)-(place.get(b.key)??Infinity)||0);
}
// Only the difference is applied, so an edit made elsewhere meanwhile stays.
export function merge(from:Definition,next:Definition,now:Definition):Definition{
  const out:Record<string,unknown>={...now};
  for(const key of new Set([...Object.keys(from),...Object.keys(next)]))if(!same(from[key as 'name'],next[key as 'name'])){
    out[key]=key==='attributes'&&next.attributes?fields(from.attributes,next.attributes,now.attributes):next[key as 'name'];
  }
  return out as Definition;
}

// A definition that is edited where it is read. A choice is saved at once,
// typed text when the person leaves the box or presses Enter.
export function useDefinitionDraft(ref:Ref,save:(from:Definition,next:Definition)=>Promise<boolean>){
  const {client,hold}=useWorkspace(),{base}=useSchema();
  const [stored,store]=useState<Definition>();
  const [draft,set]=useState<{from:Definition,next:Definition}>();
  const live=useRef(base),now=useRef(draft),running=useRef(false),waiting=useRef(false),typing=useRef(false),token=useRef({});
  // Text that is still being typed: a save that is under way must not take it along.
  const typed=useRef<{before:typeof draft}>(undefined);
  live.current=base;
  useEffect(()=>{
    if(!base)return;
    let current=true;
    settled(()=>readDocument(client,ref,live.current)).then(doc=>{if(current)store(doc as Definition)},()=>{/* The last known version stays. */});
    return ()=>{current=false};
  },[client,base,ref.id]);
  useEffect(()=>()=>hold(token.current,false),[]);
  const put=(value:typeof draft)=>{now.current=value;set(value)};
  const rest=(done:Definition,next?:Definition)=>!next||same(next,done)?undefined:{from:done,next};
  async function flush(){
    if(running.current)return;
    running.current=true;
    while(waiting.current&&now.current){
      waiting.current=false;
      const {from,next}=now.current,done=ready(from,next);
      if(!same(done,from)){
        if(!await save(from,done)){waiting.current=false;typed.current=undefined;put(undefined);break}
        store(done);
      }
      put(rest(done,now.current?.next));
      if(typed.current)typed.current={before:rest(done,typed.current.before?.next)};
    }
    running.current=false;
    if(!typed.current)hold(token.current,false);
  }
  function finish(){
    if(!typed.current)return;
    typed.current=undefined;waiting.current=true;
    void flush();
  }
  function change(edit:(doc:Definition)=>Definition){
    const base=now.current??(stored&&{from:stored,next:stored});
    if(!base)return;
    if(typing.current){typed.current??={before:now.current};hold(token.current,true)}
    put({from:base.from,next:edit(base.next)});
    if(!typing.current){typed.current=undefined;waiting.current=true;void flush()}
  }
  return {doc:draft?.next??stored,change,events:{
    onInputCapture:(event:{target:EventTarget})=>{
      const input=event.target as HTMLInputElement;
      typing.current=input.tagName==='TEXTAREA'||input.tagName==='INPUT'&&!['checkbox','radio','range','color'].includes(input.type);
      // The change itself arrives in a later listener of the same event.
      setTimeout(()=>{typing.current=false});
    },
    onBlur:finish,
    onKeyDown:(event:KeyboardEvent)=>{
      if(event.nativeEvent.isComposing||!typed.current)return;
      if(event.key==='Enter')finish();
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();put(typed.current.before);typed.current=undefined;hold(token.current,false)}
    }
  }};
}
