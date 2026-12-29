import type {Attribute,Definition} from './schema/model';
import type {Shape} from './editor/Appearance';

// The renderer can address records only within its host-issued session. It never
// selects filesystem paths, sends credentials to another origin or acquires grants.
export type Ref = {project:string,id:string};
export type Resolved = {state:'ready',ref:Ref,kind:'entity'|'project'|'sheet',name?:string,projectName?:string,body?:string,next?:string|null} |
  {state:'ambiguous'|'denied'|'unavailable',reason?:'missing'|'unsupported'};
export type Attachment = {ref:Ref,state:'ready'|'ambiguous'};
export type Summary = {ref:Ref,name?:string,category?:string,parent?:string|null,order?:number,children?:number,tags?:string[],icon?:string|null};
export type Scalar = string|number|boolean;
export type Predicate =
  {op:'all'|'any'|'none',clauses:Predicate[]} |
  {op:'eq',field:string,value:Scalar} |
  {op:'in',field:string,values:Scalar[]} |
  {op:'range',field:string,min?:number,max?:number} |
  {op:'tag',value:string} |
  {op:'descendant-of',category:string} |
  {op:'relation',type:string,direction?:'in'|'out',target?:Ref};
export type Cohort = {id?:string} & ({members:Ref[]}|{filter:Predicate});
export type GroupView = {groupBy:string,filter?:Predicate,cohort?:Cohort|string,cohorts?:(Cohort|string)[]};
export type Header = {lore:2,id:string,kind:string,name?:string,[key:string]:unknown};
export type Operation = {op:'put',doc:Header & {body:string}} |
  {op:'move',id:string,category:string,parent:string|null} | {op:'remove',id:string,acknowledgeBrokenShortcuts?:boolean};
export type FieldSummary = {ref:Ref,origin:string,name:string,key:string,type:string};
export type DefinitionKind = 'category'|'type'|'relation'|'field';
export type Value = {state:'valid'|'unset'|'missing_required'|'needs_review'|'unresolved',explicit:boolean,shared?:boolean,truncated?:boolean,value?:unknown,raw?:unknown};
export type EditField = {ref:Ref,origin:string,file:string,field:Attribute,resolvedDefault?:unknown,values:Record<string,Value>};
export type Face = {ref:Ref,category:string,categoryName:string,shape:Shape,parentShape?:Shape,ownShape?:Shape,
  color?:string,art?:number,symbol?:string,presentation?:Record<string,unknown>,renderer?:string,children?:string,zoomDetail?:string};
type Cursor = {cursor?:string|null};
export type Query = {requestId?:string,fresh?:boolean} & (
  {type:'manifest',retry?:boolean} |
  ({type:'workspace',limit?:number} & Cursor) |
  {type:'workspaceDetach',project:string} |
  {type:'workspaceLabels',refs:Ref[]} |
  ({type:'workspaceResolve',ref:Ref,article?:boolean} & Cursor) |
  ({type:'workspacePage',project:string,targets?:string[],text?:string,limit?:number} & Cursor) |
  ({type:'editFields',owner:string,link?:string,keys?:string[],source?:string,ids?:string[],compact?:boolean,seek?:string} & Cursor) |
  {type:'faces',ids:string[],targets?:string[]} |
  ({type:'definitionFields',parent?:string,bundles?:string[]} & Cursor) |
  ({type:'members',cohort:Cohort|string,limit?:number} & Cursor) |
  {type:'aggregate',view:GroupView} |
  ({type:'definitions',kind:DefinitionKind|'cohort',text?:string,ids?:string[],limit?:number} & Cursor) |
  {type:'rowLinks',parents:string[]} | {type:'links',ids:string[]} |
  {type:'locateChild',ref:Ref,category?:string,ordered?:boolean,descending?:boolean} |
  {type:'folders'} |
  ({type:'page',children?:boolean,related?:string,exactName?:string,ordered?:boolean,descending?:boolean,category?:string,parent?:string|null,ids?:string[],seek?:string,limit?:number} & Cursor) |
  ({type:'search',targets?:string[],text?:string,category?:string,tags?:string[],limit?:number} & Cursor) |
  {type:'context',text:string,filters?:Record<string,unknown>,asOf?:string,receiver?:string,maxTokens?:number} |
  {type:'get',ref:Ref} |
  ({type:'section'|'impact',ref:Ref} & Cursor) |
  ({type:'neighbors',ref:Ref,depth?:1|2|3,direction?:'in'|'out'|'both',minWeight?:number,
    includeContainment?:boolean,includeNavigation?:boolean} & Cursor)
);
export type Status = {revision:string|null,stale:boolean,state:string,complete:boolean,docs?:number,title?:string,error?:string};
export type Manifest = Status & {version:2,project:string,editable:boolean};
export type Delta = Status & {workspaceChanged?:boolean,changedIds?:string[],removedIds?:string[],invalidatedIds?:string[],truncated?:boolean};
type Result = {revision:string,stale:boolean};
export type Page<T=Summary> = Result & {items:T[],next:string|null,complete:boolean,total:number|null};
export type Graph = Result & {nodes:Summary[],edges:{id:string,source:Ref,target:Ref,family:string,type?:string,weight?:number,note?:string}[],
  paths:Ref[][],next:string|null,complete:boolean,reason?:string,total:number|null};
