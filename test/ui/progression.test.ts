import {expect,test} from 'vitest';
import {codeOf,connectNeed,countNeeds,explainLock,faults,redrawSkill,redrawTree,waitsFor,type SkillDoc} from '../../studio/progression/model';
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

test('an edit of a skill is drawn the way the project will answer it',()=>{
  const skill=node('c',['a'],{face:{symbol:'star'},size:'notable',maxRank:3,gives:[{key:'x',name:'X',value:1}]}),set=(patch:object)=>(doc:SkillDoc)=>({...doc,progression:{...doc.progression,...patch}});
  expect(redrawSkill(skill,doc=>doc)).toEqual({...skill,description:undefined,field:undefined,requires:undefined});
  expect(redrawSkill(skill,set({size:'keystone',maxRank:5}))).toMatchObject({size:'keystone',maxRank:5,gives:skill.gives,rank:0});
  expect(redrawSkill(skill,set({size:undefined})).size).toBeUndefined();
  const art=redrawSkill(skill,doc=>({...doc,symbol:'crown',name:'New'}) as SkillDoc);
  expect([art.face,art.name]).toEqual([{symbol:'crown'},'New']);
  // The picture of the category is not known here, so the old one stays until the answer.
  expect(redrawSkill(skill,({symbol:_,...doc})=>doc as unknown as SkillDoc).face).toEqual({symbol:'star'});
  const two=redrawSkill(skill,doc=>connectNeed(doc,'needs',{project:'p',id:'b'},'1'),'needs');
  expect(two.prerequisites).toEqual([{node:'a',rank:1},{node:'b',rank:1}]);
  expect(redrawSkill(two,doc=>countNeeds(doc,'needs',true),'needs').prerequisites).toEqual([{node:'a',rank:1,group:'any'},{node:'b',rank:1,group:'any'}]);
  expect(redrawTree({id:'t',name:'T',points:3,look:'web'},set({points:4,look:undefined}))).toEqual({id:'t',name:'T',points:4,look:undefined});
});
