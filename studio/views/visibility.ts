import {useSyncExternalStore} from 'react';

// What the graph shows. The structure panel and the board share it, and it
// lasts for this visit only so nothing goes missing later. A category or a
// folder is whole, away, or there only where it is linked to what is whole.
// What is not named goes with the folder around it, and at last with `rest`.
export type Shown='all'|'linked'|'off';
export type Filter={rest:Shown,set:Record<string,Shown>};
// A branch of the structure: its own keys, those beneath it and those above, nearest first.
export type Branch={own:string[],below:string[],above:string[]};
export const everything:Filter={rest:'all',set:{}};
export const folderOf=(id:string)=>'folder/'+id;
const isFolder=(key:string)=>key.startsWith('folder/');
export function shownAs({rest,set}:Filter,path:string[]):Shown{
  for(const key of path)if(Object.hasOwn(set,key))return set[key];
  return rest;
}
export const filtered=({rest,set}:Filter)=>rest!=='all'||Object.keys(set).length>0;
export const showOnly=(own:string[],linked=false):Filter=>({rest:linked?'linked':'off',set:Object.fromEntries(own.map(key=>[key,'all']))});
export function show(filter:Filter,{own,below,above}:Branch,as:Shown):Filter{
  const set=Object.fromEntries(Object.entries(filter.set).filter(([key])=>!own.includes(key)&&!below.includes(key)));
  if(shownAs({rest:filter.rest,set},above)!==as)for(const key of own)set[key]=as;
  return {rest:filter.rest,set};
}
// Steps of a process and skills of a tree are its insides. They stay off the
// graph of a project, go with their owner when it is chosen or hidden, and are
// there beside everything else only when a person asks for them.
export type Parts={of:string,id:string}[];
export function withParts(filter:Filter,parts:Parts,asked:boolean):Filter{
  const set={...filter.set};
  for(const {of,id} of parts)if(!Object.hasOwn(filter.set,id)){
    const owner=shownAs(filter,[of]);
    set[id]=asked||filter.rest!=='all'&&owner==='all'?owner:'off';
  }
  return {rest:filter.rest,set};
}
// One state for a whole branch, or nothing when its parts differ.
export function stateOf(filter:Filter,{own,below,above}:Branch):Shown|undefined{
  const states=new Set([...own.map(key=>shownAs(filter,[key,...above])),...below.flatMap(key=>Object.hasOwn(filter.set,key)?[filter.set[key]]:[])]);
  return states.size===1?[...states][0]:undefined;
}
// A partly hidden branch is shown first.
export const flipped=(filter:Filter,branch:Branch)=>show(filter,branch,stateOf(filter,branch)==='all'?'off':'all');
// Hiding a category is a matter of the records at hand. Anything finer is
// asked from the project, which knows folders and links.
export function question({rest,set}:Filter){
  const entries=Object.entries(set);
  if(rest==='all'&&!entries.some(([key,as])=>isFolder(key)||as==='linked'))return;
  const list=(as:Shown)=>entries.filter(entry=>entry[1]===as).map(([key])=>isFolder(key)?key.slice(7):key).slice(0,200);
  return {type:'around' as const,rest,all:list('all'),linked:list('linked'),off:list('off')};
}

const filters=new Map<string,Filter>();
const listeners=new Set<()=>void>();
export function setFilter(project:string,filter:Filter){
  if(filtered(filter))filters.set(project,filter);else filters.delete(project);
  for(const listener of listeners)listener();
}
const watch=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener)}};
export const filterOf=(project:string)=>filters.get(project)??everything;
export const useFilter=(project:string)=>useSyncExternalStore(watch,()=>filterOf(project));
