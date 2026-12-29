import type {Header} from '../host';

export type Change={path:string[],before?:unknown,after?:unknown,proposedFrom?:unknown,conflict:boolean};
type Edge={id:string,type:string,target:{project:string,id:string}};
const map=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const equal=(a:unknown,b:unknown):boolean=>a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((value,i)=>equal(value,b[i]))||
  map(a)&&map(b)&&[...new Set([...Object.keys(a),...Object.keys(b)])].every(key=>equal(a[key],b[key]));
const skipped=new Set(['lore','kind','id']);
// What approving would really change: the text of now against the proposed
// one. Where somebody edited the same place meanwhile, it is a conflict.
export function changesOf(base:Header|null,current:Header|null,proposed:Header|null):Change[]{
  const found:Change[]=[];
  function walk(path:string[],then:unknown,now:unknown,next:unknown){
    if(equal(now,next))return;
    if((path[0]==='attributes'||path[0]==='relations')&&path.length<2&&[then,now,next].every(value=>value===undefined||map(value))){
      const all=[then,now,next].map(value=>(value??{}) as Record<string,unknown>);
      for(const key of new Set(all.flatMap(Object.keys)))walk([...path,key],...all.map(value=>value[key]) as [unknown,unknown,unknown]);
      return;
    }
    found.push({path,before:now,after:next,...!equal(then,now)&&{proposedFrom:then},conflict:!!base&&!equal(then,now)});
  }
  const parts=(doc:Header|null)=>{
    if(!doc)return {};
    const {relations,...rest}=doc as Record<string,unknown>;
    return {...rest,...Array.isArray(relations)&&relations.length&&{relations:Object.fromEntries((relations as Edge[]).map(edge=>[edge.id,edge]))}};
  };
  const [then,now,next]=[base,current,proposed].map(parts) as Record<string,unknown>[];
  for(const key of new Set([...Object.keys(now),...Object.keys(next)]))if(!skipped.has(key))walk([key],then[key],now[key],next[key]);
  return found;
}
const labels:Record<string,string>={name:'Name',body:'Text',category:'Category',parent:'Parent',order:'Order',tags:'Tags',asset:'Picture',art:'Picture',symbol:'Icon',mark:'Mark',relations:'Link',attributes:'Properties'};
export const labelFor=(path:string[],fields:Map<string,string>)=>path[0]==='attributes'&&path[1]?fields.get(path[1])??words(path[1]):labels[path[0]]??words(path[0]);
export const words=(key:string)=>{const text=key.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').trim();return text.charAt(0).toUpperCase()+text.slice(1).toLowerCase()};

// The lines of a text that differ, with a little of the text around them.
export function lineDiff(before:string,after:string):{kind:'same'|'add'|'remove'|'gap',text:string}[]{
  const a=before.split('\n'),b=after.split('\n');
  let start=0,end=0;
  while(start<a.length&&start<b.length&&a[start]===b[start])start++;
  while(end<a.length-start&&end<b.length-start&&a[a.length-1-end]===b[b.length-1-end])end++;
  const line=(kind:'same'|'add'|'remove')=>(text:string)=>({kind,text});
  return [...start>2?[{kind:'gap' as const,text:''}]:[],...a.slice(Math.max(0,start-2),start).map(line('same')),
    ...a.slice(start,a.length-end).map(line('remove')),...b.slice(start,b.length-end).map(line('add')),
    ...a.slice(a.length-end,a.length-end+2).map(line('same')),...end>2?[{kind:'gap' as const,text:''}]:[]];
}
