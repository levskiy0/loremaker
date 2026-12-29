import '@testing-library/jest-dom/vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {ProjectShell} from '../../studio/ProjectShell';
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
afterEach(()=>{cleanup();vi.unstubAllGlobals();});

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

async function renderWorkspace(){
  let editable=true,pending=false;
  const state=()=>pending?{...manifest,state:'pending',revision:null,complete:false}:manifest;
  let publish:(delta:unknown)=>void=()=>{};
  vi.stubGlobal('loreDesktop',{
    load:async()=>manifest,
    onCommand:()=>()=>{},dirty:()=>{},
    browser:async()=>{},
    v2:{
      subscribe(fn:typeof publish){publish=fn;return ()=>{}},
      cancel:async()=>({cancelled:true}),
      query:async({type,requestId}:Record<string,string>)=>type==='manifest'?{...state(),editable,requestId}:
        {requestId,revision,stale:false,complete:type!=='search',truncated:type==='search',next:null,
          items:[{ref:{project:'a',id:'item'},name:'Apple'}]}
    }
  });
  const client=await connectHost();
  render(<ProjectShell client={client}/>);
  await screen.findByRole('button',{name:'Apple'});
  return async(next:boolean,busy=false)=>act(async()=>{editable=next;pending=busy;publish(state());});
}

it('removing the selected command cannot dispatch another action on Enter',async()=>{
  Object.assign(HTMLDialogElement.prototype,{
    showModal(this:HTMLDialogElement){this.open=true},
    close(this:HTMLDialogElement){this.open=false}
  });
  const setAccess=await renderWorkspace();
  fireEvent.click(screen.getByRole('button',{name:'Commands'}));
  const input=screen.getByRole('searchbox',{name:'Find commands'});
  const key=(key:string)=>fireEvent.keyDown(input,{key});
  key('ArrowDown');
  expect(screen.getByRole('option',{selected:true})).toHaveTextContent('Rename project');
  await setAccess(false);
  expect(screen.queryByRole('option',{name:'Rename project'})).toBeNull();
  key('Enter');
  expect(screen.getByRole('dialog',{name:'Commands'})).toBeVisible();
  expect(screen.queryByRole('option',{selected:true})).toBeNull();
  key('ArrowDown');
  expect(screen.getByRole('option',{selected:true})).toHaveTextContent('Open project');
  await setAccess(true);
  expect(screen.getByRole('option',{selected:true})).toHaveTextContent('Open project');
});

it('marks the end of a bounded search as incomplete',async()=>{
  await renderWorkspace();
  const input=screen.getByRole('searchbox',{name:'Search entities'});
  fireEvent.change(input,{target:{value:'a'}});
  expect(await screen.findByRole('status')).toHaveTextContent(/narrow your search/i);
  fireEvent.change(input,{target:{value:''}});
  expect(screen.queryByRole('status')).toBeNull();
});

