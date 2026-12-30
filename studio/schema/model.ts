import type {DefinitionKind, Header} from '../host';

export type EnumOption = string | {key:string,name?:string};
export type Descriptor = {
  type:string, items?:Descriptor|string, values?:Descriptor|string, target?:string|string[],
  attributes?:Attribute[], options?:EnumOption[], required?:boolean, unique?:boolean,
  // The person may type something that is not in the list.
  open?:boolean,
  min?:number|string, max?:number|string, precision?:number, unit?:string, default?:unknown
};
export type Attribute = Descriptor & {name:string,key:string};
export type Definition = Header & Partial<Descriptor> & {
  kind:DefinitionKind, name:string, body:string, key?:string, parent?:string, bundles?:string[],
  allowedChildren?:string|string[], renderer?:string, editor?:string, display?:string,
  symbol?:string, asset?:{collection:string,id:string},
  source?:string|string[], inverse?:string, weight?:number, acyclic?:boolean
};
export const names={category:'Category',type:'Type',relation:'Relation',field:'Bundle'};
export const groups={category:'Categories',type:'Data types',relation:'Relations',field:'Bundles'};
export function createDefinition(kind:DefinitionKind):Definition {
  const prefix={category:'cat',type:'type',field:'field',relation:'rel'}[kind];
  return {lore:2,kind,id:prefix+'-'+crypto.randomUUID(),body:'',name:'',...(kind==='type'?{type:'composite'}:{})};
}
export const optionKey=(item:EnumOption)=>typeof item==='string'?item:item.key;
export const optionName=(item:EnumOption)=>typeof item==='string'?item:item.name??item.key;
export const asList=(value?:string|string[])=>typeof value==='string'?[value]:value??[];
export function descriptor(item?:Descriptor|string):Descriptor {
  return typeof item==='string'?{type:item}:item??{type:'text'};
}
export const keyFor=(name:string)=>name.trim().toLowerCase().replace(/[^\p{L}\p{N}_]+/gu,'_').replace(/^_+|_+$/g,'');
// A key is only for files and links. People choose the name, the key follows.
export function freeKey(name:string,used:Iterable<string>){
  const taken=new Set(used),base=keyFor(name)||'field';
  let key=base;
  for(let i=2;taken.has(key);i++)key=base+'_'+i;
  return key;
}
export const primitiveNames:Record<string,string>={
  text:'Text',markdown:'Markdown',integer:'Whole number',number:'Number',decimal:'Decimal',boolean:'Yes / no',
  url:'URL',date:'Date',datetime:'Date and time',enum:'Choice',reference:'Link',image:'Image',file:'File',list:'List',map:'Map',composite:'Group of fields'
};
export const isPrimitive=(id:string)=>Object.hasOwn(primitiveNames,id);
export function fieldType(field:Descriptor,names:Map<string,string>):string {
  if(field.type==='list')return 'List of '+fieldType(descriptor(field.items),names);
  if(field.type==='map')return 'Map of '+fieldType(descriptor(field.values),names);
  return isPrimitive(field.type)?primitiveNames[field.type]:names.get(field.type)??field.type;
}

// Collect only the inline definitions still reachable from this caller.
// Cancelling a nested editor or removing its field cannot publish an orphan.
export function dependencies(root:Partial<Descriptor>,staged:Definition[]) {
  const found=new Map<string,Definition>();
  function visit(def:Partial<Descriptor>) {
    if(def.type&&!found.has(def.type)){
      const type=staged.find(d=>d.id===def.type);
      if(type){found.set(type.id,type);visit(type)}
    }
    if(def.items)visit(descriptor(def.items));
    if(def.values)visit(descriptor(def.values));
    def.attributes?.forEach(visit);
  }
  visit(root);
  return [...found.values()];
}

export const compactId=(id:string)=>id.length<=16?id:'…'+id.slice(-8);
