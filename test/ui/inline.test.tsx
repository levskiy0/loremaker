import {act,renderHook} from '@testing-library/react';
import {expect,test,vi} from 'vitest';
import {useAhead,useComing} from '../../studio/entities/inline';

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

// A page that draws many records from one answer.
type Star={id:string,size:string};
const page=(...sizes:string[])=>sizes.map((size,i):Star=>({id:String(i),size}));
const resize=(id:string,size:string)=>(list:Star[])=>list.map(star=>star.id===id?{...star,size}:star);
const pages=()=>renderHook(({answer,revision}:{answer:Star[],revision:string})=>{const [over,run]=useComing(answer,revision);return {shown:over(answer).map(star=>star.size),run}},{initialProps:{answer:page('small','small'),revision:'r0'}});
const later=()=>{let finish!:(revision:string)=>void,fail!:(error:Error)=>void;const save=()=>new Promise<string>((done,no)=>{finish=done;fail=no});return {save,finish:(revision:string)=>finish(revision),fail:(text:string)=>fail(Error(text))}};
test('a change is drawn before it is saved and stays until an answer holds it',async()=>{
  const {result,rerender}=pages(),one=later();
  act(()=>void result.current.run(resize('1','large'),one.save));
  expect(result.current.shown).toEqual(['small','large']);
  await act(async()=>one.finish('r1'));
  expect(result.current.shown).toEqual(['small','large']);
  rerender({answer:page('small','large'),revision:'r1'});
  rerender({answer:page('small','theirs'),revision:'r2'});
  expect(result.current.shown).toEqual(['small','theirs']);
});
test('the answer to one change leaves the next one in sight',async()=>{
  const {result,rerender}=pages(),one=later(),two=later();
  act(()=>{void result.current.run(resize('1','notable'),one.save);void result.current.run(resize('1','large'),two.save)});
  await act(async()=>one.finish('r1'));
  rerender({answer:page('small','notable'),revision:'r1'});
  expect(result.current.shown).toEqual(['small','large']);
  await act(async()=>two.finish('r2'));
  rerender({answer:page('small','large'),revision:'r2'});
  rerender({answer:page('small','small'),revision:'r3'});
  expect(result.current.shown).toEqual(['small','small']);
});
test('an answer that comes before its receipt does not leave the change stuck',async()=>{
  const {result,rerender}=pages(),one=later();
  act(()=>void result.current.run(resize('1','large'),one.save));
  rerender({answer:page('small','merged'),revision:'r1'});
  await act(async()=>one.finish('r1'));
  expect(result.current.shown).toEqual(['small','merged']);
});
test('a refused change goes away, and one the page cannot draw waits for the answer',async()=>{
  const {result}=pages(),one=later(),two=later();
  let told='';
  act(()=>{result.current.run(resize('1','large'),one.save).catch(e=>{told=e.message});void result.current.run(()=>{throw Error('unknown')},two.save)});
  expect(result.current.shown).toEqual(['small','large']);
  await act(async()=>one.fail('No access'));
  expect(result.current.shown).toEqual(['small','small']);
  expect(told).toBe('No access');
});
