import {optionKey,optionName,type Attribute,type Definition} from '../schema/model';
import {resolveType} from '../entities/Fields';
import type {RecordColumn} from './RecordGrid';

const cells:Record<string,RecordColumn['type']>={text:'text',url:'text',boolean:'boolean',enum:'enum',integer:'integer',decimal:'decimal',date:'date'};
// Derive a quick grid from any list of a flat composite type. Nested lists
// stay in the full editor.
export function recordColumns(field:Attribute,types:Record<string,Definition>):RecordColumn[]|undefined{
  const resolved=resolveType(field,types) as Attribute&{items?:string|Attribute};
  if(resolved.type!=='list'||!resolved.items)return;
  const item=resolveType(typeof resolved.items==='string'?{key:'item',name:'Item',type:resolved.items} as Attribute:resolved.items,types) as Attribute&{attributes?:Attribute[]};
  if(item.type!=='composite'||!item.attributes?.length)return;
  const columns:RecordColumn[]=[];
  for(const member of item.attributes){
    const type=resolveType(member,types);
    const kind=cells[type.type];
    if(!kind)return;
    columns.push({key:member.key,label:member.name,type:kind,required:member.required,
      ...(type.options&&{options:type.options.map(o=>({id:optionKey(o),name:optionName(o)}))}),
      ...((kind==='integer'||kind==='decimal')&&{align:'end' as const,width:'minmax(70px,.6fr)'}),...(kind==='boolean'&&{width:'76px'})});
  }
  return columns;
}
