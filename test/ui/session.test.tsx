import '@testing-library/jest-dom/vitest';
import {act,cleanup,configure,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {ProjectShell} from '../../studio/ProjectShell';
import {afterEach,expect,it,vi} from 'vitest';
import {connectHost} from '../../studio/host';

// The article editor is loaded on demand, which a busy machine does slowly.
configure({asyncUtilTimeout:10_000});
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
// A project opens on its overview; these tests watch a record on the graph.
const onGraph=async()=>{fireEvent.click(await screen.findByRole('button',{name:'Graph'}))};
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

async function renderWorkspace(writes?:{preview:()=>Promise<unknown>,commit:()=>Promise<unknown>}){
  Object.assign(HTMLDialogElement.prototype,{
    showModal(this:HTMLDialogElement){this.open=true},
    close(this:HTMLDialogElement){this.open=false}
  });
  let editable=true,pending=false,failure='';
  const state=()=>pending?{...manifest,state:'pending',revision:null,complete:false}:manifest;
  let publish:(delta:unknown)=>void=()=>{};
  vi.stubGlobal('loreDesktop',{
    load:async()=>manifest,
    onCommand:()=>()=>{},dirty:()=>{},
    browser:async()=>{},
    v2:{
      ...writes,
      subscribe(fn:typeof publish){publish=fn;return ()=>{}},
      cancel:async()=>({cancelled:true}),
      query:async({type,requestId}:Record<string,string>)=>{
        if(type==='manifest'&&failure)throw Error(failure);
        if(type==='manifest')return {...state(),editable,requestId};
        if(type==='get')return {requestId,revision,stale:false,item:{kind:'project',ref:{project:'a',id:'a'}},
          header:{lore:2,kind:'project',id:'a',name:'Project'}};
        if(['section','folders','sheetPage','plans'].includes(type))return {requestId,revision,stale:false,complete:true,next:null,items:[]};
        return {requestId,revision,stale:false,complete:type!=='search',truncated:type==='search',next:null,
          items:[{ref:{project:'a',id:'item'},name:'Apple'}]};
      }
    }
  });
  const client=await connectHost();
  render(<ProjectShell client={client}/>);
  await onGraph();
  await screen.findByRole('button',{name:'Apple'});
  return async(next:boolean,busy=false,error='')=>act(async()=>{
    editable=next;pending=busy;failure=error;
    publish(['offline','forbidden'].includes(error)?{...manifest,state:error}:state());
  });
}

it('removing the selected command cannot dispatch another action on Enter',async()=>{
  const setAccess=await renderWorkspace();
  fireEvent.click(screen.getByRole('button',{name:'Search and commands'}));
  const input=screen.getByRole('combobox',{name:'Search records and commands'});
  const key=(key:string)=>fireEvent.keyDown(input,{key});
  const reach=(name:string)=>{
    for(let i=0;i<20&&!screen.queryByRole('option',{selected:true})?.textContent?.includes(name);i++)key('ArrowDown');
    expect(screen.getByRole('option',{selected:true})).toHaveTextContent(name);
  };
  reach('Rename project');
  await setAccess(false);
  expect(screen.queryByRole('option',{name:'Rename project'})).toBeNull();
  key('Enter');
  expect(screen.getByRole('dialog',{name:'Go to'})).toBeVisible();
  expect(screen.queryByRole('option',{selected:true})).toBeNull();
  reach('Open project');
  await setAccess(true);
  expect(screen.getByRole('option',{selected:true})).toHaveTextContent('Open project');
});

it('marks the end of a bounded search as incomplete',async()=>{
  await renderWorkspace();
  fireEvent.click(screen.getByRole('button',{name:'Search and commands'}));
  const input=screen.getByRole('combobox',{name:'Search records and commands'});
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
        if(type==='get')return {...page,item,header:editable?{lore:2,kind:'entity',id:'one',category:'items',name:'Apple',description:'Private summary'}:undefined};
        if(type==='section')return {...page,items:editable?['Private text']:[]};
        if(type==='neighbors')return {...page,nodes:[item],edges:[]};
        return {...page,name:'Items',types:{}};
      }
    }
  });
  const client=await connectHost();
  render(<ProjectShell client={client}/>);
  await onGraph();
  fireEvent.click(await screen.findByRole('button',{name:'Apple'}));
  const field=await screen.findByRole('textbox',{name:'Article'});
  expect(screen.getByRole('textbox',{name:'Description'})).toHaveTextContent('Private summary');
  await act(async()=>{field.querySelector('p')!.textContent='Private draft'});
  await waitFor(()=>expect(screen.getByRole('textbox',{name:'Article'})).toHaveTextContent('Private draft'));
  await act(async()=>{editable=false;publish(manifest)});
  expect(screen.queryByText('Private draft')).toBeNull();
  expect(screen.queryByText('Private text')).toBeNull();
  expect(screen.queryByText('Private summary')).toBeNull();
  expect(screen.queryByRole('button',{name:'Drafts'})).toBeNull();
});

