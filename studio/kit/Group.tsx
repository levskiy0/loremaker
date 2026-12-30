import {useId,useSyncExternalStore,type ReactNode} from 'react';
import {ChevronDown} from 'lucide-react';

// Folded groups stay folded on every record until they are opened again.
// It is a reading habit, so it lives on this device only.
const key='lore.folded';
export function readFolded(text:string|null):string[]{
  try{const value:unknown=JSON.parse(text??'[]');return Array.isArray(value)?value.filter(id=>typeof id==='string'):[]}
  catch{return []}
}
let folded:string[]|undefined;
const listeners=new Set<()=>void>();
const read=()=>{
  if(!folded)try{folded=readFolded(localStorage.getItem(key))}catch{folded=[]}
  return folded;
};
export function fold(id:string,value:boolean){
  folded=[...read().filter(item=>item!==id),...(value?[id]:[])];
  try{localStorage.setItem(key,JSON.stringify(folded))}catch{/* Private windows can refuse storage. */}
  for(const listener of listeners)listener();
}
const watch=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}};

export function Group({id,title,label,count,icon,action,heading,open:forced,className='li-section',closed,children}:{
  // Starts folded until the person opens it. That choice is remembered too.
  closed?:boolean,
  // Stands in for the title, for example while it is being renamed.
  heading?:ReactNode,
  id:string,title:string,label?:string,count?:number,icon?:ReactNode,action?:ReactNode,open?:boolean,className?:string,children:ReactNode
}){
  const body=useId();
  const mark=closed?id+':open':id;
  const open=useSyncExternalStore(watch,read).includes(mark)===!!closed||!!forced;
  return <section className={className+' lk-fold'} aria-label={label??title}>
    <div className="le-heading">{icon}
      {heading??<h3><button type="button" aria-expanded={open} aria-controls={body} onClick={()=>fold(mark,open!==!!closed)}>{title}<ChevronDown size={14}/></button></h3>}
      {count!==undefined&&<span>{count}</span>}{action}</div>
    <div id={body} hidden={!open}>{open&&children}</div>
  </section>;
}
