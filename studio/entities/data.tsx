import {createContext,useContext,useEffect,useState} from 'react';
import type {Query,ResponseFor,SessionClient,Summary} from '../host';
import {useSchema} from '../schema/controls';
import {Button} from '../kit/Controls';
import type {Drafts} from './Drafts';

export type View='Graph'|'Table'|'Wiki';
export type Workspace={
  client:SessionClient,selection?:string,view:View,records:Summary[],drafts:Drafts,busy:boolean,error:string,
  onSelect:(id?:string,view?:View)=>void,edit:(id:string,field?:string)=>void,create:(parent?:string)=>void,
  back:()=>void,save:()=>void,discard:()=>void,remove:()=>void,search:(query:string)=>void,notice:(text:string)=>void,
  focus?:string
};
export const WorkspaceContext=createContext<Workspace>(null!);
export const useWorkspace=()=>useContext(WorkspaceContext);

// Never show a previous selection's reply while waiting on a new ref, page,
// revision or permission. Distinct lists have independent cancellation scopes.
export function useRequest<Q extends Query>(query:Q|undefined) {
  const {client,base,editable}=useSchema();
  const [result,setResult]=useState<{key:string,data?:ResponseFor<Q>,error?:string}>();
  const key=JSON.stringify([query,base,editable]);
  useEffect(()=>{
    if(!query||!client)return;
    const controller=new AbortController();
    client.query(query,controller.signal).then(data=>{
      if(!controller.signal.aborted&&data.revision===base)setResult({key,data});
    },e=>{
      if(!controller.signal.aborted)setResult({key,error:String(e)});
    });
    return ()=>controller.abort();
  },[key,client]);
  return result?.key===key?result:undefined;
}
export function useWindow<Q extends Query & {cursor?:string|null}>(query:Q|undefined) {
  const {base}=useSchema();
  const key=JSON.stringify([query,base]);
  const [state,set]=useState<{key:string,trail:string[]}>();
  const trail=state?.key===key?state.trail:[];
  const result=useRequest(query&&{...query,cursor:trail.at(-1)});
  const next=result?.data&&'next' in result.data?result.data.next:null;
  return {data:result?.data,error:result?.error,
    previous:trail.length?()=>set({key,trail:trail.slice(0,-1)}):undefined,
    next:next?()=>set({key,trail:[...trail,next]}):undefined};
}
export function More({previous,next,label}:{previous?:()=>void,next?:()=>void,label:string}){
  return previous||next?<div className="lk-pages">
    <Button disabled={!previous} aria-label={'Previous '+label} onClick={previous}>Previous</Button>
    <Button disabled={!next} aria-label={'Next '+label} onClick={next}>Next</Button>
  </div>:null;
}
export function useFields(owner?:string,ids?:string[],compact=false,seek?:string) {
  const {editable}=useSchema();
  const [ignored,setIgnored]=useState<string>();
  const anchor=seek===ignored?undefined:seek;
  const page=useWindow(editable&&owner?{type:'editFields',owner,ids,compact,seek:anchor} as const:undefined);
  return {...page,previous:page.previous??(page.data?.start&&anchor?()=>setIgnored(anchor):undefined)};
}
export function useFaces(ids:string[]){
  const {editable}=useSchema();
  const first=useRequest(editable&&ids.length?{type:'faces',ids:ids.slice(0,100)}:undefined);
  const second=useRequest(editable&&ids.length>100?{type:'faces',ids:ids.slice(100,200)}:undefined);
  return new Map([...(first?.data?.items??[]),...(second?.data?.items??[])].map(item=>[item.ref.id,item]));
}
