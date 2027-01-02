import {useEffect,useMemo,useRef,useState} from 'react';
import {readDocument,type EditField,type Header,type Operation,type Ref} from '../host';
import {settled,useKept,useRequest,useWorkspace} from '../entities/data';
import {resolveType} from '../entities/Fields';
import {readCell} from '../entities/Properties';
import {useSchema} from '../schema/controls';
import {apply,convert,followed,spanOf,type Drawing,type FieldLink,type Patch,type Shape,type Unit} from './model';

type Doc=Header & {body:string};
export type Change={id:string,change:(doc:Doc)=>Doc};
export type Size={value?:number,unit?:string,name:string,field:EditField['field']};
const none:Drawing={unit:'m'};
export const sizeKey=({ref,path}:FieldLink)=>ref.id+'/'+path.join('/');

// A drawing with the edits that are still on their way to its file.
export function useDrawing(id:string){
  const {client,update,write,notice}=useWorkspace(),{project}=useSchema();
  const read=useRequest({type:'sheet',ref:{project,id}}),sheet=useKept(read?.data,project+'/'+id,read?.error)?.sheet;
  const [waiting,wait]=useState<{patch:Patch,done:boolean}[]>([]);
  // The file has caught up with every edit that was written before it was read.
  useEffect(()=>{if(read?.data)wait(old=>old.some(item=>item.done)?old.filter(item=>!item.done):old)},[read?.data]);
  const stored=sheet?.drawing??none;
  const drawing=useMemo(()=>waiting.reduce((now,{patch})=>apply(now,patch),stored),[stored,waiting]);
  const latest=useRef(drawing);latest.current=drawing;
  const sizes=useSizes(drawing.shapes);
  async function save(wanted:Patch,{records=[],create=[]}:{records?:Change[],create?:Doc[]}={}){
    const patch=wanted.put?{...wanted,put:followed(latest.current.shapes??[],wanted.put)}:wanted;
    const entry={patch,done:false},edits=new Map<string,Change['change']>();
    const also=({id,change}:Change)=>{const before=edits.get(id);edits.set(id,before?doc=>change(before(doc)):change)};
    // A size that speaks for a field takes the field along.
    for(const shape of patch.put??[])if(shape.type==='dimension'&&shape.field){
      const old=latest.current.shapes?.find(other=>other.id===shape.id),size=sizes.get(sizeKey(shape.field));
      if(!size||old&&old.field&&Math.abs(spanOf(old)-spanOf(shape))<1e-6)continue;
      const change=setSize(shape.field,size,spanOf(shape),drawing.unit);
      if(change)also(change);
    }
    records.forEach(also);
    latest.current=apply(latest.current,patch);
    // Edits of whole records are laid over the answer by the workspace, and a step back with them.
    // What is written with new records is shown here until the file is read again.
    const own=!!create.length||!client.coming;
    if(own)wait(old=>[...old,entry]);
    try{
      const redraw=(doc:Doc)=>({...doc,drawing:apply(doc.drawing as Drawing,patch)});
      if(!create.length)await update('page/'+id,[{id,change:redraw as never},...[...edits].map(([id,change])=>({id,change:change as never}))]);
      else await write('page/'+id,async base=>{
        const doc=await readDocument(client,{project,id},base) as Doc,ops:Operation[]=[],undo:Operation[]=[];
        const put=(next:Doc,old:Doc)=>{ops.push({op:'put',doc:next});undo.push({op:'put',doc:old})};
        put(redraw(doc),doc);
        for(const [id,change] of edits){const old=await readDocument(client,{project,id},base) as Doc;put(change(old),old)}
        for(const doc of create){ops.unshift({op:'put',doc});undo.push({op:'remove',id:doc.id})}
        return {ops,undo};
      });
      entry.done=true;
      return true;
    }catch(error){
      wait(old=>old.filter(item=>item!==entry));
      notice('Not saved. '+(error as Error).message);
      return false;
    }
  }
  return {sheet,missing:!sheet&&/NOT_FOUND/.test(read?.error??''),drawing,save,sizes};
}
export function setSize(link:FieldLink,size:Size,value:number,unit:Unit):Change|undefined{
  const next=convert(value,unit,size.unit??unit);
  if(next===undefined)return;
  const places=size.field.type==='integer'?0:size.field.precision??3,{value:stored,error}=readCell(String(Number(next.toFixed(places))),size.field);
  if(error)return;
  return {id:link.ref.id,change:doc=>({...doc,attributes:{...doc.attributes as object,[link.path[0]]:stored}})};
}

// Numbers of records, read together with their units.
export function useSizes(shapes:Shape[]=[]):Map<string,Size>{
  const refs=[...new Map(shapes.flatMap(shape=>shape.field?[[shape.field.ref.id,shape.field.ref]]:[])).values()].slice(0,40);
  return useNumbers(refs);
}
export function useNumbers(refs:Ref[]):Map<string,Size>{
  const {client,base,project}=useSchema(),key=JSON.stringify(refs.filter(ref=>ref.project===project).map(ref=>ref.id));
  const [sizes,set]=useState(new Map<string,Size>());
  useEffect(()=>{
    const ids:string[]=JSON.parse(key),stop=new AbortController();
    if(!ids.length||!client){set(old=>old.size?new Map():old);return}
    void settled(async()=>{
      const found=new Map<string,Size>(),{items}=await client.query({type:'page',ids},stop.signal);
      for(const item of items)if(item.category)for(let cursor:string|null|undefined;;){
        const page=await client.query({type:'editFields',owner:item.category,ids:[item.ref.id],cursor},stop.signal);
        for(const {field:raw,values} of page.items){
          const field=resolveType(raw,page.types) as EditField['field'];
          if(!['integer','number','decimal'].includes(field.type))continue;
          const value=values[item.ref.id]?.value;
          found.set(item.ref.id+'/'+field.key,{name:field.name,unit:field.unit,field,value:value===undefined||value===null||value===''?undefined:Number(value)});
        }
        if(!(cursor=page.next))break;
      }
      if(!stop.signal.aborted)set(found);
    }).catch(()=>{ /* The sizes stay as they were until the next revision. */ });
    return ()=>stop.abort();
  },[client,base,key]);
  return sizes;
}

// Names of all records on a drawing, a hundred at a time.
export function useRecordNames(shapes:Shape[]=[]){
  const {client,base,project}=useSchema(),key=JSON.stringify([...new Set(shapes.flatMap(shape=>shape.ref?.project===project?[shape.ref.id]:[]))].sort());
  const [names,set]=useState(new Map<string,string>());
  useEffect(()=>{
    const ids:string[]=JSON.parse(key),stop=new AbortController();
    if(!ids.length||!client)return;
    void settled(async()=>{
      const found=new Map<string,string>();
      for(let i=0;i<ids.length;i+=100){
        const page=await client.query({type:'page',ids:ids.slice(i,i+100),limit:100},stop.signal);
        for(const item of page.items)found.set(item.ref.id,item.name??'Untitled');
      }
      if(!stop.signal.aborted)set(found);
    }).catch(()=>{ /* Known names stay. */ });
    return ()=>stop.abort();
  },[client,base,key]);
  return names;
}
