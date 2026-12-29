import {useLayoutEffect,useRef} from 'react';
import {useSteady,useWorkspace,useKept,useRequest} from '../entities/data';
import {useSchema} from '../schema/controls';
import {readDocument} from '../host';
import type {Entity} from '../entities/Drafts';
import {optionKey,optionName,type Attribute} from '../schema/model';
import type {Option} from '../kit/Controls';
import {resolveType} from '../entities/Fields';

type Attributes=Record<string,unknown>;
export type Bound={key:string,field:Attribute,value:unknown,type:string,options?:Option[],review?:boolean};
export function useBound(category:string|undefined,refId:string,keys:string[]){
  const {project,editable}=useSchema();
  const steady=useSteady(editable);
  const wanted=keys.slice(0,50);
  const scope=JSON.stringify([project,steady,refId,category,wanted]);
  const result=useRequest(category&&wanted.length?{type:'editFields',owner:category,ids:[refId],keys:wanted}:undefined);
  const data=useKept(result?.data,scope,result?.error);
  const fields=new Map<string,Bound>();
  for(const item of data?.items??[]){
    const type=resolveType(item.field,data!.types),raw=item.values[refId];
    const value=raw?.state==='needs_review'?raw.raw:raw?.shared?item.resolvedDefault??item.field.default:raw?.value;
    fields.set(item.field.key,{key:item.field.key,field:item.field,value,type:type.type,review:raw?.state==='needs_review',
      options:type.options?.map(o=>({id:optionKey(o),name:optionName(o)}))});
  }
  return {ready:!wanted.length||!!data,error:result?.error,
    get:(key:unknown)=>typeof key==='string'?fields.get(key):undefined,
    display(key:unknown){
      const bound=typeof key==='string'?fields.get(key):undefined;
      if(!bound||bound.value===undefined||bound.value==='')return '';
      const value=bound.options?.find(o=>o.id===bound.value)?.name??(typeof bound.value==='boolean'?bound.value?'Yes':'No':String(bound.value));
      return value+(bound.field.unit?' '+bound.field.unit:'');
    }};
}

// One reviewed commit per change, with the previous document kept for undo.
// A change made during another save waits for it and starts from its result.
export function useAttributes(refId:string){
  const {project,base,editable}=useSchema();
  const {client,writeRows,canUndoRows,drafts,busy}=useWorkspace();
  const key='attributes/'+refId;
  const pending=!!drafts.read({project,id:refId});
  const steady=useSteady(editable);
  const latest=useRef({base,client,writeRows,ready:false});
  const queue=useRef<Promise<unknown>>(Promise.resolve());
  useLayoutEffect(()=>{latest.current={base,client,writeRows,ready:editable&&!busy}});
  async function turn(revision?:string){
    for(let i=0;i<120&&(!latest.current.ready||latest.current.base===revision);i++)await new Promise(done=>setTimeout(done,40));
    if(!latest.current.ready)throw Error('Editing is paused. Try again in a moment.');
    return latest.current;
  }
  function save(update:(attributes:Attributes)=>Attributes){
    const job=queue.current.catch(()=>{}).then(async()=>{
      const {client,base,writeRows}=await turn();
      await writeRows(key,base,async()=>{
        const original=await readDocument(client,{project,id:refId},base) as Entity;
        const attributes=JSON.parse(JSON.stringify(update({...original.attributes})));
        return {ops:[{op:'put',doc:{...original,attributes}}],undo:[{op:'put',doc:original}]};
      });
      // The next change must see the revision this one created.
      await turn(base).catch(()=>{});
    }).catch(e=>{throw Error(/STALE_BASE|CONFLICT|INDEX_PENDING/.test(String(e))?'The project changed. Try the edit again.':(e as Error).message)});
    queue.current=job;
    return job;
  }
  return {editable:steady&&!pending,save,set:(field:string,value:unknown)=>save(attributes=>{
    const next=typeof value==='function'?value(attributes[field]):value;
    if(next===undefined||next==='')delete attributes[field];else attributes[field]=next;
    return attributes;
  }),canUndo:canUndoRows(key),undo:()=>writeRows(key,base)};
}
