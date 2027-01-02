import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {Coming} from '../../studio/entities/coming';
import type {Query} from '../../studio/host';

beforeEach(()=>vi.useFakeTimers());
afterEach(()=>vi.useRealTimers());
const ref=(id:string)=>({project:'p',id}),item=(id:string,more={})=>({ref:ref(id),name:id,category:'c',parent:null,order:0,...more});
const star=(mark?:string)=>[{id:'a',change:(doc:object)=>({...doc,mark}) as never}];
const faces=(revision:string,mark?:string)=>({revision,items:[{ref:ref('a'),category:'c',categoryName:'Things',shape:'circle',symbol:'gem',mark},{ref:ref('b'),category:'c',categoryName:'Things',shape:'circle'}]});
const asked:Query={type:'faces',ids:['a','b']};

it('shows an edit over every answer that does not hold it yet, and only there',()=>{
  const coming=new Coming(),old=faces('r1');
  coming.move('r1');
  expect(coming.lay(asked,old)).toBe(old);
  const done=coming.add(star('star')),shown=coming.lay(asked,old);
  expect(shown.items[0]).toMatchObject({mark:'star',symbol:'gem'});
  expect(shown.items[1]).toBe(old.items[1]);
  expect(coming.lay(asked,old)).toBe(shown);
  const other={revision:'r1',items:[item('b')]};
  expect(coming.lay({type:'page'},other)).toBe(other);
  done('r2');
  // The page still draws the answer of before, and must not step back.
  expect(coming.lay(asked,old).items[0].mark).toBe('star');
  coming.move('r2');
  expect(coming.lay(asked,old).items[0].mark).toBe('star');
  const fresh=faces('r2','crown');
  expect(coming.lay(asked,fresh)).toBe(fresh);
});

it('takes an edit back when it could not be saved, and keeps the one after it',()=>{
  const coming=new Coming(),told=vi.fn(),answer={revision:'r1',header:{id:'a',name:'Anna'},item:item('a',{name:'Anna'})},get:Query={type:'get',ref:ref('a')};
  coming.move('r1');coming.subscribe(told);
  const failed=coming.add(star('star'));
  coming.add([{id:'a',change:doc=>({...doc,name:'Ann'})}]);
  expect(coming.lay(get,answer).header).toEqual({id:'a',name:'Ann',mark:'star'});
  failed();
  expect(coming.lay(get,answer)).toMatchObject({header:{id:'a',name:'Ann'},item:{name:'Ann'}});
  expect(coming.lay(get,answer).header).not.toHaveProperty('mark');
  expect(told).toHaveBeenCalledTimes(3);
});

it('moves a record between lists, drops a removed one, and never hides an edit made during the save',()=>{
  const coming=new Coming(id=>item(id,{order:5}));
  coming.move('r1');
  const list=(ids:string[])=>({revision:'r1',items:ids.map(id=>item(id)),next:null}),of=(category:string):Query=>({type:'page',category,parent:null,ordered:true});
  coming.add([{id:'a',change:doc=>({...doc,name:'Newest'})}]);
  coming.write([{op:'put',doc:{lore:2,id:'a',kind:'entity',name:'Moved',category:'d',body:''}},{op:'remove',id:'b'}] as never);
  const ids=(answer:{items:{ref:{id:string}}[]})=>answer.items.map(item=>item.ref.id);
  expect(ids(coming.lay(of('c'),list(['a','b','x'])))).toEqual(['x']);
  expect(ids(coming.lay(of('d'),list(['y'])))).toEqual(['a','y']);
  expect(coming.lay({type:'page',ids:['a']},list(['a'])).items[0].name).toBe('Newest');
  const graph={revision:'r1',nodes:[item('a'),item('b')],edges:[{id:'1',source:ref('a'),target:ref('b'),weight:1}]};
  expect(coming.lay({type:'neighbors',ref:ref('a')},graph)).toMatchObject({nodes:[{ref:ref('a')}],edges:[]});
});

it('lays a value over a field and returns to the default without it',()=>{
  const coming=new Coming();coming.move('r1');
  const field=(key:string,value:unknown,other={})=>({ref:ref('c'),origin:'c',file:'',field:{key,name:key,type:'text',...other},values:{a:value===undefined?{state:'unset',explicit:false}:{state:'valid',explicit:true,value}}});
  const answer={revision:'r1',items:[field('one','x'),field('two',undefined),field('three','z',{default:'d'})],types:{}};
  coming.add([{id:'a',change:doc=>({...doc,attributes:{one:'x',two:'new'}})}]);
  const values=coming.lay({type:'editFields',owner:'c',ids:['a']},answer).items.map(item=>item.values.a);
  expect(values).toMatchObject([{value:'x',explicit:true},{value:'new',explicit:true},{value:'d',explicit:false}]);
});

it('forgets an edit some time after the project holds it',()=>{
  const coming=new Coming(),old=faces('r1');
  coming.move('r1');coming.add(star('star'))('r2');coming.move('r2');
  vi.advanceTimersByTime(31_000);
  expect(coming.lay(asked,old)).toBe(old);
});

it('shows an edit of a page at once, and a step back over everything before it',()=>{
  const coming=new Coming(),asked:Query={type:'sheet',ref:ref('a')},sheet=(name:string,shapes:string[])=>({id:'a',kind:'sheet',name,drawing:{unit:'m',shapes:shapes.map(id=>({id}))}});
  const answer={revision:'r1',state:'ready',sheet:{ref:ref('a'),name:'Plan',drawing:{unit:'m',shapes:[{id:'wall'}]},placements:[],links:[]}};
  const shown=()=>(coming.lay(asked,answer) as typeof answer).sheet.drawing.shapes.map(({id})=>id);
  coming.move('r1');
  coming.add([{id:'a',change:doc=>({...doc,drawing:{unit:'m',shapes:[{id:'wall'},{id:'door'}]}}) as never}]);
  expect(shown()).toEqual(['wall','door']);
  const other={...answer};
  expect(coming.lay({type:'sheet',ref:ref('b')},other)).toBe(other);
  // Two quick steps back: the second goes further than the first, in the order they were taken.
  coming.write([{op:'put',doc:sheet('Plan',['wall']) as never}],false,true);
  expect(coming.lay(asked,answer)).toBe(answer);
  coming.write([{op:'put',doc:sheet('Old plan',[]) as never}],false,true);
  expect(shown()).toEqual([]);
  expect((coming.lay(asked,answer) as typeof answer).sheet).toEqual({ref:ref('a'),name:'Old plan',drawing:{unit:'m',shapes:[]},placements:[],links:[]});
});

it('keeps laying edits over an answer that stays on screen while it is read again',()=>{
  const coming=new Coming(),asked:Query={type:'page',ids:['a']},answer={revision:'r1',items:[{ref:ref('a'),name:'Old',tags:[]}]};
  coming.move('r1');
  const shown=coming.lay(asked,answer);
  const drop=coming.add([{id:'a',change:doc=>({...doc,name:'New'})}]),next=coming.again(shown) as typeof answer;
  expect(next.items[0].name).toBe('New');
  expect(coming.again(next)).toBe(next);
  drop();
  expect(coming.again(next)).toBe(answer);
  const other={name:'Not an answer'};
  expect([coming.again(other),coming.again(undefined),coming.again('text')]).toEqual([other,undefined,'text']);
});
