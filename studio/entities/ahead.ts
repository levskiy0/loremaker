import {useEffect} from 'react';
import type {Query} from '../host';
import {useSchema} from '../schema/controls';
import {boundKeys,layoutOf} from '../presentations/model';
import {readAhead,useWorkspace} from './data';

// A pointer that only passes by asks for nothing.
const pause=50;
// What the panel and the graph ask about a record once it is chosen. Each
// question is worded exactly as they word it, so they find its answer.
function questions(project:string,id:string,category?:string,keys:string[]=[]):Query[]{
  const ref={project,id};
  return [{type:'get',ref},{type:'section',ref},{type:'neighbors',ref,depth:1},{type:'page',parent:id,ordered:true},{type:'drawings',ref},
    ...category?[{type:'editFields',owner:category,ids:[id],compact:false} satisfies Query]:[],
    ...category&&keys.length?[{type:'editFields',owner:category,ids:[id],keys:keys.slice(0,50)} satisfies Query]:[],
    {type:'neighbors',ref,depth:2,includeContainment:true}];
}
// Reads a record while the pointer rests on it, before the click.
export function useAhead(id?:string){
  const {client,base,project,editable,refreshing}=useSchema(),{readerVersion,selection}=useWorkspace();
  useEffect(()=>{
    if(!id||id===selection||!client?.answers||!base||!editable||refreshing)return;
    let leave:(()=>void)|undefined;
    const timer=setTimeout(()=>{
      const {item,face}=client.answers!.known(id);
      leave=readAhead(client,questions(project,id,item?.category,boundKeys(layoutOf(face))),base,readerVersion);
    },pause);
    return ()=>{clearTimeout(timer);leave?.()};
  },[id,client,base,project,editable,!!refreshing,readerVersion,selection]);
}
