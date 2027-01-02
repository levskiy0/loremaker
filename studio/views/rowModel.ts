import {readDocument,type EditField,type Operation,type Ref,type SessionClient} from '../host';
import {documentForSave,newEdge,type Entity} from '../entities/Drafts';
import {optionKey,optionName,type Attribute} from '../schema/model';
import type {Column} from './registry';

export type TableView={id:string,name:string,category:string,source:'children'|'related'|'category',relation?:string,columns:Column[]};
// A shared column (any) reads the same key from every category that has it.
export type Binding=Column & {definition?:Attribute,any?:boolean};
// Several edits can leave in one save. Each of them is still a step back of its own.
export type Change={ops:Operation[],undo:Operation[],steps?:{key:string,undo:Operation[],of?:object}[]};
export type Cell={id:string,column:Binding,raw:string,base:string,error?:string,creating?:Entity,value?:Ref|string|{collection:string,id:string}};
export type Paste={base:string,text:string,category:string,header?:boolean,mapping?:{layout:string,keys:string[]}};
export type RowDraft={
  owner?:string,viewId?:string,category?:string,
  cell?:Cell,paste?:Paste,config?:{base:string,view:TableView},focus?:{id:string,key:string,revision?:string}};
export const rowKey=(project:string,owner?:string,view?:string)=>JSON.stringify([project,owner,view]);
export const nameColumn={key:'name',label:'Name',type:'text'};
export const orderColumn={key:'order',label:'Order',type:'number'};
export const categoryColumn={key:'category',label:'Category',type:'category'};
export function editors(type:string){
  if(type==='text')return ['text','date','sql'];
  if(type==='boolean')return ['boolean','key'];
  if(type==='number')return ['number','integer'];
  return [type];
}
export function binding(item:EditField):Binding{
  return {origin:item.ref.id,key:item.field.key,label:item.field.name,type:item.field.type,definition:item.field};
}
export const isReference=(column:Column)=>column.type==='reference'||column.type==='relation';
export const keyOf=(column:Column)=>column.type==='relation'?'relation:'+column.key:column.origin?column.origin+'/'+column.key:column.key;
export const builtin=(column:Column)=>column.type!=='relation'&&!column.origin&&['name','order','category'].includes(column.key);
export function isView(value:unknown):value is TableView{
  const view=value as TableView;
  return !!view&&typeof view.id==='string'&&typeof view.name==='string'&&typeof view.category==='string'&&
    ['category','related','children'].includes(view.source)&&isColumns(view.columns);
}
export function isColumns(columns:unknown):columns is Column[]{
  return Array.isArray(columns)&&columns.length<=50&&columns.every(c=>c&&typeof c.key==='string'&&
    typeof c.type==='string'&&typeof c.label==='string'&&(c.origin===undefined||typeof c.origin==='string'));
}

function coerce(column:Binding,raw:string){
  const value=raw.trim();
  if(!value){
    if(column.key==='name'&&builtin(column))throw Error('Name is required.');
    if(column.definition?.required&&column.definition.default===undefined)throw Error('A value is required.');
    return;
  }
  switch(column.type){
    case 'integer':case 'number':{
      const n=Number(value);
      if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)||!Number.isFinite(n))throw Error('Enter a number.');
      if(column.type==='integer'&&!Number.isSafeInteger(n))throw Error('Enter a whole number.');
      const {min,max}=column.definition??{};
      if(min!==undefined&&n<Number(min))throw Error('Minimum is '+min+'.');
      if(max!==undefined&&n>Number(max))throw Error('Maximum is '+max+'.');
      return n;
    }
    case 'decimal':
      if(!/^-?\d+(\.\d+)?$/.test(value))throw Error('Enter a decimal number.');
      return value;
    case 'key':case 'boolean':
      if(/^(yes|true|да|1|✓|pk)$/i.test(value))return true;
      if(/^(no|false|нет|0)$/i.test(value))return false;
      throw Error('Enter Yes or No.');
    case 'date':{
      const date=new Date(value);
      if(!/^\d{4}-\d\d-\d\d$/.test(value)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==value)
        throw Error('Use a valid date in YYYY-MM-DD format.');
      return value;
    }
    default:{
      if(column.definition?.options){
        const option=column.definition.options.find(o=>optionKey(o)===value||optionName(o)===value);
        if(!option&&column.definition.open)return value;
        if(!option)throw Error('Choose a listed option.');
        return optionKey(option);
      }
      return raw;
    }
  }
}