type Aggregate = Result & {buckets:{id:Scalar,count:number,edges:number}[],
  pairs:{source:Scalar,target:Scalar,count:number}[],total:number|null,pending:boolean,truncated?:boolean};
type Responses = {
  rowLinks:Pick<Graph,'revision'|'stale'|'nodes'|'edges'|'complete'|'next'>,
  links:Pick<Graph,'revision'|'stale'|'nodes'|'edges'|'complete'|'next'>,
  locateChild:Result & {parent:string,order:number,cursor:string},
  members:Page & {filter?:Predicate}, aggregate:Aggregate,
  workspace:Page<Attachment>,workspaceDetach:Page<Attachment>,
  workspaceLabels:Result & {items:Resolved[]},
  workspaceResolve:Result & {resolved:Resolved,next:string|null},workspacePage:Page & {state:Resolved['state']},
  editFields:Page<EditField> & {links?:{target?:string[],rows:Record<string,{target?:Ref,locked?:boolean}>},types:Record<string,Definition>,name:string,target?:string[],start:number}, faces:Page<Face>,
  folders:Result & {items:{category:string,total:number}[],next:null,complete:boolean},
  manifest:Manifest, definitions:Page, definitionFields:Page<FieldSummary>, page:Page, search:Page<Summary & {excerpt:string}> & {truncated:boolean},
  context:Result & {status:string,evidence:unknown[],truncated:boolean,excluded:boolean},
  get:Result & {item:Summary & {kind:string},header?:Header,file?:string}, section:Omit<Page<string>,'total'>,
  neighbors:Graph,impact:Graph
};
export type ResponseFor<Q extends Query> = Responses[Q['type']] & {requestId:string};
export type Issue = {code:string,ref?:Ref,file?:string,path?:string,raw?:unknown};
export type Review = {reviewId:string,base:string,touchedPaths:string[],counts:Record<string,number>,
  blocking:Issue[],review:Issue[],preview:Ref[]};
type Receipt = {revision:string};
type Launcher = {
  attach?:(expected?:string)=>Promise<Attachment|null>,
  open:()=>Promise<unknown>,home:()=>Promise<boolean>,browser:()=>Promise<unknown>,
  dirty:(flag:boolean)=>void,onCommand:(fn:(name:string)=>void)=>()=>void
};
export interface SessionClient {
  desktop?:Launcher;
  query<Q extends Query>(query:Q,signal?:AbortSignal,slot?:string):Promise<ResponseFor<Q>>;
  preview(ops:Operation[],base:string,page?:{offset?:number,limit?:number}):Promise<Review>;
  commit(reviewId:string):Promise<Receipt>;
  cancel(requestId:string):Promise<boolean>;
  subscribe(fn:(event:Delta)=>void):()=>void;
  close():void;
}
type OperationName = 'query'|'preview'|'commit'|'cancel';
type Transport = Record<OperationName,(payload:unknown)=>Promise<unknown>> & {
  subscribe(fn:(data:unknown)=>void):()=>void
};
type Desktop = Launcher & {v2:Transport,load:()=>Promise<unknown>,render:()=>Promise<void>};
declare global {interface Window {loreDesktop?:Desktop}}

