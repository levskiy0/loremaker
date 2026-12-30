import {expect,test} from 'vitest';
import {merge,ready,valid} from '../../studio/schema/draft';
import type {Attribute,Definition} from '../../studio/schema/model';

const text=(key:string,more={}):Attribute=>({key,name:key,type:'text',...more});
const doc=(attributes:Attribute[],more={}):Definition=>({lore:2,kind:'category',id:'c',name:'C',body:'',attributes,...more});

test('an edit made elsewhere survives, and only the difference is applied',()=>{
  const from=doc([text('a'),text('b'),text('c')],{parent:'x'});
  const next=doc([text('c'),text('a',{required:true}),text('n')]);
  const now=doc([text('a'),text('b'),text('c',{unit:'kg'}),text('z')],{parent:'x',name:'Renamed'});
  const out=merge(from,next,now);
  expect(out.name).toBe('Renamed');
  expect(out.parent).toBeUndefined();
  expect(out.attributes).toEqual([text('c',{unit:'kg'}),text('a',{required:true}),text('n'),text('z')]);
});
test('what is not finished waits, the rest is saved',()=>{
  const from=doc([text('a'),text('b')]);
  const next=doc([text('a',{type:'enum'}),text('b',{required:true}),{...text('d'),name:' '}],{name:'New'});
  expect(ready(from,next)).toEqual(doc([text('a'),text('b',{required:true})],{name:'New'}));
});
test('a template with an unknown field keeps the saved one',()=>{
  const from=doc([text('a')],{kind:'type',display:'{a}'});
  expect(ready(from,{...from,display:'{b}'}).display).toBe('{a}');
  expect(ready(from,{...from,display:'{a}!'}).display).toBe('{a}!');
  // A hint nobody touched is never rewritten.
  expect(ready({...from,display:'{old}'},{...from,display:'{old}',name:'N'}).display).toBe('{old}');
});
test('a list of choices is a list only with entries, at any depth',()=>{
  expect(valid({type:'list',items:{type:'enum'}})).toBe(false);
  expect(valid({type:'map',values:{type:'enum',options:['x']}})).toBe(true);
  expect(valid({type:'composite',attributes:[text('a',{type:'enum'})]})).toBe(false);
});