async function reference(client:SessionClient,project:string,base:string,text:string,rows:Entity[],open?:boolean):Promise<Ref|string|undefined>{
  if(!text)return;
  if(/^[a-z0-9][a-z0-9_-]{0,254}$/.test(text)){
    const result=await client.query({type:'page',ids:[text],fresh:true});
    if(result.revision!==base)throw Error('STALE_BASE');
    if(result.items[0])return result.items[0].ref;
  }
  const result=await client.query({type:'page',exactName:text,limit:2,fresh:true});
  if(result.revision!==base)throw Error('STALE_BASE');
  const matches=[...result.items.map(row=>row.ref),...rows.filter(row=>row.name===text).map(row=>({project,id:row.id}))];
  if(!matches.length&&open)return text;
  if(matches.length!==1)throw Error('Enter an entity ID or a unique name.');
  return matches[0];
}

function setValue(doc:Entity,column:Binding,value:unknown){
  if(column.type==='relation'){
    const edges=doc.relations??[];
    const existing=edges.filter(edge=>edge.type===column.key);
    if(existing.length>1)throw Error('Edit multiple relations in the entity editor.');
    const target=value as Ref|undefined;
    const old=existing[0];
    if(!target)return {relations:edges.filter(edge=>edge!==old)};
    if(old)return {relations:edges.map(edge=>edge===old?{...edge,target}:edge)};
    return {relations:[...edges,{...newEdge(),type:column.key,target}]};
  }
  if(builtin(column)){
    if(column.key==='category')throw Error('Change the category in the entity editor.');
    return {[column.key]:value};
  }
  const attributes={...doc.attributes,[column.key]:value};
  if(value===undefined)delete attributes[column.key];
  return {attributes};
}

// The same edit for the save queue, which reads the latest record itself.
export const withValue=(original:Entity,column:Column,value:unknown)=>
  documentForSave({ref:{project:'',id:original.id},base:'',original,patch:setValue(original,column,value),undo:[],redo:[]}) as Entity;
export async function editRow(client:SessionClient,project:string,cell:Cell):Promise<Change>{
  const {id,base,raw,column,creating}=cell;
  const ref={project,id};
  const value=isReference(column)||column.type==='image'||column.type==='file'?cell.value:coerce(column,raw);
  const original=creating??await readDocument(client,ref,base) as Entity;
  if(original.kind!=='entity')throw Error('Row unavailable.');
  const patch=setValue(original,column,value);
  const doc=documentForSave({ref,base,original,patch,undo:[],redo:[]});
  return {ops:[{op:'put',doc}],undo:[creating?{op:'remove',id}:{op:'put',doc:original}]};
}
export function newRow(category:string,parent?:string):Entity{
  return {lore:2,kind:'entity',id:'ent-'+crypto.randomUUID(),category,parent,body:'',name:''};
}

// Validate and allocate every ID before resolving references. A later row
// can be a target and duplicate names are ambiguous regardless of position.
export async function pasteRows(client:SessionClient,project:string,base:string,category:string,parent:string|undefined,
  cells:string[][],columns:(Binding|undefined)[],header:boolean):Promise<Change>{
  if(!cells.length||cells.length>50)throw Error('Import between 1 and 50 rows.');
  const keys=columns.map(c=>c&&keyOf(c)).filter(Boolean);
  if(keys.length!==new Set(keys).size)throw Error('Map each field only once.');
  const name=columns.findIndex(c=>c&&keyOf(c)==='name');
  if(name<0)throw Error('Map a column to Name.');
  const rows=cells.map(row=>({...newRow(category,parent),name:row[name]?.trim()??''}));
  const refs=new Map<string,Promise<Ref|string|undefined>>();
  for(const [i,row] of rows.entries()){
    for(const [j,column] of columns.entries()){
      if(!column)continue;
      const raw=cells[i][j]??'';
      try{
        const open=!!column.definition?.open,known=open+raw;
        if(isReference(column)&&!refs.has(known))refs.set(known,reference(client,project,base,raw,rows,open));
        const value=isReference(column)?await refs.get(known):coerce(column,raw);
        Object.assign(row,setValue(row,column,value));
      }catch(e){throw Error('Row '+(i+(header?2:1))+' · '+column.label+' — '+(e as Error).message)}
    }
  }
  return {ops:rows.map(doc=>({op:'put',doc})),undo:rows.map(({id})=>({op:'remove',id}))};
}