function check(ok:unknown):asserts ok {
  if (!ok) throw Error('INVALID_RESPONSE');
}
function record(value:unknown):value is Record<string,unknown> {
  return value!==null && typeof value==='object' && !Array.isArray(value);
}
const digest=(value:unknown)=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value);
function status(value:unknown):value is Status {
  return record(value) && typeof value.stale==='boolean' && typeof value.state==='string' &&
    typeof value.complete==='boolean' && (value.title===undefined||typeof value.title==='string') &&
    (digest(value.revision)||(!value.complete && value.revision===null));
}
function resolved(value:unknown,ref:Ref) {
  if(!record(value))return false;
  if(value.state!=='ready')return ['ambiguous','denied','unavailable'].includes(String(value.state));
  return record(value.ref)&&value.ref.project===ref.project&&value.ref.id===ref.id&&
    ['entity','project','sheet'].includes(String(value.kind))&&
    (value.projectName===undefined||typeof value.projectName==='string')&&
    (value.name===undefined||typeof value.name==='string')&&(value.body===undefined||typeof value.body==='string');
}
function validate(query:Query,id:string,value:unknown) {
  check(record(value) && value.requestId===id && typeof value.stale==='boolean');
  if (query.type==='manifest') {
    check(value.version===2 && typeof value.project==='string' && typeof value.editable==='boolean' && status(value));
    return;
  }
  check(digest(value.revision));
  if(query.type==='locateChild')check(typeof value.parent==='string'&&Number.isFinite(value.order)&&typeof value.cursor==='string');
  else if(query.type==='folders')check(Array.isArray(value.items)&&value.items.every(item=>record(item)&&typeof item.category==='string'&&Number.isInteger(item.total)));
  else if(query.type==='workspaceResolve')check(resolved(value.resolved,query.ref));
  else if(query.type==='workspaceLabels')check(Array.isArray(value.items)&&value.items.length===query.refs.length&&
    value.items.every((item,i)=>resolved(item,query.refs[i])));
  else if (query.type==='get') {
    check(record(value.item) && record(value.item.ref) && value.item.ref.id===query.ref.id &&
      value.item.ref.project===query.ref.project && typeof value.item.kind==='string');
    if (value.header!==undefined) check(record(value.header) && value.header.id===query.ref.id && value.header.kind===value.item.kind);
  } else if (query.type==='aggregate') {
    const count=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0;
    const scalar=(v:unknown)=>typeof v==='string'||typeof v==='boolean'||Number.isFinite(v);
    check(typeof value.pending==='boolean'&&(value.pending?value.total===null:count(value.total))&&
      Array.isArray(value.buckets)&&value.buckets.length<=100&&value.buckets.every(b=>record(b)&&
        scalar(b.id)&&count(b.count)&&count(b.edges))&&
      Array.isArray(value.pairs)&&value.pairs.length<=100&&value.pairs.every(p=>record(p)&&
        scalar(p.source)&&scalar(p.target)&&count(p.count)));
  } else if (query.type==='context') check(Array.isArray(value.evidence));
  else {
    if(query.type==='workspacePage')check(Array.isArray(value.items)&&value.items.every(item=>item?.ref?.project===query.project));
    if(query.type==='workspace'||query.type==='workspaceDetach')check(Array.isArray(value.items)&&
      value.items.every(item=>item?.ref?.project===item?.ref?.id&&['ready','ambiguous'].includes(item.state)));
    check(typeof value.complete==='boolean' && (value.next===null||typeof value.next==='string'));
    if (query.type==='editFields') check(record(value.types) && typeof value.name==='string' &&
      Array.isArray(value.items) && value.items.length<=50 && value.items.every(item=>record(item?.field)&&record(item.values)));
    if (query.type==='neighbors'||query.type==='impact'||query.type==='rowLinks'||query.type==='links') {
      check(Array.isArray(value.nodes) && value.nodes.length<=200 && Array.isArray(value.edges) && value.edges.length<=400);
    } else {
      check(Array.isArray(value.items) && value.items.length<=100 && value.items.every(item=>query.type==='section'?
        typeof item==='string':record(item) && record(item.ref) && typeof item.ref.id==='string' &&
        typeof item.ref.project==='string' && (item.name===undefined||typeof item.name==='string')));
    }
  }
}

