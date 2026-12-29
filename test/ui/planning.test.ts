import {expect,test} from 'vitest';
import {changesOf,labelFor,lineDiff,words} from '../../studio/planning/changes';
import {explain,overdue} from '../../studio/planning/Plan';
import type {Header} from '../../studio/host';

const doc=(rest:Record<string,unknown>)=>({lore:2,kind:'entity',id:'a',body:'',...rest}) as Header;
test('shows what would change now, and marks what somebody else edited meanwhile',()=>{
  const base=doc({name:'Limit',attributes:{amount:50000,currency:'EUR'}});
  const current=doc({name:'Limit',attributes:{amount:60000,currency:'EUR',note:'new'}});
  const proposed=doc({name:'Limit',attributes:{amount:70000,currency:'EUR'}});
  expect(changesOf(base,current,proposed)).toEqual([
    {path:['attributes','amount'],before:60000,after:70000,proposedFrom:50000,conflict:true},
    {path:['attributes','note'],before:'new',after:undefined,proposedFrom:undefined,conflict:true}]);
  expect(changesOf(base,base,proposed)).toEqual([{path:['attributes','amount'],before:50000,after:70000,conflict:false}]);
});
test('a new record lists its values and is never a conflict, links compare one by one',()=>{
  expect(changesOf(null,null,doc({name:'New'})).filter(item=>item.after!=='')).toEqual([{path:['name'],before:undefined,after:'New',conflict:false}]);
  const edge=(id:string,weight:number)=>({id,type:'owns',weight,target:{project:'p',id:'b'}});
  const was=doc({relations:[edge('1',1),edge('2',1)]}),next=doc({relations:[edge('1',1),edge('2',3)]});
  expect(changesOf(was,was,next).map(item=>item.path)).toEqual([['relations','2']]);
});
test('names fields the way people do',()=>{
  const fields=new Map([['amount','Approval limit']]);
  expect(labelFor(['attributes','amount'],fields)).toBe('Approval limit');
  expect(labelFor(['attributes','due_date'],fields)).toBe('Due date');
  expect([labelFor(['body'],fields),words('zoomDetail')]).toEqual(['Text','Zoom detail']);
});
test('a text change keeps two lines around it',()=>{
  const lines=['one','two','three','four','five','six','seven','eight'];
  expect(lineDiff(lines.join('\n'),lines.with(3,'FOUR').join('\n')).map(item=>item.kind[0]+item.text))
    .toEqual(['g','stwo','sthree','rfour','aFOUR','sfive','ssix','g']);
});
test('says why a task cannot start in words',()=>{
  const names=(_:string|undefined,task:string|undefined)=>({a:'Paint walls',b:'Buy paint'})[task!];
  const wait=(task:string)=>({reason:'incomplete',plan:'p',task});
  expect(explain('blocked',[wait('a'),wait('b')],names)).toBe('Waiting for Paint walls, Buy paint');
  expect(explain('blocked',[wait('hidden'),{reason:'owner'}],names)).toBe('Waiting for another task. Nobody is responsible yet');
  expect(explain('ready',[],names)).toBe('');
  expect(overdue({due:'2026-01-01',status:'todo'},'2026-01-02')).toBe(true);
  expect(overdue({due:'2026-01-02',status:'todo'},'2026-01-02')).toBe(false);
  expect(overdue({due:'2026-01-01',status:'done'},'2026-01-02')).toBe(false);
});
