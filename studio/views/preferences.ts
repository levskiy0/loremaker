import {useSyncExternalStore} from 'react';

// How one person likes to read a graph. It never belongs to the project, so
// it stays on this device and out of the shared files.
export type Preferences={group:'category'|'parent'|'none',spacing:'compact'|'normal'|'wide',names:'auto'|'all',links:boolean,weak:boolean,linked:boolean,parts:boolean};
export const defaults:Preferences={group:'category',spacing:'normal',names:'auto',links:true,weak:false,linked:false,parts:false};
const choices={group:['category','parent','none'],spacing:['compact','normal','wide'],names:['auto','all'],links:[true,false],weak:[true,false],linked:[true,false],parts:[true,false]};
const key='lore.graph';
export function readPreferences(text:string|null):Preferences{
  let stored:Record<string,unknown>={};
  try{const value=JSON.parse(text??'{}');if(value&&typeof value==='object')stored=value}catch{/* A damaged entry falls back to the defaults. */}
  return Object.fromEntries(Object.entries(defaults).map(([name,value])=>
    [name,(choices[name as keyof Preferences] as unknown[]).includes(stored[name])?stored[name]:value])) as Preferences;
}
const listeners=new Set<()=>void>();
let current:Preferences|undefined;
const read=()=>{
  if(!current)try{current=readPreferences(localStorage.getItem(key))}catch{current=defaults}
  return current;
};
export function setPreferences(change:Partial<Preferences>){
  current={...read(),...change};
  try{localStorage.setItem(key,JSON.stringify(current))}catch{/* Private windows can refuse storage. */}
  for(const listener of listeners)listener();
}
export const preferences=()=>read();
export const usePreferences=()=>useSyncExternalStore(listener=>{listeners.add(listener);return ()=>listeners.delete(listener)},read);
