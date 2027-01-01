import {expect,test} from 'vitest';
import {apart,arc,bundleFrom,bundleWidth,gather,leave} from '../../studio/views/bundles';

const nodes=[...'abcd'].map(key=>({key,group:key<'c'?'left':'right'}));
const link=(i:number,from:string,to:string,rest={})=>({key:'e'+i,from,to,active:false,...rest});
const many=(from:string,to:string)=>Array.from({length:bundleFrom},(_,i)=>link(i,from,to));
const areas=new Set(['left','right']);
const square=(x:number,y:number)=>[{x:x-10,y:y-10},{x:x+10,y:y-10},{x:x+10,y:y+10},{x:x-10,y:y+10}];

test('links between two areas become one line, whichever way they point',()=>{
  const edges=[...many('a','c'),link(900,'d','b')];
  const {bundles,bundled}=gather(nodes,edges,areas);
  expect(bundles).toEqual([{key:'["left","right"]',from:'left',to:'right',count:bundleFrom+1}]);
  expect(bundled.size).toBe(bundleFrom+1);
});
test('links inside an area, of a chosen record and of a table row stay apart',()=>{
  const edges=[...many('a','c'),link(901,'a','b'),link(902,'a','c',{active:true}),link(903,'a','c',{source:{slot:'x'}}),link(904,'a','c',{target:{slot:'x'}})];
  const {bundles,bundled}=gather(nodes,edges,areas);
  expect(bundles[0].count).toBe(bundleFrom);
  for(const id of [901,902,903,904])expect(bundled.has('e'+id)).toBe(false);
});
test('a few links, or no areas, are drawn as they are',()=>{
  expect(gather(nodes,many('a','c').slice(1),areas).bundles).toEqual([]);
  expect(gather(nodes,many('a','c'),new Set(['left'])).bundles).toEqual([]);
  const three=[...nodes,{key:'z',group:'alone'}];
  expect(gather(three,many('a','z'),areas).bundled.size).toBe(0);
});
test('single links fade in on the way closer',()=>{
  expect([.3,.85,1,1.15,2].map(apart).map(v=>+v.toFixed(2))).toEqual([0,0,.5,1,1]);
});
test('a line grows with its links and stays thin',()=>{
  expect(bundleWidth(1)).toBeCloseTo(.8);
  expect(bundleWidth(8)).toBeGreaterThan(bundleWidth(2));
  expect(bundleWidth(100000)).toBe(3);
});
test('a line runs from edge to edge and is gone when areas overlap',()=>{
  expect(leave(square(0,0),{x:0,y:0},{x:100,y:0})).toEqual({x:10,y:0});
  expect(leave(square(0,0),{x:0,y:0},{x:0,y:-50})).toEqual({x:0,y:-10});
  expect(arc(square(0,0),square(100,0))).toBe('M10.0 0.0Q50.0 8.0 90.0 0.0');
  expect(arc(square(0,0),square(15,0))).toBeUndefined();
});
