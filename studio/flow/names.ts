import {useEffect,useMemo,useState} from 'react';
import type {EditField,Ref} from '../host';
import {useKept,useRequest} from '../entities/data';
import {useSchema} from '../schema/controls';
import {optionKey,optionName} from '../schema/model';
import type {Flow,Variable} from '../pages/types';
import {isGroup,type Names,type Operand} from './model';

const refsIn=(value:unknown,found:Set<string>)=>{
  if(Array.isArray(value)){for(const item of value)refsIn(item,found);return}
  if(!value||typeof value!=='object')return;
  const {project,id,node}=value as Record<string,unknown>;
  if(typeof project==='string'&&typeof id==='string'&&Object.keys(value).length===2){found.add(id);return}
  if(typeof node==='string')found.add(node);
  for(const item of Object.values(value))refsIn(item,found);
};
// The full fields of several categories. Definitions are shared by every row.
export function useCategoryFields(categories:string[]):Map<string,EditField[]>{
  const {client,base}=useSchema();
  const key=JSON.stringify([...new Set(categories)].sort().slice(0,20));
  const [fields,set]=useState(new Map<string,EditField[]>());
  useEffect(()=>{
    const ids:string[]=JSON.parse(key);
    if(!client||!ids.length)return;
    const abort=new AbortController();
    Promise.all(ids.map(async owner=>[owner,(await client.query({type:'editFields',owner},abort.signal)).items] as const))
      .then(list=>{if(!abort.signal.aborted)set(new Map(list))},()=>{ /* Keys read well enough until the next revision. */ });
    return ()=>abort.abort();
  },[client,base,key]);
  return fields;
}
export type Lookup=Names & {fieldOf:(source?:Operand)=>EditField['field']|undefined,fieldsFor:(ref:Ref|'subject')=>EditField[],category:(id:string)=>string|undefined,ready:boolean};
// Records, fields and values that the conditions of a page mention, by name.
export function useExpressionNames(sources:unknown,variables:Variable[],subject?:string):Lookup{
  const {project}=useSchema();
  const text=JSON.stringify(sources)??'';
  const ids=useMemo(()=>{const found=new Set<string>();refsIn(JSON.parse(text||'null'),found);return [...found].slice(0,100)},[text]);
  const read=useRequest(ids.length?{type:'page',ids}:undefined);
  const page=useKept(read?.data,project+'/'+ids.join(),read?.error);
  const records=new Map(page?.items.map(item=>[item.ref.id,item]));
  const fields=useCategoryFields([...subject?[subject]:[],...page?.items.flatMap(item=>item.category??[])??[]]);
  const fieldsFor=(ref:Ref|'subject')=>fields.get((ref==='subject'?subject:records.get(ref.id)?.category)??'')??[];
  const fieldOf=(source?:Operand)=>source&&'field' in source?fieldsFor(source.field.ref).find(item=>item.field.key===source.field.path)?.field:undefined;
  return {ready:!ids.length||!!page,fieldsFor,fieldOf,category:id=>records.get(id)?.category,
    record:id=>records.get(id)?.name??undefined,variable:key=>variables.find(item=>item.key===key),
    field:(path,ref)=>fieldsFor(ref).find(item=>item.field.key===path)?.field.name,
    option:(source,value)=>{const options='input' in source?variables.find(item=>item.key===source.input)?.options:fieldOf(source)?.options;
      const found=options?.find(item=>optionKey(item as never)===value);return found&&optionName(found as never)}};
}
export const flowSources=(flow?:Flow)=>flow&&[flow.requires,Object.values(flow.steps).map(step=>[step.when,step.call,step.inputs,step.outputs,step.changes,step.transitions.map(item=>[item.when,item.changes])])];
export {isGroup};
