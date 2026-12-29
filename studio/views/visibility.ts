import {useSyncExternalStore} from 'react';

// Which categories the graph leaves out. The structure panel and the board
// share it, and it lasts for this visit only so nothing goes missing later.
const none:string[]=[];
const hidden=new Map<string,string[]>();
const listeners=new Set<()=>void>();
export const hiddenIn=(project:string)=>hidden.get(project)??none;
export function setHidden(project:string,ids:string[]){
  if(ids.length)hidden.set(project,ids);else hidden.delete(project);
  for(const listener of listeners)listener();
}
// Several folders flip together. A partly hidden branch is shown first.
export const flipped=(current:string[],ids:string[])=>ids.some(id=>current.includes(id))?
  current.filter(id=>!ids.includes(id)):[...current,...ids];
const watch=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}};
export const useHidden=(project:string)=>useSyncExternalStore(watch,()=>hiddenIn(project));