it('a save that takes long to be read closes no editor, a revoked grant right after it does',async()=>{
  let editable=true,reading=false;
  let publish:(event:unknown)=>void=()=>{};
  const ref={project:'a',id:'one'};
  const item={name:'Apple',ref,category:'items',kind:'entity'};
  const now=()=>reading?{...manifest,state:'pending',complete:false,stale:true}:manifest;
  vi.stubGlobal('loreDesktop',{
    load:async()=>manifest,onCommand:()=>()=>{},dirty:()=>{},v2:{
      subscribe(fn:typeof publish){publish=fn;return ()=>{}},
      cancel:async()=>({cancelled:true}),
      query:async({type,requestId}:Record<string,string>)=>{
        const page={requestId,revision,stale:false,complete:true,next:null,items:[]};
        if(type==='manifest')return {...now(),editable:editable&&!reading,requestId};
        if(reading)throw Error('INDEX_PENDING');
        if(type==='page')return {...page,items:[item]};
        if(type==='get')return {...page,item,header:editable?{lore:2,kind:'entity',id:'one',category:'items',name:'Apple',description:'Private summary'}:undefined};
        if(type==='section')return {...page,items:editable?['Private text']:[]};
        if(type==='neighbors')return {...page,nodes:[item],edges:[]};
        return {...page,name:'Items',types:{}};
      }
    }
  });
  const client=await connectHost();
  render(<ProjectShell client={client}/>);
  await onGraph();
  fireEvent.click(await screen.findByRole('button',{name:'Apple'}));
  const summary=await screen.findByRole('textbox',{name:'Description'});
  await act(async()=>{reading=true;publish(now())});
  await act(async()=>{await new Promise(done=>setTimeout(done,3200))});
  expect(screen.getByRole('textbox',{name:'Description'})).toBe(summary);
  await act(async()=>{reading=false;editable=false;publish(manifest)});
  await waitFor(()=>expect(screen.queryByText('Private summary')).toBeNull());
},30000);

it('Create pressed while a save is being read opens the new record once it is through',async()=>{
  const setAccess=await renderWorkspace();
  await setAccess(false,true);
  fireEvent.click(screen.getByRole('button',{name:'Create'}));
  expect(screen.queryByRole('textbox',{name:'Entity name'})).toBeNull();
  await setAccess(true);
  expect(await screen.findByRole('textbox',{name:'Entity name'})).toBeVisible();
});