function loopback(lifetime:AbortSignal):Transport {
  if (location.protocol!=='http:' || location.hostname!=='127.0.0.1' ||
      !['/studio/','/studio/index.html'].includes(location.pathname)) throw Error('ACCESS_DENIED');
  const key='lore.v2';
  const token=location.hash.slice(1)||sessionStorage.getItem(key);
  if (location.hash) history.replaceState(null,'',location.pathname);
  if (!token||!digest(token)) throw Error('ACCESS_DENIED');
  sessionStorage.setItem(key,token);
  const headers={Authorization:'Bearer '+token};
  const post=(op:OperationName)=>async(payload:unknown)=>{
    const response=await fetch('/api/v2/'+op,{method:'POST',headers:{...headers,'Content-Type':'application/json'},
      body:JSON.stringify(payload),signal:lifetime,redirect:'error',credentials:'omit'});
    if(response.status===401||response.status===403)throw Error('ACCESS_DENIED');
    const value=await response.json();
    if (!response.ok) throw Error(value.error||'SESSION_FAILED');
    return value;
  };
  async function events(fn:(value:unknown)=>void,signal:AbortSignal) {
    while (!signal.aborted) {
      try {
        const response=await fetch('/api/v2/events',{headers,signal,redirect:'error',credentials:'omit'});
        if (response.status===401||response.status===403) {fn({state:'forbidden',complete:false,revision:null,stale:false});return;}
        if (!response.ok || !response.body) throw Error('OFFLINE');
        const stream=response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer='';
        for (;;) {
          const {done,value}=await stream.read();
          if (done || signal.aborted) break;
          const frames=(buffer+value).split('\n\n');
          buffer=frames.pop()!;
          for (const frame of frames) if (frame.startsWith('data: ')) fn(JSON.parse(frame.slice(6)));
        }
      } catch { /* Reconnect for a fresh manifest after a dropped stream. */ }
      if (signal.aborted) return;
      fn({state:'offline',complete:false,revision:null,stale:false});
      await new Promise(resolve=>setTimeout(resolve,2000));
    }
  }
  return {query:post('query'),preview:post('preview'),commit:post('commit'),cancel:post('cancel'),
    subscribe(fn) {
      const stop=new AbortController();
      void events(fn,AbortSignal.any([lifetime,stop.signal]));
      return ()=>stop.abort();
    }};
}

