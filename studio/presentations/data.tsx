import {useSteady,useWorkspace,useKept,useRequest} from '../entities/data';
import {useSchema} from '../schema/controls';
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
  const {editable}=useSchema();
  const {update}=useWorkspace();
  const steady=useSteady(editable);
  const record=(change:(doc:Entity)=>Entity)=>update('attributes/'+refId,[{id:refId,change}]);
  const save=(change:(attributes:Attributes)=>Attributes)=>record(doc=>({...doc,attributes:change({...doc.attributes})}));
  return {editable:steady,record,save,set:(field:string,value:unknown)=>save(attributes=>{
    const next=typeof value==='function'?value(attributes[field]):value;
    if(next===undefined||next==='')delete attributes[field];else attributes[field]=next;
    return attributes;
  })};
}