it('a pending manifest without a revision pauses a rename without unmounting its draft',async()=>{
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

it.each(['Wiki','Graph'])('same-revision reader narrowing drops the old %s content',async view=>{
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
  await onGraph();
  fireEvent.click(await screen.findByRole('button',{name:'Public'}));
  fireEvent.click(screen.getByRole('button',{name:view}));
  expect(await screen.findByText('Private details')).toBeVisible();
  expect(screen.getAllByText('Secret').length).toBeGreaterThan(0);
  await act(async()=>{restricted=true;publish(manifest)});
  expect(await screen.findByRole('heading',{name:'Public'})).toBeVisible();
  expect(screen.queryByText('Private details')).toBeNull();
  expect(screen.queryByText('Secret')).toBeNull();
});

it('an open relation loads only its own type, retries a failed read and keeps a pending tag',async()=>{
  const ref={project:'a',id:'one'},target={project:'a',id:'other'};
  const item={name:'Apple',ref,category:'items',kind:'entity'};
  const relations=Array.from({length:17},(_,i)=>({id:'edge-'+i,target,type:'rel-'+(i%12),weight:3,attributes:i===11?null:{}}));
  const asked:string[]=[];
  let active=0,peak=0,labels=0,calls=0,fail=true;
  vi.stubGlobal('loreDesktop',{
    load:async()=>manifest,onCommand:()=>()=>{},dirty:()=>{},v2:{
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
        if(type==='neighbors')return {...page,nodes:[item,{ref:target,name:'Orange'}],edges:relations.map(({id,type,weight})=>({id,type,weight,source:ref,target,family:'relation'}))};
        if(type==='editFields'&&source){
          calls++;asked.push(owner!);
          peak=Math.max(peak,++active);
          await new Promise(resolve=>setTimeout(resolve,1));
          active--;
          if(fail&&owner==='rel-11'){fail=false;throw Error('READ_FAILED')}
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
  await onGraph();
  fireEvent.click(await screen.findByRole('button',{name:'Apple'}));
  const tags=await screen.findByLabelText('Tags');
  fireEvent.change(tags,{target:{value:'partial'}});
  expect(calls).toBe(0);
  const edit=await screen.findAllByRole('button',{name:'Edit relation to Orange'});
  expect(edit).toHaveLength(17);
  fireEvent.click(edit[11]);
  // Asking for a role reads the styles of all seventeen rows, which alone can outlast the wait.
  fireEvent.click(await screen.findByText('Try again'));
  expect(await screen.findByLabelText('Edit Quantity')).toBeVisible();
  // Seventeen relations share one lookup of names, and only the open one reads its fields.
  expect(new Set(asked)).toEqual(new Set(['rel-11']));
  expect(calls).toBeLessThanOrEqual(3);
  // A retry by hand may overlap the automatic one, never seventeen at once.
  expect(peak).toBeLessThanOrEqual(2);
  expect(labels).toBeLessThanOrEqual(2);
  expect(tags).toHaveValue('partial');
});

it.each(['offline','BUSY'])('keeps the rename through %s but waits for a confirmed grant',async failure=>{
  const setAccess=await renderWorkspace();
  const rename=()=>screen.getByRole('button',{name:'Rename project'});
  fireEvent.click(rename());
  fireEvent.change(screen.getByLabelText('Project name'),{target:{value:'Draft title'}});
  await setAccess(true,false,failure);
  expect(rename()).toBeDisabled();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText('Apple')).toBeNull();
  expect(screen.getByRole('button',{name:'Retry'})).toBeVisible();
  await setAccess(false,true);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(rename()).toBeDisabled();
  await setAccess(true);
  expect(screen.getByLabelText('Project name')).toHaveValue('Draft title');
  expect(screen.getByRole('button',{name:'Save'})).toBeEnabled();
});

it.each(['forbidden','ACCESS_DENIED','reader'])('revoked access (%s) never restores private forms on reconnect',async reason=>{
  const setAccess=await renderWorkspace();
  const rename=()=>screen.getByRole('button',{name:'Rename project'});
  fireEvent.click(rename());
  fireEvent.change(screen.getByLabelText('Project name'),{target:{value:'Private title'}});
  await setAccess(true,false,'offline');
  await setAccess(false,false,reason==='reader'?'':reason);
  expect(screen.queryByLabelText('Project name')).toBeNull();
  expect(rename()).toBeDisabled();
  await setAccess(true);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each([['Rename project','Project name'],['Create category','Category name']])(
  '%s cannot commit a delayed preview after access is revoked',async (action,label)=>{
    let finish:((value:unknown)=>void)|undefined;
    const commit=vi.fn(async()=>({revision:'c'.repeat(64)}));
    const setAccess=await renderWorkspace({preview:()=>new Promise(resolve=>{finish=resolve}),commit});
    fireEvent.click(screen.getByRole('button',{name:'Search and commands'}));
    fireEvent.click(screen.getByRole('option',{name:action}));
    fireEvent.change(screen.getByLabelText(label),{target:{value:'Unsaved'}});
    fireEvent.click(screen.getByRole('button',{name:'Save'}));
    await waitFor(()=>expect(finish).toBeDefined());
    await setAccess(false,false,'forbidden');
    await act(async()=>finish!({base:revision,reviewId:'b'.repeat(64),counts:{blocking:0,review:0},blocking:[]}));
    expect(commit).not.toHaveBeenCalled();
  });
