import '@testing-library/jest-dom/vitest';
import {act,cleanup,render,renderHook,screen} from '@testing-library/react';
import {useEffect,useState,type ReactNode} from 'react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Arrival,useArriving} from '../../studio/kit/Arrival';
import {remembering} from '../../studio/entities/answers';
import {Layout} from '../../studio/views/layout';
import {useRequest,WorkspaceContext} from '../../studio/entities/data';
import {SchemaContext} from '../../studio/schema/controls';
import type {Query,SessionClient} from '../../studio/host';

beforeEach(()=>vi.useFakeTimers());
afterEach(()=>{cleanup();vi.useRealTimers()});
const hidden=()=>!!document.querySelector('.la-arriving'),bones=()=>!!document.querySelector('.la-bones');
// Small steps, so a part is drawn before the next one starts to count.
const pass=async(ms:number)=>{for(let at=0;at<ms;at+=5)await act(async()=>{await vi.advanceTimersByTimeAsync(5)})};

// Each part is read after the one before it, as a name is after its record.
function Part({after,then}:{after:number,then?:number}){
  const [done,end]=useState(after===0);
  useArriving(!done);
  useEffect(()=>{const timer=setTimeout(()=>end(true),after);return ()=>clearTimeout(timer)},[after]);
  return done?<><p>part {after}</p>{then!==undefined&&<Part after={then}/>}</>:null;
}

it('shows a page that is ready in its first frame',()=>{
  render(<Arrival of="a" kind="page"><Part after={0}/></Arrival>);
  expect(hidden()).toBe(false);
});

it('shows a page once, when every part is there, without bones when it is quick',async()=>{
  render(<Arrival of="a" kind="page"><Part after={40} then={60}/></Arrival>);
  expect(hidden()).toBe(true);
  await pass(45);
  expect(screen.getByText('part 40')).toBeInTheDocument();
  expect(hidden()).toBe(true);
  expect(bones()).toBe(false);
  await pass(90);
  expect(hidden()).toBe(false);
});

it('draws the outline of a slow page, and never keeps it back for ever',async()=>{
  render(<Arrival of="a" kind="table"><Part after={60_000}/></Arrival>);
  await pass(200);
  expect(bones()).toBe(true);
  await pass(5000);
  expect(hidden()).toBe(false);
});

it('waits again for another subject, never for a later change of the same one',async()=>{
  const page=(of:string,after:number)=><Arrival of={of} kind="page"><Part key={after} after={after}/></Arrival>;
  const {rerender}=render(page('a',0));
  rerender(page('a',70));
  expect(hidden()).toBe(false);
  rerender(page('b',50));
  expect(hidden()).toBe(true);
  await pass(90);
  expect(hidden()).toBe(false);
});

const revision='a'.repeat(64),next='b'.repeat(64);
function host(){
  const query=vi.fn(async(q:Query)=>({requestId:'x',revision,stale:false,items:[],next:null,complete:true,type:q.type}));
  return {query,client:remembering({query} as unknown as SessionClient)};
}
it('asks for the same answer of one revision once',async()=>{
  const {query,client}=host(),ask=()=>client.query({type:'page',ids:['a']});
  await ask();await ask();
  expect(query).toHaveBeenCalledTimes(2);
  client.answers!.move(revision);
  const first=await ask();
  expect(await ask()).toBe(first);
  expect(client.answers!.recall({type:'page',ids:['a']},revision)).toBe(first);
  expect(client.answers!.recall({type:'page',ids:['a']},next)).toBeUndefined();
  expect(query).toHaveBeenCalledTimes(3);
  client.answers!.move(next);
  await ask();
  expect(query).toHaveBeenCalledTimes(4);
});
it('never keeps a run, a live value, a fresh read or what was asked before access changed',async()=>{
  const {query,client}=host();
  client.answers!.move(revision);
  for(const q of [{type:'scenarioReset',run:'r'},{type:'proposals'},{type:'page',fresh:true},{type:'progression',tree:{project:'p',id:'t'},trial:{}}] as Query[]){
    await client.query(q);await client.query(q);
  }
  expect(query).toHaveBeenCalledTimes(8);
  const late=client.query({type:'page'});
  client.answers!.clear();
  await late;
  expect(client.answers!.recall({type:'page'},revision)).toBeUndefined();
});

it('asks again when an answer speaks of another revision',async()=>{
  // The page knows the new revision a moment before the answers of the old one are gone.
  let at=revision;
  const query=vi.fn(async()=>({revision:at,items:[at[0]]})),client=remembering({query} as unknown as SessionClient);
  client.answers!.move(revision);
  const wrapper=({children}:{children:ReactNode})=><SchemaContext.Provider value={{client,base:next,project:'p',editable:true,staged:[],stage:()=>{},dirty:()=>{}} as never}>
    <WorkspaceContext.Provider value={{readerVersion:0} as never}>{children}</WorkspaceContext.Provider></SchemaContext.Provider>;
  await client.query({type:'page',cursor:null});
  const {result}=renderHook(()=>useRequest({type:'page',cursor:null}),{wrapper});
  await pass(50);
  expect(result.current?.data).toBeUndefined();
  at=next;client.answers!.move(next);
  await pass(600);
  expect(result.current?.data).toMatchObject({items:['b']});
});

it('tells how records look from any answer that showed them, until the revision or the access changes',async()=>{
  const face=(id:string)=>({ref:{project:'p',id},category:'c',categoryName:'Things',shape:'circle'});
  const query=vi.fn(async(asked:Query)=>asked.type==='faces'?{revision,items:asked.ids.map(face)}:{revision,items:[{ref:{project:'p',id:'a'},name:'Anna',category:'c'}]});
  const client=remembering({query} as unknown as SessionClient);
  client.answers!.move(revision);
  await client.query({type:'faces',ids:['a','b','c']});
  await client.query({type:'page'});
  expect(client.answers!.known('a')).toMatchObject({item:{name:'Anna'},face:{categoryName:'Things'}});
  expect((await client.query({type:'faces',ids:['c','a']})).items.map(item=>item.ref.id)).toEqual(['c','a']);
  expect(query).toHaveBeenCalledTimes(2);
  await client.query({type:'faces',ids:['a','unseen']});
  await client.query({type:'faces',ids:['a'],targets:['c']});
  expect(query).toHaveBeenCalledTimes(4);
  client.answers!.move(next);
  expect(client.answers!.known('a')).toEqual({item:undefined,face:undefined});
  client.answers!.move(revision);
  await client.query({type:'page'});
  client.answers!.clear();
  expect(client.answers!.known('a').item).toBeUndefined();
});

it('places the new nodes of a chosen record before it shows them',()=>{
  const sent:{type:string,still?:boolean,bodies?:{held:boolean}[]}[]=[];
  vi.stubGlobal('Worker',class{postMessage(data:typeof sent[number]){sent.push(data)}terminate(){}});
  const layout=new Layout(),item=(key:string)=>({key,r:20,pad:30,drop:0,group:0});
  const sync=(signature:string,keys:string[])=>layout.sync({signature,topology:signature,arrangement:'auto',items:keys.map(item),links:[],focus:0,still:false,aspect:1});
  for(const key of ['a','b','c'])layout.points.set(key,{x:0,y:0});
  sync('one',['a','b','c']);
  layout.settled=true;
  sync('two',['a','b','c','d']);
  const last=sent.at(-1)!;
  expect(last).toMatchObject({type:'start',still:true});
  expect(last.bodies!.map(body=>body.held)).toEqual([true,true,true,false]);
  layout.close();
  vi.unstubAllGlobals();
});
