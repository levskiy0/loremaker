import {afterEach,expect,it,vi} from 'vitest';
import {connectHost} from '../../studio/host';

const revision='a'.repeat(64);
const manifest={version:2,project:'a',state:'ready',complete:true,revision,stale:false};
function setup() {
  const requests=new Map<string,(response:unknown)=>void>();
  let publish:(delta:unknown)=>void=()=>{};
  const query=({requestId}:{requestId:string})=>new Promise(resolve=>requests.set(requestId,resolve));
  vi.stubGlobal('loreDesktop',{load:async()=>manifest,v2:{
    query,cancel:async()=>({cancelled:true}),subscribe:(fn:typeof publish)=>{publish=fn;return ()=>{publish=()=>{}}}
  }});
  return {
    reply(id:string,fields:Record<string,unknown>={}){
      requests.get(id)!({requestId:id,revision,stale:false,items:[],next:null,complete:true,...fields});
    },
    emit:(state=manifest.state)=>publish({...manifest,state})
  };
}
afterEach(()=>vi.unstubAllGlobals());

it('discards a superseded reply even if the host has already completed the operation',async()=>{
  const host=setup();
  const session=await connectHost();
  const first=session.query({type:'page',requestId:'a'},undefined,'results');
  const second=session.query({type:'page',requestId:'b'},undefined,'results');
  host.reply('b');
  await expect(second).resolves.toMatchObject({requestId:'b'});
  host.reply('a');
  await expect(first).rejects.toThrow('ABORTED');
  session.close();
});

it('rejects mismatched replies and prevents a closed client receiving another event',async()=>{
  const host=setup();
  const session=await connectHost();
  const request=session.query({type:'page',requestId:'a'});
  host.reply('a',{requestId:'b'});
  await expect(request).rejects.toThrow('INVALID_RESPONSE');
  const observed:string[]=[];
  session.subscribe(event=>observed.push(event.state));
  host.emit();
  const pending=session.query({type:'page',requestId:'c'});
  session.close();
  host.emit();
  host.reply('c');
  await expect(pending).rejects.toThrow('CLOSED');
  await expect(session.query({type:'manifest'})).rejects.toThrow('CLOSED');
  expect(observed).toEqual(['ready']);
});

it('teardown and cancellation settle even if an IPC response never arrives',async()=>{
  setup();
  const session=await connectHost();
  const ctrl=new AbortController();
  const first=session.query({type:'page'},ctrl.signal);
  ctrl.abort();
  await expect(first).rejects.toThrow('ABORTED');
  const second=session.query({type:'page'});
  session.close();
  await expect(second).rejects.toThrow('CLOSED');
},500);

it('rejects stale events delivered by a previous subscription after reconnect',async()=>{
  const events:Array<(value:unknown)=>void>=[];
  vi.stubGlobal('loreDesktop',{load:async()=>manifest,v2:{
    subscribe(fn:(value:unknown)=>void){events.push(fn);return ()=>{}}
  }});
  const client=await connectHost();
  const seen:string[]=[];
  const off=client.subscribe(()=>{});
  off();
  client.subscribe(value=>seen.push(value.state));
  events[0]({...manifest,state:'pending',complete:false});
  events[1](manifest);
  expect(seen).toEqual(['ready']);
  client.close();
});

it.each(['offline','forbidden'])('ignores a late writable manifest after the host goes %s',async state=>{
  const host=setup();
  const client=await connectHost();
  const off=client.subscribe(()=>{});
  const pending=client.query({type:'manifest',requestId:'late'});
  host.emit(state);
  host.reply('late',{...manifest,editable:true});
  await expect(pending).rejects.toThrow('ABORTED');
  off();
  client.close();
});