it('revoking edit access hides a cached draft and private properties even at the same revision',async()=>{
  let editable=true;
  let publish:(event:unknown)=>void=()=>{};
  const ref={project:'a',id:'one'};
  const item={name:'Apple',ref,category:'items',kind:'entity'};
  vi.stubGlobal('loreDesktop',{
    load:async()=>manifest,onCommand:()=>()=>{},dirty:()=>{},v2:{
      subscribe(fn:typeof publish){publish=fn;return ()=>{}},
      cancel:async()=>({cancelled:true}),
      query:async({type,requestId}:Record<string,string>)=>{
        const page={requestId,revision,stale:false,complete:true,next:null,items:[]};
        if(type==='manifest')return {...manifest,editable,requestId};
        if(type==='page')return {...page,items:[item]};
        if(type==='get')return {...page,item,header:editable?{lore:2,kind:'entity',id:'one',category:'items',name:'Apple'}:undefined};
        if(type==='section')return {...page,items:editable?['Private text']:[]};
        if(type==='neighbors')return {...page,nodes:[item],edges:[]};
        return {...page,name:'Items',types:{}};
      }
    }
  });
  const client=await connectHost();
  render(<ProjectShell client={client}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Apple'}));
  fireEvent.click(await screen.findByRole('button',{name:'Edit'}));
  const field=await screen.findByLabelText('Article source');
  fireEvent.change(field,{target:{value:'Private draft'}});
  expect(field).toHaveValue('Private draft');
  await act(async()=>{editable=false;publish(manifest)});
  expect(screen.queryByDisplayValue('Private draft')).toBeNull();
  expect(screen.queryByText('Private text')).toBeNull();
  expect(screen.queryByRole('button',{name:'Drafts'})).toBeNull();
});

it('a pending manifest without a revision pauses a rename without unmounting its draft',async()=>{
  Object.assign(HTMLDialogElement.prototype,{
    showModal(this:HTMLDialogElement){this.open=true},
    close(this:HTMLDialogElement){this.open=false}
  });
  const setAccess=await renderWorkspace();
  fireEvent.click(screen.getByRole('button',{name:'Rename project'}));
  fireEvent.change(screen.getByLabelText('Project name'),{target:{value:'My unsaved title'}});
  await setAccess(false,true);
  expect(screen.getByRole('button',{name:'Save'})).toBeDisabled();
  await setAccess(true);
  expect(screen.getByLabelText('Project name')).toHaveValue('My unsaved title');
  expect(screen.getByRole('button',{name:'Save'})).toBeEnabled();
  await setAccess(false);
  expect(screen.queryByLabelText('Project name')).toBeNull();
});

it.each(['Wiki','Table'])('same-revision reader narrowing drops the old %s content',async view=>{
  let restricted=false;
  let publish:(event:unknown)=>void=()=>{};
  const ref={project:'a',id:'one'};
  const item={name:'Public',ref,kind:'entity'};
  const privateItem={name:'Secret',ref:{project:'a',id:'other'},kind:'entity'};
  vi.stubGlobal('loreDesktop',{
    load:async()=>manifest,onCommand:()=>()=>{},v2:{
      subscribe(fn:typeof publish){publish=fn;return ()=>{}},
      cancel:async()=>({cancelled:true}),
      query:async({type,requestId}:Record<string,string>)=>{
        const page={requestId,revision,stale:false,complete:true,next:null,items:[]};
        if(type==='manifest')return {...manifest,editable:false,requestId};
        if(type==='page')return {...page,items:restricted?[item]:[item,privateItem]};
        if(type==='get')return {...page,item};
        if(type==='section'&&restricted)throw Error('NOT_FOUND');
        if(type==='section')return {...page,items:['Private details']};
        if(type==='neighbors')return {...page,nodes:[item],edges:[]};
        return page;
      }
    }
  });
  const client=await connectHost();
  render(<ProjectShell client={client}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Public'}));
  fireEvent.click(screen.getByRole('button',{name:view}));
  expect(await screen.findByText('Private details')).toBeVisible();
  expect(screen.getAllByText('Secret').length).toBeGreaterThan(0);
  await act(async()=>{restricted=true;publish(manifest)});
  expect(await screen.findByRole('heading',{name:'Public'})).toBeVisible();
  expect(screen.queryByText('Private details')).toBeNull();
  expect(screen.queryByText('Secret')).toBeNull();
});

it('mixed relations share target reads, bound type queries and allow retry without losing a pending tag',async()=>{
  const dirty=vi.fn();
  const ref={project:'a',id:'one'},target={project:'a',id:'other'};
  const item={name:'Apple',ref,category:'items',kind:'entity'};
  const relations=Array.from({length:17},(_,i)=>({id:'edge-'+i,target,type:'rel-'+(i%12),weight:3,attributes:i===11?null:{}}));
  let active=0,peak=0,labels=0,calls=0,fail=true;
  vi.stubGlobal('loreDesktop',{
    load:async()=>manifest,onCommand:()=>()=>{},dirty,v2:{
      subscribe:()=>()=>{},cancel:async()=>({cancelled:true}),
      query:async({type,requestId,source,ids,owner}:{type:string,requestId:string,source?:string,ids?:string[],owner?:string})=>{
        const page={requestId,revision,stale:false,complete:true,next:null,items:[]};
        if(type==='manifest')return {...manifest,editable:true,requestId};
        if(type==='page'&&ids?.includes('other')){
          labels++;
          return {...page,items:[{ref:target,name:'Orange'}]};
        }
        if(type==='page')return {...page,items:[item]};
        if(type==='get')return {...page,item,header:{lore:2,kind:'entity',id:'one',category:'items',name:'Apple',relations}};
        if(type==='section')return page;
        if(type==='neighbors')return {...page,nodes:[item],edges:[]};
        if(type==='editFields'&&source){
          calls++;
          peak=Math.max(peak,++active);
          await new Promise(resolve=>setTimeout(resolve,1));
          active--;
          if(fail&&owner==='rel-11'){fail=false;throw Error('BUSY')}
          const field={key:'quantity',name:'Quantity',type:'integer'};
          const items=owner==='rel-11'?[{ref:{project:'a',id:owner},field,origin:owner,file:'',values:{}}]:[];
          return {...page,items,name:'Type '+owner,types:{}};
        }
        return {...page,name:'Items',types:{}};
      }
    }
  });
  const client=await connectHost();
  render(<ProjectShell client={client}/>);
  fireEvent.click(await screen.findByRole('button',{name:'Apple'}));
  fireEvent.click(await screen.findByRole('button',{name:'Edit'}));
  const tags=await screen.findByLabelText('Tags');
  fireEvent.change(tags,{target:{value:'partial'}});
  expect(dirty).toHaveBeenLastCalledWith(true);
  const retry=await screen.findByText('Retry properties');
  expect(labels).toBe(1);
  expect(calls).toBe(12);
  expect(peak).toBeLessThanOrEqual(8);
  fireEvent.click(retry);
  await waitFor(()=>expect(screen.getByText('Type rel-11')).toBeVisible());
  expect(screen.getByLabelText('Quantity')).toHaveValue(null);
  expect(calls).toBe(13);
  expect(tags).toHaveValue('partial');
});
