import {createContext,useContext,useEffect,useState} from 'react';
import type {Query,Ref,ResponseFor,SessionClient,Summary} from '../host';
import {useSchema,useNames} from '../schema/controls';
import {Button} from '../kit/Controls';
import type {Cell,Change,Paste,RowDraft} from '../views/rowModel';
import type {Drafts} from './Drafts';
import type {Camera,Layout} from '../views/layout';

export type Point={x:number,y:number};
export type View='Graph'|'Table'|'Wiki';
export type Workspace={
  openWorkspace:(ref?:Ref)=>void,refreshWorkspace:()=>void,client:SessionClient,readerVersion:number,selection?:string,view:View,records:Summary[],drafts:Drafts,busy:boolean,error:string,
  placementKey?:string,onSelect:(id?:string,view?:View,placementKey?:string)=>void,
  edit:(id:string,field?:string,placementKey?:string)=>void,addRelation:(id:string,placementKey?:string,target?:string)=>void,
  create:(parent?:string,point?:Point)=>void,createCategory:()=>void,
  layout:Layout,camera:Camera,trail:string[],
  positions:Map<string,Point>,place:(id?:string,point?:Point)=>void,
  back:()=>void,save:()=>void,discard:()=>void,remove:()=>void,search:(query:string)=>void,notice:(text:string)=>void,
  focus?:string,
  tableViews:Map<string,string>,chooseView:(owner:string,id:string)=>void,
  rowDrafts:Map<string,RowDraft>,stageRows:(key:string,patch:Partial<RowDraft>,expected?:Cell|Paste)=>void,
  writeRows:(key:string,base:string,build?:()=>Promise<Change>)=>Promise<string>,canUndoRows:(key:string)=>boolean
};
export const WorkspaceContext=createContext<Workspace>(null!);
export const useWorkspace=()=>useContext(WorkspaceContext);

// Group identical in-flight requests (including all edges sharing a shape).
// Keep headroom for the host's 32-request limit when a page has many types.
// Results have no cache beyond the mounting consumers.
class Reads {
  private pending=new Map<string,{controller:AbortController,promise:Promise<unknown>,users:number}>();
  private active=0;
  private waiting:(()=>void)[]=[];
  private async run<T>(load:()=>Promise<T>){
    if(this.active>=8)await new Promise<void>(resolve=>this.waiting.push(resolve));
    else this.active++;
    try{return await load()}
    finally{
      const next=this.waiting.shift();
      if(next)next();else this.active--;
    }
  }
  read<T>(key:string,load:(signal:AbortSignal)=>Promise<T>){
    let request=this.pending.get(key);
    if(!request){
      const controller=new AbortController();
      const promise=this.run(()=>load(controller.signal)).finally(()=>{
        if(this.pending.get(key)?.controller===controller)this.pending.delete(key);
      });
      request={controller,promise,users:0};
      this.pending.set(key,request);
    }
    const entry=request;
    entry.users++;
    return {promise:entry.promise as Promise<T>,release:()=>{
      if(--entry.users===0&&this.pending.get(key)===entry){
        this.pending.delete(key);
        entry.controller.abort();
      }
    }};
  }
}
const pools=new WeakMap<SessionClient,Reads>();

// Never show a previous selection's reply while waiting on a new ref, page,
// revision or permission. Distinct lists have independent cancellation scopes.
export function useRequest<Q extends Query>(query:Q|undefined,attempt=0,session?:SessionClient) {
  const {client:context,base,editable}=useSchema();
  const client=session??context;
  const [result,setResult]=useState<{key:string,data?:ResponseFor<Q>,error?:string}>();
  const {readerVersion}=useWorkspace();
  const key=JSON.stringify([query,base,editable,readerVersion,attempt]);
  useEffect(()=>{
    if(!query||!client)return;
    const pool=pools.get(client)??new Reads();
    pools.set(client,pool);
    const {promise,release}=pool.read(key,signal=>client.query(query,signal));
    let current=true;
    promise.then(data=>{
      if(current&&data.revision===base)setResult({key,data});
    },e=>{
      if(current)setResult({key,error:String(e)});
    });
    return ()=>{current=false;release()};
  },[key,client]);
  return result?.key===key?result:undefined;
}
export function useWindow<Q extends Query & {cursor?:string|null}>(query:Q|undefined) {
  const {base}=useSchema();
  const {readerVersion}=useWorkspace();
  const key=JSON.stringify([query,base,readerVersion]);
  const [state,set]=useState<{key:string,trail:string[]}>();
  const trail=state?.key===key?state.trail:[];
  const [attempt,retry]=useState(0);
  const result=useRequest(query&&{...query,cursor:trail.at(-1)},attempt);
  const next=result?.data&&'next' in result.data?result.data.next:null;
  useEffect(()=>{
    if(trail.length&&result?.error?.includes('CURSOR_EXPIRED'))set({key,trail:[]});
  },[key,trail.length,result?.error]);
  return {data:result?.data,error:result?.error,retry:()=>retry(n=>n+1),
    previous:trail.length?()=>set({key,trail:trail.slice(0,-1)}):undefined,
    next:next?()=>set({key,trail:[...trail,next]}):undefined};
}
export function More({previous,next,label}:{previous?:()=>void,next?:()=>void,label:string}){
  return previous||next?<div className="lk-pages">
    <Button disabled={!previous} aria-label={'Previous '+label} onClick={previous}>Previous</Button>
    <Button disabled={!next} aria-label={'Next '+label} onClick={next}>Next</Button>
  </div>:null;
}
export function useFields(owner?:string,ids?:string[],compact=false,seek?:string,source?:string) {
  const {editable}=useSchema();
  const [ignored,setIgnored]=useState<string>();
  const anchor=seek===ignored?undefined:seek;
  const page=useWindow(editable&&owner?{type:'editFields',owner,ids,compact,seek:anchor,source} as const:undefined);
  return {...page,previous:page.previous??(page.data?.start&&anchor?()=>setIgnored(anchor):undefined)};
}
export function useFaces(ids:string[]){
  const {editable}=useSchema();
  const first=useRequest(editable&&ids.length?{type:'faces',ids:ids.slice(0,100)}:undefined);
  const second=useRequest(editable&&ids.length>100?{type:'faces',ids:ids.slice(100,200)}:undefined);
  return {faces:new Map([...(first?.data?.items??[]),...(second?.data?.items??[])].map(item=>[item.ref.id,item])),
    loading:editable&&(ids.length>0&&!first||ids.length>100&&!second)};
}

export const recordId=/^(?:cat|ent)-[0-9a-f]{8}-[0-9a-f-]{27}$/;
// Values can point at records by reference or by a bare ID. People read names.
export function useLabels(values:unknown[]) {
  const {project,editable}=useSchema();
  const target=(value:unknown)=>typeof value==='string'?value:
    value&&typeof value==='object'&&'id' in value&&'project' in value&&value.project===project&&typeof value.id==='string'?value.id:undefined;
  const ids=[...new Set(values.flatMap(value=>{
    const id=target(value);
    return id&&(typeof value!=='string'||recordId.test(id))?[id]:[];
  }))].slice(0,50);
  const categories=useNames('category',ids.filter(id=>id.startsWith('cat-')));
  const pages=useRequest(editable&&ids.length?{type:'page',ids}:undefined);
  const names=new Map(pages?.data?.items.flatMap(item=>item.name?[[item.ref.id,item.name] as const]:[]));
  return (value:unknown)=>{
    const id=target(value);
    return id===undefined||!ids.includes(id)?undefined:names.get(id)??categories.get(id);
  };
}