export async function connectHost():Promise<SessionClient> {
  const lifetime=new AbortController();
  const desktop=window.loreDesktop;
  if (desktop) {
    const manifest=await desktop.load();
    check(record(manifest) && manifest.version===2 && status(manifest));
  }
  const transport=desktop?.v2??loopback(lifetime.signal);
  const pending=new Map<string,()=>void>();
  const selections=new Map<string,string>();
  const listeners=new Set<(delta:Delta)=>void>();
  let unsubscribe:(()=>void)|undefined;
  let subscription=0;
  function detach() {
    subscription++;
    unsubscribe?.();
    unsubscribe=undefined;
  }
  function active() {
    if (lifetime.signal.aborted) throw Error('CLOSED');
  }
  async function call(op:OperationName,payload:unknown) {
    active();
    const result=await transport[op](payload);
    active();
    return result;
  }
  function close(){
    if(lifetime.signal.aborted)return;
    listeners.clear();
    detach();
    lifetime.abort();
    for(const cancel of pending.values())cancel();
  }
  async function switchPage() {
    close();
    await desktop!.render();
  }
  return {
    desktop:desktop && {
      attach:desktop.attach,dirty:desktop.dirty,onCommand:desktop.onCommand,browser:desktop.browser,
      async open(){active();if(await desktop.open()) await switchPage();},
      async home(){active();if(!await desktop.home())return false;await switchPage();return true;}},
    async query<Q extends Query>(q:Q,signal?:AbortSignal,slot?:string) {
      active();
      const id=q.requestId??crypto.randomUUID();
      if(!id||id==='index'||id.length>128||pending.has(id)) throw Error('INVALID_QUERY');
      if(signal?.aborted) throw Error('ABORTED');
      if(slot) {
        pending.get(selections.get(slot)??'')?.();
        selections.set(slot,id);
      }
      let aborted=false;
      let stop!:()=>void;
      const cancelled=new Promise<never>((_,reject)=>{
        stop=()=>reject(Error(lifetime.signal.aborted?'CLOSED':'ABORTED'));
      });
      const cancel=()=>{
        if (aborted) return;
        aborted=true;
        stop();
        void transport.cancel({requestId:id}).catch(()=>{});
      };
      pending.set(id,cancel);
      signal?.addEventListener('abort',cancel,{once:true});
      try {
        const result=await Promise.race([call('query',{...q,requestId:id}),cancelled]);
        if(aborted || (slot && selections.get(slot)!==id)) throw Error('ABORTED');
        validate(q,id,result);
        return result as ResponseFor<Q>;
      } finally {
        pending.delete(id);
        if(slot && selections.get(slot)===id) selections.delete(slot);
        signal?.removeEventListener('abort',cancel);
      }
    },
    async preview(ops,base,page) {
      check(digest(base) && ops.length>0 && ops.length<=100);
      const value=await call('preview',{...page,ops,base});
      check(record(value) && value.base===base && digest(value.reviewId) && record(value.counts) &&
        typeof value.counts.blocking==='number' && Array.isArray(value.blocking));
      return value as Review;
    },
    async commit(reviewId) {
      check(digest(reviewId));
      const value=await call('commit',{reviewId});
      check(record(value) && digest(value.revision));
      return value as Receipt;
    },
    async cancel(requestId) {
      active();
      const cancel=pending.get(requestId);
      if(cancel) {cancel();return true;}
      const result=await call('cancel',{requestId});
      return record(result) && result.cancelled===true;
    },
    subscribe(listener) {
      active();
      listeners.add(listener);
      if(!unsubscribe){
        const current=++subscription;
        unsubscribe=transport.subscribe(value=>{
          if(current!==subscription||!status(value))return;
          if(value.state==='offline'||value.state==='forbidden') {
            for(const cancel of pending.values())cancel();
          }
          for(const fn of listeners)fn(value);
        });
      }
      return ()=>{
        listeners.delete(listener);
        if(!listeners.size)detach();
      };
    },
    close
  };
}

// A put replaces the complete Markdown document. Never truncate its article
// or combine chunks from different revisions while editing a header.
export async function readDocument(client:SessionClient,ref:Ref,base:string,signal?:AbortSignal) {
  const {header,revision}=await client.query({type:'get',ref,fresh:true},signal);
  if(!header) throw Error('ACCESS_DENIED');
  if(revision!==base) throw Error('STALE_BASE');
  let cursor:string|null=null, body='';
  do {
    const part:Responses['section']=await client.query({type:'section',ref,cursor,fresh:true},signal);
    if(part.revision!==base) throw Error('STALE_BASE');
    body+=part.items.join('');
    cursor=part.next;
  } while(cursor);
  return {...header,body};
}
