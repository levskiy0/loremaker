import {act,renderHook} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {useAhead} from '../../studio/entities/inline';

vi.mock('../../studio/entities/data',()=>({useWorkspace:()=>({undone:0})}));
const setup=(value:string[])=>renderHook(({value})=>useAhead(value),{initialProps:{value}});
test('an edit shows at once and stays until the project catches up',async()=>{
  const {result,rerender}=setup([]);
  let finish!:()=>void;
  act(()=>void result.current[1](['one'],()=>new Promise<void>(resolve=>{finish=resolve})));
  expect(result.current[0]).toEqual(['one']);
  await act(async()=>finish());
  expect(result.current[0]).toEqual(['one']);
  rerender({value:['one']});
  expect(result.current[0]).toEqual(['one']);
  rerender({value:['later']});
  expect(result.current[0]).toEqual(['later']);
});
test('a merge with somebody else’s edit that arrives before the save ends is shown',async()=>{
  const {result,rerender}=setup([]);
  let finish!:()=>void;
  act(()=>void result.current[1](['one'],()=>new Promise<void>(resolve=>{finish=resolve})));
  rerender({value:['one','theirs']});
  await act(async()=>finish());
  expect(result.current[0]).toEqual(['one','theirs']);
});
test('of two quick edits the older answer never flickers back',async()=>{
  const {result,rerender}=setup(['a']);
  const done:(()=>void)[]=[];
  const save=()=>new Promise<void>(resolve=>{done.push(resolve)});
  act(()=>{void result.current[1](['b'],save);void result.current[1](['c'],save)});
  await act(async()=>done[0]());
  rerender({value:['b']});
  await act(async()=>done[1]());
  expect(result.current[0]).toEqual(['c']);
  rerender({value:['c']});
  expect(result.current[0]).toEqual(['c']);
});
