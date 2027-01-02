import '@testing-library/jest-dom/vitest';
import {act,cleanup,fireEvent,render,renderHook,screen} from '@testing-library/react';
import type {ComponentProps,ReactNode} from 'react';
import {afterEach,beforeEach,expect,test,vi} from 'vitest';
import {settled,useRequest,useSteady,WorkspaceContext} from '../../studio/entities/data';
import type {SessionClient} from '../../studio/host';
import {SchemaContext,Typed} from '../../studio/schema/controls';

vi.mock('../../studio/entities/PlainText',async original=>({...await original<object>(),...await import('./plain')}));

// A large project or a slow computer needs far longer than a blink to take in
// a save. Nothing a person typed or asked for may be lost meanwhile.
beforeEach(()=>{vi.useFakeTimers()});
afterEach(()=>{cleanup();vi.useRealTimers()});

const context=(value:object)=>({base:'one',project:'a',editable:true,staged:[],stage:()=>{},dirty:()=>{},...value}) as ComponentProps<typeof SchemaContext.Provider>['value'];
const pass=(ms:number)=>act(async()=>{await vi.advanceTimersByTimeAsync(ms)});

test('controls stay open however long a save is read, and close when access is gone',async()=>{
  let refreshing=true;
  const wrapper=({children}:{children:ReactNode})=><SchemaContext.Provider value={context({refreshing})}>{children}</SchemaContext.Provider>;
  const {result,rerender}=renderHook(({editable})=>useSteady(editable),{wrapper,initialProps:{editable:true}});
  rerender({editable:false});
  await pass(20_000);
  expect(result.current).toBe(true);
  refreshing=false;
  rerender({editable:false});
  await pass(3000);
  expect(result.current).toBe(false);
});

test('work waits out a long save, but a real conflict is told soon',async()=>{
  const started=Date.now(),job=vi.fn(async()=>{if(Date.now()-started<15_000)throw Error('INDEX_PENDING');return 'done'});
  let answer='';
  void settled(job).then(value=>{answer=value},e=>{answer=String(e)});
  await pass(17_000);
  expect(answer).toBe('done');
  // Waiting must not turn into a flood of questions.
  expect(job.mock.calls.length).toBeLessThan(60);
  let failure='';
  settled(async()=>{throw Error('CONFLICT')}).catch(e=>{failure=String(e)});
  await pass(6000);
  expect(failure).toContain('CONFLICT');
  failure='';
  settled(async()=>{throw Error('INDEX_PENDING')}).catch(e=>{failure=String(e)});
  await pass(60_000);
  expect(failure).toContain('INDEX_PENDING');
});

test('a list asked for during a long save arrives without another click',async()=>{
  const started=Date.now();
  const query=vi.fn(async()=>{if(Date.now()-started<10_000)throw Error('INDEX_PENDING');return {revision:'one',items:['kept']}});
  const client={query} as unknown as SessionClient;
  const wrapper=({children}:{children:ReactNode})=><SchemaContext.Provider value={context({client})}>
    <WorkspaceContext.Provider value={{readerVersion:0} as ComponentProps<typeof WorkspaceContext.Provider>['value']}>{children}</WorkspaceContext.Provider></SchemaContext.Provider>;
  const {result,unmount}=renderHook(()=>useRequest({type:'proposals',limit:50}),{wrapper});
  await pass(9000);
  expect(result.current?.data).toBeUndefined();
  await pass(3000);
  expect(result.current?.data).toMatchObject({items:['kept']});
  const asked=query.mock.calls.length;
  await pass(10_000);
  expect(query.mock.calls.length).toBe(asked);
  unmount();
});

test('a refused new name comes back into its field, a newer one is left alone',async()=>{
  let answer:(saved:boolean)=>void=()=>{};
  const save=vi.fn(()=>new Promise<boolean>(resolve=>{answer=resolve}));
  render(<Typed label="New field" value="" save={save} again/>);
  const input=screen.getByRole('textbox',{name:'New field'});
  const type=(value:string)=>{fireEvent.change(input,{target:{value}});fireEvent.keyDown(input,{key:'Enter'})};
  type('Written by');
  expect(input).toHaveValue('');
  await act(async()=>answer(false));
  expect(input).toHaveValue('Written by');
  type('Written by');
  fireEvent.change(input,{target:{value:'Pages'}});
  await act(async()=>answer(false));
  expect(input).toHaveValue('Pages');
  type('Pages');
  await act(async()=>answer(true));
  expect(input).toHaveValue('');
});
