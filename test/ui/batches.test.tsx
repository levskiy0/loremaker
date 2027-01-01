import '@testing-library/jest-dom/vitest';
import {cleanup,renderHook,waitFor} from '@testing-library/react';
import {useState} from 'react';
import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {useEditing} from '../../studio/entities/useEditing';
import {Unsaved} from '../../studio/entities/unsaved';
import type {Manifest,Operation,SessionClient} from '../../studio/host';
import type {Entity} from '../../studio/entities/Drafts';

// React draws on its own here, as in a browser: inside its own act() nothing is
// drawn until the end, and a save would wait for a page that cannot change.
const act=async(job:()=>unknown)=>{await job()};
const revisionOf=(n:number)=>String(n).padStart(64,'0');
const refused=(ops:Operation[])=>ops.some(op=>op.op==='put'&&(op.doc as Entity).name==='bad');
// A project in memory. A save takes a while, and the next revision is told after it.
function project(save=40){
  const docs=new Map<string,Record<string,unknown>>(['a','b'].map(id=>[id,{lore:2,kind:'entity',id,name:id,category:'c',body:'',order:0}]));
  const commits:Operation[][]=[],reviews=new Map<string,Operation[]>();
  let at=1,tell:(n:number)=>void=()=>{},stuck=false;
  const client={
    query:async(q:{type:string,ref?:{id:string},ids?:string[]})=>{
      const doc=docs.get(q.ref?.id??''),revision=revisionOf(at);
      if(q.type==='get'){if(!doc)throw Error('NOT_FOUND');const {body:_,...header}=doc;return {revision,header:structuredClone(header)}}
      if(q.type==='section')return {revision,items:[doc!.body],next:null};
      return {revision,items:(q.ids??[]).filter(id=>docs.has(id)).map(id=>({ref:{project:'p',id}})),next:null};
    },
    preview:async(ops:Operation[],base:string)=>{
      if(base!==revisionOf(at))throw Error('STALE_BASE');
      const reviewId='r'+reviews.size;reviews.set(reviewId,ops);
      return {reviewId,base,counts:{blocking:refused(ops)?1:0,review:0},blocking:refused(ops)?[{code:'INVALID_VALUE'}]:[]};
    },
    commit:async(id:string)=>{
      await new Promise(done=>stuck?0:setTimeout(done,save));
      const ops=reviews.get(id)!;commits.push(ops);
      for(const op of ops)if(op.op==='put')docs.set(op.doc.id,structuredClone(op.doc) as never);else docs.delete(op.id);
      at++;
      const now=at;setTimeout(()=>tell(now),20);
      return {revision:revisionOf(at)};
    }
  } as unknown as SessionClient;
  const notice=vi.fn();
  const open=()=>renderHook(()=>{
    const [n,set]=useState(at);
    tell=set;
    return useEditing(client,{project:'p',revision:revisionOf(n),complete:true,stale:false,editable:true} as Manifest,true,notice);
  });
  return {docs,commits,open,notice,hang:()=>{stuck=true},heal:()=>{stuck=false},outside:(id:string,patch:object)=>{docs.set(id,{...docs.get(id),...patch});at++}};
}
const named=(name:string)=>(doc:Entity):Entity=>({...doc,name});
const more=(doc:Entity):Entity=>({...doc,order:(doc.order??0)+1});

// Locks as a browser keeps them. A closed window gives its own back.
let held:Map<string,()=>void>;
const crash=()=>{for(const release of [...held.values()])release();held.clear()};
beforeEach(()=>{
  (globalThis as {IS_REACT_ACT_ENVIRONMENT?:boolean}).IS_REACT_ACT_ENVIRONMENT=false;
  held=new Map();localStorage.clear();
  Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(name:string,a:unknown,b?:unknown)=>{
    const job=(b??a) as (lock:unknown)=>unknown;
    if(held.has(name))return (a as {ifAvailable?:boolean}).ifAvailable?job(null):new Promise(()=>{});
    let end=()=>{};
    held.set(name,()=>end());
    try{return await Promise.race([job({name}),new Promise<void>(done=>{end=done})])}finally{held.delete(name)}
  }}});
});
afterEach(async()=>{cleanup();await new Promise(done=>setTimeout(done,80));delete (navigator as {locks?:unknown}).locks});

test('ten quick edits make two writes, and each of them can be undone alone',async()=>{
  const {docs,commits,open}=project(),{result}=open();
  await act(async()=>{
    const edits=Array.from({length:10},async(_,i)=>{await new Promise(done=>setTimeout(done,i*2));return result.current.update('k',[{id:i%2?'b':'a',change:more}])});
    await Promise.all(edits);
  });
  expect(commits.length).toBeLessThanOrEqual(2);
  expect([docs.get('a')!.order,docs.get('b')!.order]).toEqual([5,5]);
  await act(async()=>{await result.current.undo()});
  expect([docs.get('a')!.order,docs.get('b')!.order]).toEqual([5,4]);
  await act(async()=>{await result.current.undo()});
  expect([docs.get('a')!.order,docs.get('b')!.order]).toEqual([4,4]);
});

