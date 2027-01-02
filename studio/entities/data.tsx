import {createContext,useContext,useEffect,useRef,useState,useSyncExternalStore} from 'react';
import type {DefinitionKind,Face,Query,Ref,ResponseFor,SessionClient,Summary} from '../host';
import {useReadable,useSchema,useNames} from '../schema/controls';
import {Button} from '../kit/Controls';
import {useArriving} from '../kit/Arrival';
import type {Cell,Change,Paste,RowDraft} from '../views/rowModel';
import type {Drafts,Entity} from './Drafts';
import type {Camera,Layout} from '../views/layout';
import type {Page} from '../pages/types';

export type Point={x:number,y:number};
export type View='Graph'|'Table'|'Wiki'|'Page';
export type Workspace={
  openWorkspace:(ref?:Ref)=>void,refreshWorkspace:()=>void,client:SessionClient,readerVersion:number,selection?:string,view:View,records:Summary[],drafts:Drafts,busy:boolean,error:string,
  placementKey?:string,onSelect:(id?:string,view?:View,placementKey?:string)=>void,
  edit:(id:string,field?:string,placementKey?:string)=>void,addRelation:(id:string,placementKey?:string,target?:string)=>void,
  create:(parent?:string,point?:Point,category?:string,folder?:string)=>void,createCategory:(folder?:string)=>void,openSets:()=>void,editSchema:(kind:DefinitionKind,id?:string,field?:string)=>void,
  layout:Layout,camera:Camera,trail:string[],
  positions:Map<string,Point>,place:(id?:string,point?:Point)=>void,
  back:()=>void,save:()=>void,discard:()=>void,remove:()=>void,search:(query:string)=>void,notice:(text:string)=>void,
  focus?:string,ask?:number,hold:(token:object,typing:boolean)=>void,undo:()=>void,undone:number,canUndo:boolean,erase:(id:string)=>Promise<void>,folder?:string,openFolder:(id?:string,selection?:string)=>void,openSection:(id?:string)=>void,enter:(id?:string,area?:'lore'|'flow'|'tree')=>void,read:(id:string)=>void,title:string,drawn?:{id:string,of?:string},onDrawn:(drawing?:{id:string,of?:string})=>void,page?:Page,openPage:(page:Page,selection?:string)=>void,
  write:(key:string,build:(base:string)=>Promise<Change>|Change,done?:string)=>Promise<string>,
  update:(key:string,edits:{id:string,change:(doc:Entity)=>Entity}[])=>Promise<unknown>,
  written:()=>Promise<void>,asset:SessionClient['asset'],
  tableViews:Map<string,string>,chooseView:(owner:string,id:string)=>void,
  rowDrafts:Map<string,RowDraft>,stageRows:(key:string,patch:Partial<RowDraft>,expected?:Cell|Paste)=>void,
  writeRows:(key:string,base:string,build?:()=>Promise<Change>,quiet?:boolean)=>Promise<string>,canUndoRows:(key:string)=>boolean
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
// The project is between two revisions. Nobody lost access, so ask again
// shortly and leave the last answer on screen.
export const passing=(error:unknown)=>/INDEX_PENDING|BUSY|STALE_BASE/.test(String(error));
// Only what stays wrong is worth telling a person.
export const lasting=(error?:string)=>error&&!passing(error)?error:undefined;
// Work a person asked for waits out a save in progress instead of failing.
export async function settled<T>(job:()=>Promise<T>):Promise<T>{
  // A large project takes its time. A conflict that stays is a real one, so it is told soon.
  for(let tries=0,waited=0;;tries++)try{return await job()}
  catch(e){
    if(!passing(e)&&!/CONFLICT/.test(String(e))||waited>=(passing(e)?30_000:4000))throw e;
    const pause=tries<20?100:500;
    waited+=pause;
    await new Promise(done=>setTimeout(done,pause));
  }
}
// A suggestion changes nothing in the project, so the revision does not tell of a new one.
const apart=(query:Query)=>query.type==='proposals';
const readKey=(query:Query|undefined,base:string,open:boolean,reader:number,attempt=0)=>JSON.stringify([query,base,open,reader,attempt]);
function poolOf(client:SessionClient){
  const pool=pools.get(client)??new Reads();
  pools.set(client,pool);
  return pool;
}
// Asks before anybody needs it. A page that wants the same meanwhile joins in.
export function readAhead(client:SessionClient,queries:Query[],base:string,reader:number){
  const jobs=queries.filter(query=>!client.answers?.recall(query,base)).map(query=>{
    const job=poolOf(client).read(readKey(query,base,true,reader),signal=>client.query(query,signal));
    job.promise.catch(()=>{});
    return job;
  });
  return ()=>{for(const job of jobs)job.release()};
}
export function useRequest<Q extends Query>(query:Q|undefined,attempt=0,session?:SessionClient) {
  const {client:context,base,editable,refreshing,news}=useSchema();
  const client=session??context;
  const [result,setResult]=useState<{key:string,data?:ResponseFor<Q>,error?:string}>();
  const {readerVersion}=useWorkspace();
  // A save pauses editing for a moment and takes no access away. Nothing is asked twice for it.
  const key=readKey(query,base,editable||!!refreshing,readerVersion,attempt)+(query&&apart(query)?'#'+news:'');
  const recall=()=>query&&!attempt?client?.answers?.recall(query,base):undefined;
  useEffect(()=>{
    if(!query||!client)return;
    const known=recall();
    if(known){setResult({key,data:known});return}
    const pool=poolOf(client);
    let current=true,timer:ReturnType<typeof setTimeout>,tries=0,release=()=>{};
    const read=()=>{
      const job=pool.read(key,signal=>client.query(query,signal));
      release=job.release;
      job.promise.then(data=>{
        if(!current)return;
        if(data.revision===base){setResult({key,data});return}
        // It speaks of the revision before or after this one. Nobody else would ask again.
        if(tries<30){job.release();release=()=>{};timer=setTimeout(read,Math.min(1000,120*++tries))}
      },e=>{
        if(!current)return;
        setResult({key,error:String(e)});
        if(passing(e)){job.release();release=()=>{};timer=setTimeout(read,Math.min(1000,120*++tries))}
      });
    };
    read();
    return ()=>{current=false;clearTimeout(timer);release()};
  },[key,client]);
  const own=result?.key===key?result:undefined,known=own?undefined:recall(),answer=own??(known&&{key,data:known});
  useArriving(!!query&&!!client&&(!answer||!!answer.error&&passing(answer.error)));
  const data=useLaid(client,query,answer?.data);
  return answer&&data!==answer.data?{...answer,data}:answer;
}
const silent=()=>()=>{};
// What was answered, with the edits of this window over it.
export function useLaid<T extends object>(client:SessionClient|undefined,query:Query|undefined,answer:T|undefined){
  const coming=client?.coming,look=()=>coming&&query&&answer?coming.lay(query,answer):answer;
  return useSyncExternalStore(coming?.subscribe??silent,look);
}
// A commit refreshes the project, and for that moment nothing is editable.
// Keep inline controls open through it. A lasting loss of access closes them.
export function useSteady(value:boolean,delay=2500){
  const [steady,set]=useState(value),{refreshing,readable,editable}=useSchema();
  // Who chose to only read sees the tools go at once.
  const reading=!!readable&&!editable;
  useEffect(()=>{
    if(value){set(true);return}
    if(reading){set(false);return}
    if(refreshing)return;
    const timer=setTimeout(()=>set(false),delay);
    return ()=>clearTimeout(timer);
  },[value,refreshing,reading,delay]);
  return value||steady&&!reading;
}
// A saved edit replaces the whole revision. Keep the open page mounted until
// the same question has a new answer. A refusal or another subject drops it.
export function useKept<T>(value:T|undefined,scope:string,error?:string):T|undefined{
  const last=useRef<{scope:string,value:T}>(undefined);
  if(error&&!passing(error)||last.current&&last.current.scope!==scope)last.current=undefined;
  if(value!==undefined)last.current={scope,value};
  const shown=value??last.current?.value,coming=useSchema().client?.coming;
  return useSyncExternalStore(coming?.subscribe??silent,()=>coming?coming.again(shown):shown);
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
// A board shows everything at once, so its pages are read until the last one.
export function useAll<Q extends Query & {cursor?:string|null}>(query:Q){
  const {client,base}=useSchema(),{readerVersion}=useWorkspace(),key=JSON.stringify([query,base,readerVersion]);
  const [state,set]=useState<{key:string,data?:ResponseFor<Q>,error?:string}>();
  useEffect(()=>{
    if(!client||!base)return;
    const stop=new AbortController();
    void settled(async()=>{
      const items:unknown[]=[];
      for(let cursor:string|null|undefined;;){
        const page=await client.query({...query,cursor},stop.signal) as unknown as {items:unknown[],next?:string|null};
        if(stop.signal.aborted)return;
        items.push(...page.items);
        if(!(cursor=page.next)){set({key,data:{...page,items} as unknown as ResponseFor<Q>});return}
      }
    }).catch(error=>{if(!stop.signal.aborted)set({key,error:String(error)})});
    return ()=>stop.abort();
  },[client,key]);
  useArriving(!!client&&!!base&&state?.key!==key);
  return state?.key===key?state:undefined;
}
export function More({previous,next,label}:{previous?:()=>void,next?:()=>void,label:string}){
  return previous||next?<div className="lk-pages">
    <Button disabled={!previous} aria-label={'Previous '+label} onClick={previous}>Previous</Button>
    <Button disabled={!next} aria-label={'Next '+label} onClick={next}>Next</Button>
  </div>:null;
}
export function useFields(owner?:string,ids?:string[],compact=false,seek?:string,source?:string) {
  const readable=useReadable();
  const [ignored,setIgnored]=useState<string>();
  const anchor=seek===ignored?undefined:seek;
  const page=useWindow(readable&&owner?{type:'editFields',owner,ids,compact,seek:anchor,source} as const:undefined);
  return {...page,previous:page.previous??(page.data?.start&&anchor?()=>setIgnored(anchor):undefined)};
}
export function useFaces(ids:string[]){
  // During a save the answer is only late.
  const {refreshing}=useSchema(),readable=useReadable()||!!refreshing;
  const read=useRequest(readable&&ids.length?{type:'faces',ids}:undefined);
  const kept=useRef<{ids:string,items:Face[]}>(undefined);
  const key=JSON.stringify(ids),items=read?.data?.items??[];
  // Graph colors and names would blink while a save settles.
  if(items.length)kept.current={ids:key,items};
  else if(!readable||kept.current?.ids!==key||read&&!passing(read.error))kept.current=undefined;
  return {faces:new Map((kept.current?.items??items).map(item=>[item.ref.id,item])),
    loading:readable&&ids.length>0&&(!read||passing(read.error))};
}

export const recordId=/^(?:cat|ent)-[0-9a-f]{8}-[0-9a-f-]{27}$/;
// Values can point at records by reference or by a bare ID. People read names.
export function useLabels(values:unknown[]) {
  const {project}=useSchema(),readable=useReadable();
  const target=(value:unknown)=>typeof value==='string'?value:
    value&&typeof value==='object'&&'id' in value&&'project' in value&&value.project===project&&typeof value.id==='string'?value.id:undefined;
  const ids=[...new Set(values.flatMap(value=>{
    const id=target(value);
    return id&&(typeof value!=='string'||recordId.test(id))?[id]:[];
  }))].slice(0,50);
  const categories=useNames('category',ids.filter(id=>id.startsWith('cat-')));
  const pages=useRequest(readable&&ids.length?{type:'page',ids}:undefined);
  const names=new Map(pages?.data?.items.flatMap(item=>item.name?[[item.ref.id,item.name] as const]:[]));
  const qualified=useQualified(pages?.data?.items??[]);
  const items=new Map(pages?.data?.items.map(item=>[item.ref.id,item]));
  const foreign=[...new Map(values.flatMap(value=>value&&typeof value==='object'&&'id' in value&&'project' in value&&value.project!==project&&
    typeof value.id==='string'&&typeof value.project==='string'?[[value.project+'/'+value.id,{project:value.project,id:value.id}] as const]:[])).values()].slice(0,50);
  const others=useRequest(foreign.length?{type:'workspaceLabels',refs:foreign}:undefined)?.data?.items;
  return (value:unknown)=>{
    const id=target(value);
    if(id!==undefined)return !ids.includes(id)?undefined:names.has(id)?qualified(items.get(id)!):
      // Never the raw id: nothing while the name is on its way.
      categories.get(id)??(typeof value==='object'?pages?.data?'Missing record':'':undefined);
    if(!value||typeof value!=='object'||!('id' in value)||!('project' in value))return undefined;
    const at=foreign.findIndex(ref=>ref.id===value.id&&ref.project===value.project),found=others?.[at];
    return at<0?undefined:found?.state==='ready'&&found.name||'Linked record';
  };
}

// Many tables have a column called id. Put the owner in front of a name only
// where the category reads as a column of something else.
export function useQualified(items:Summary[]){
  const {project}=useSchema();
  const {faces}=useFaces([...new Set(items.map(item=>item.ref.id))]);
  const inner=items.filter(item=>item.parent&&faces.get(item.ref.id)?.presentation?.kind==='column');
  const ids=[...new Set(inner.map(item=>item.parent!))].slice(0,100);
  const page=useRequest(ids.length?{type:'page',ids}:undefined);
  const owners=useKept(page?.data,JSON.stringify([project,ids]),page?.error);
  const names=new Map(owners?.items.map(item=>[item.ref.id,item.name]));
  const parents=new Map(inner.map(item=>[item.ref.id,names.get(item.parent!)]));
  return (item:Summary)=>{const owner=parents.get(item.ref.id);return (owner?owner+'.':'')+(item.name??'Untitled')};
}
