import {useState} from 'react';
import type {Predicate,Scalar} from '../host';
import {optionKey,optionName} from '../schema/model';
import {keyOf,type Binding} from './rowModel';

// How one person likes to see the tables. It never changes project files.
export type TableConfig={shown:Record<string,Record<string,boolean>>,widths:Record<string,number>};
export const limits={min:72,max:720};
const map=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
export function readConfig(text:string|null):TableConfig{
  let stored:Record<string,unknown>={};
  try{stored=map(JSON.parse(text??''))}catch{/* Start from the defaults. */}
  const shown:TableConfig['shown']={};
  for(const [scope,keys] of Object.entries(map(stored.shown)))
    shown[scope]=Object.fromEntries(Object.entries(map(keys)).filter((entry):entry is [string,boolean]=>typeof entry[1]==='boolean'));
  return {shown,widths:Object.fromEntries(Object.entries(map(stored.widths)).flatMap(([key,value])=>
    typeof value==='number'&&Number.isFinite(value)?[[key,clampWidth(value)]]:[]))};
}
export const clampWidth=(value:number)=>Math.round(Math.min(limits.max,Math.max(limits.min,value)));
export function useTableConfig(project:string){
  const key='lore.columns.'+project;
  const [config,set]=useState(()=>{try{return readConfig(localStorage.getItem(key))}catch{return readConfig(null)}});
  const keep=(next:TableConfig)=>{set(next);try{localStorage.setItem(key,JSON.stringify(next))}catch{/* Storage can be refused. */}};
  return {config,
    show:(scope:string,column:string,value:boolean)=>keep({...config,shown:{...config.shown,[scope]:{...config.shown[scope],[column]:value}}}),
    resize:(column:string,value?:number)=>{
      const widths={...config.widths};
      if(value===undefined)delete widths[column];else widths[column]=clampWidth(value);
      keep({...config,widths});
    }};
}

const natural:Record<string,number>={name:300,boolean:110,key:90,integer:120,number:120,decimal:130,date:140,reference:200,relation:210,category:170,sql:180,image:120,file:200};
export const naturalWidth=(column:Binding)=>column.key==='name'&&!column.origin?natural.name:column.definition?.options?160:natural[column.type]??190;

// Rows of different categories share the columns that several of them have.
// The same key and type is one column, whatever definition it comes from.
export type Shared={column:Binding,count:number};
export function sharedColumns(sets:Iterable<Binding[]>):Shared[]{
  const found=new Map<string,Shared>();
  for(const set of sets){
    const seen=new Set<string>();
    for(const column of set){
      const id=JSON.stringify([column.key,column.type]);
      if(seen.has(id))continue;
      seen.add(id);
      const known=found.get(id);
      if(known)known.count++;else found.set(id,{column:{...column,any:true},count:1});
    }
  }
  return [...found.values()].sort((a,b)=>b.count-a.count);
}

export type Rule={id:string,field?:Binding,values?:Scalar[],text?:string,min?:string,max?:string};
export const optionsOf=(field:Binding)=>field.definition?.options?.map(option=>({id:optionKey(option),name:optionName(option)}));
export const filterable=(field:Binding)=>!['reference','relation','composite','map','list','markdown','image','file'].includes(field.type);
const numeric=(text?:string)=>{const value=Number(text?.trim().replace(',','.'));return text?.trim()&&Number.isFinite(value)?value:undefined};
// An unfinished condition is not a filter yet, so it hides nothing.
export function clauseOf({field,values,text,min,max}:Rule):Predicate|undefined{
  if(!field)return;
  const path='attributes.'+field.key;
  if(field.definition?.options)return values?.length?{op:'in',field:path,values}:undefined;
  if(field.type==='boolean'||field.type==='key')return values?.length?{op:'eq',field:path,value:values[0]}:undefined;
  if(field.type==='integer'||field.type==='number'){
    const range={min:numeric(min),max:numeric(max)};
    if(range.min===undefined&&range.max===undefined||range.min!==undefined&&range.max!==undefined&&range.min>range.max)return;
    return {op:'range',field:path,...range.min!==undefined&&{min:range.min},...range.max!==undefined&&{max:range.max}};
  }
  return text?.trim()?{op:'contains',field:path,value:text.trim()}:undefined;
}
// `within` is what the table is about from the start: a folder, or a category
// with everything below it. The category then only says which columns it has.
export function filterOf(rules:Rule[],category?:string,name?:string,within?:Predicate):Predicate|undefined{
  const clauses=rules.flatMap(rule=>clauseOf(rule)??[]);
  if(!clauses.length&&!within)return;
  if(within)clauses.unshift(within);
  else if(category)clauses.push({op:'eq',field:'category',value:category});
  if(name)clauses.push({op:'contains',field:'name',value:name});
  return {op:'all',clauses};
}
export const columnId=keyOf;