test('a refused edit takes none of its neighbours along',async()=>{
  const {docs,open}=project(),{result}=open(),told:string[]=[];
  await act(async()=>{
    const one=(id:string,change:(doc:Entity)=>Entity,name:string)=>result.current.update('k',[{id,change}]).then(()=>told.push(name+' saved'),()=>told.push(name+' refused'));
    await Promise.all([one('a',more,'first'),new Promise(done=>setTimeout(done,10)).then(()=>Promise.all([one('a',more,'second'),one('b',named('bad'),'third'),one('a',more,'fourth')]))]);
  });
  expect(told.sort()).toEqual(['first saved','fourth saved','second saved','third refused']);
  expect(docs.get('a')!.order).toBe(3);
  expect(docs.get('b')!.name).toBe('b');
});

test('another change keeps its place between the edits around it',async()=>{
  const {commits,docs,open}=project(),{result}=open();
  await act(async()=>{
    await Promise.all([result.current.update('k',[{id:'a',change:named('one')}]),
      result.current.write('w',()=>({ops:[{op:'put',doc:{...docs.get('b')!,name:'between'} as never}],undo:[]})),
      result.current.update('k',[{id:'a',change:named('two')}])]);
  });
  expect(commits.map(ops=>ops.map(op=>op.op==='put'&&(op.doc as Entity).name).join())).toEqual(['one','between','two']);
});

test('what a crashed window had not written is written by the next one, once',async()=>{
  const host=project(),first=host.open();
  host.hang();
  await act(()=>{void first.result.current.update('k',[{id:'a',change:named('kept')}]).catch(()=>{})});
  await act(()=>new Promise(done=>setTimeout(done,30)));
  await act(()=>{void first.result.current.update('k',[{id:'a',change:more}]).catch(()=>{});void first.result.current.update('k',[{id:'b',change:more}]).catch(()=>{})});
  await waitFor(()=>expect(JSON.stringify(localStorage)).toMatch(/order\W+1/));
  // A second window leaves the work of an open one alone.
  const other=host.open();
  await act(()=>new Promise(done=>setTimeout(done,60)));
  expect(host.commits).toHaveLength(0);
  other.unmount();first.unmount();crash();host.heal();
  host.open();
  await waitFor(()=>expect(host.docs.get('a')).toMatchObject({name:'kept',order:1}));
  await waitFor(()=>expect(host.docs.get('b')).toMatchObject({order:1}));
  await waitFor(()=>expect(localStorage.length).toBe(0));
  expect(host.notice).toHaveBeenCalledWith(expect.stringContaining('had not been saved'));
});

test('a file that has changed since is never replaced without an answer',async()=>{
  const host=project(),first=host.open();
  host.hang();
  await act(()=>{void first.result.current.update('k',[{id:'a',change:named('mine')}]).catch(()=>{})});
  await waitFor(()=>expect(localStorage.length).toBe(1));
  first.unmount();crash();host.heal();
  host.outside('a',{name:'theirs'});
  const next=host.open();
  await waitFor(()=>expect(next.result.current.lost?.map(item=>item.after.name)).toEqual(['mine']));
  expect(host.docs.get('a')!.name).toBe('theirs');
  await act(async()=>{await next.result.current.recover(true)});
  expect(host.docs.get('a')!.name).toBe('mine');
  await waitFor(()=>expect(localStorage.length).toBe(0));
  await act(async()=>{await next.result.current.undo()});
  expect(host.docs.get('a')!.name).toBe('theirs');
});

test('an edit after one that could not even begin is saved',async()=>{
  const {docs,open}=project(),{result}=open();
  await act(()=>{result.current.stageRows('other',{config:{} as never})});
  await waitFor(()=>expect(result.current.rowDrafts.size).toBe(1));
  await act(async()=>{await expect(result.current.update('k',[{id:'a',change:more}])).rejects.toThrow(/pending table edits/)});
  await act(()=>{result.current.stageRows('other',{config:undefined})});
  await waitFor(()=>expect(result.current.rowDrafts.size).toBe(0));
  await act(async()=>{await result.current.update('k',[{id:'a',change:more}])});
  expect(docs.get('a')!.order).toBe(1);
});

test('edits found after a crash stay stored when there is no room for a second copy',async()=>{
  const key='lore.unsaved/old',text=JSON.stringify({project:'p',items:[{id:'a',before:[],after:{id:'a'}}]});
  localStorage.setItem(key,text);
  const full=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new DOMException('full','QuotaExceededError')});
  try{
    expect(await new Unsaved('p').orphans()).toHaveLength(1);
    expect(localStorage.getItem(key)).toBe(text);
  }finally{full.mockRestore()}
});
