import {expect,test} from 'vitest';
import {codeOf,connectNeed,countNeeds,explainLock,faults,waitsFor,type SkillDoc} from '../../studio/progression/model';
import type {RankNode} from '../../studio/pages/types';

const node=(id:string,needs:string[]=[],extra:Partial<RankNode>={}):RankNode=>({node:id,name:id.toUpperCase(),rank:0,maxRank:1,cost:1,state:'locked',reasons:[],prerequisites:needs.map(node=>({node,rank:1})),...extra});
test('a line that would close a circle is recognised, a second way down is not',()=>{
  const nodes=[node('a'),node('b',['a']),node('c',['b']),node('d',['a','c'])];
  expect([waitsFor(nodes,'d','a'),waitsFor(nodes,'c','a'),waitsFor(nodes,'a','d'),waitsFor(nodes,'b','c'),waitsFor(nodes,'a','a')]).toEqual([true,true,false,false,true]);
  expect(waitsFor([node('x',['y']),node('y',['x'])],'x','gone')).toBe(false);
});
test('says what is missing with names, ranks and points',()=>{
  const nodes=[node('a',[],{maxRank:3}),node('b')];
  const locked=node('c',[],{requires:{op:'x'},reasons:[{code:'REQUIRES',node:'a',need:2},{code:'REQUIRES',node:'b',need:1},{code:'REQUIRES_ANY',of:[{node:'a',need:1},{node:'b',need:1}]},{code:'CONDITION'},{code:'POINTS',need:1},{code:'POINTS',need:4}]});
  expect(explainLock(locked,nodes,()=>'Level ≥ 3')).toEqual(['Learn A at rank 2 first','Learn B first','Learn A at rank 1 or B first','Only when Level ≥ 3','Needs 1 more point','Needs 4 more points']);
});
test('new lines count like the ones before and are never doubled',()=>{
  const doc={lore:2,kind:'entity',id:'s',category:'c',body:'',relations:[{id:'own',type:'owns',weight:2,target:{project:'p',id:'a'}}]} as unknown as SkillDoc;
  const ref=(id:string)=>({project:'p',id});
  const one=connectNeed(doc,'needs',ref('a'),'1');
  expect(connectNeed(one,'needs',ref('a'),'2')).toBe(one);
  const any=countNeeds(one,'needs',true),two=connectNeed(any,'needs',ref('b'),'3');
  expect(two.relations!.map((edge:any)=>[edge.id,edge.group])).toEqual([['own',undefined],['1','any'],['3','any']]);
  expect(countNeeds(two,'needs',false).relations!.every((edge:any)=>!('group' in edge))).toBe(true);
});
test('finds the known fault in an error',()=>{
  expect([codeOf(Error('REQUIREMENT_CYCLE: a -> b'),faults),codeOf(Error('NOT_FOUND'),faults)]).toEqual(['REQUIREMENT_CYCLE',undefined]);
});
