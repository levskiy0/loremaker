import {useSyncExternalStore} from 'react';

// What the graph leaves out. The structure panel and the board share it, and
// it lasts for this visit only so nothing goes missing later. Normally all is
// shown but `hidden`. Once a person asks for a few categories, `only` names
// them, and `linked` those that join just where they touch one of these.
export type Filter={hidden:string[],only?:string[],linked:string[]};
export type Shown='all'|'linked'|'off';
export const everything:Filter={hidden:[],linked:[]};
export const shownAs=({hidden,only,linked}:Filter,id:string):Shown=>
  only?only.includes(id)?'all':linked.includes(id)?'linked':'off':hidden.includes(id)?'off':'all';
export const filtered=(filter:Filter)=>!!filter.only||!!filter.hidden.length;
export const showOnly=(ids:string[],all:string[],linked=false):Filter=>
  ({hidden:[],only:ids,linked:linked?all.filter(id=>!ids.includes(id)):[]});
// `all` are the categories a person can choose from.
export function show(filter:Filter,ids:string[],as:Shown,all:string[]):Filter{
  const rest=(list:string[])=>list.filter(id=>!ids.includes(id));
  if(!filter.only&&as!=='linked')return {hidden:as==='all'?rest(filter.hidden):[...rest(filter.hidden),...ids],linked:[]};
  const whole=rest(filter.only??all.filter(id=>!filter.hidden.includes(id))),linked=rest(filter.linked);
  const next={hidden:[],only:as==='all'?[...whole,...ids]:whole,linked:as==='linked'?[...linked,...ids]:linked};
  return all.every(id=>next.only.includes(id))?everything:next;
}
// Several folders flip together. A partly hidden branch is shown first.
export const flipped=(filter:Filter,ids:string[],all:string[])=>
  show(filter,ids,ids.some(id=>shownAs(filter,id)!=='all')?'all':'off',all);

const filters=new Map<string,Filter>();
const listeners=new Set<()=>void>();
export function setFilter(project:string,filter:Filter){
  if(filtered(filter))filters.set(project,filter);else filters.delete(project);
  for(const listener of listeners)listener();
}
const watch=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}};
export const useFilter=(project:string)=>useSyncExternalStore(watch,()=>filters.get(project)??everything);
