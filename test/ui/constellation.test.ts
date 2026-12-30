import {describe,expect,it} from 'vitest';
import {gainText,settle,totals,wayTo} from '../../studio/progression/web';
import type {RankNode} from '../../studio/pages/types';

type Need=string|{node:string,rank?:number,group?:string};
const node=(id:string,needs:Need[]=[],extra:Partial<RankNode>={}):RankNode=>({node:id,name:id,rank:0,maxRank:1,cost:1,state:'locked',reasons:[],
  prerequisites:needs.map(need=>typeof need==='string'?{node:need,rank:1}:{rank:1,...need}),...extra});

describe('the way to a skill',()=>{
  // start - a - b - goal, and a dear short cut start - dear - goal
  const nodes=(extra:Record<string,Partial<RankNode>>={})=>[node('start',[],extra.start),node('a',['start'],extra.a),node('b',['a'],extra.b),
    node('dear',['start'],{cost:5,...extra.dear}),node('goal',['b','dear'],extra.goal)];
  it('takes the cheapest line of a constellation, not the shortest',()=>{
    expect(wayTo(nodes(),'goal',true)).toEqual({path:['start','a','b','goal'],cost:4});
    expect(wayTo(nodes({dear:{cost:2}}),'goal',true)).toEqual({path:['start','dear','goal'],cost:4});
  });
  it('goes on from what is learned and runs lines backwards',()=>{
    expect(wayTo(nodes({goal:{rank:1}}),'b',true)).toEqual({path:['b'],cost:1});
    expect(wayTo(nodes({start:{rank:1},a:{rank:1}}),'goal',true)).toEqual({path:['b','goal'],cost:2});
  });
  it('adds the ranks a line asks for',()=>{
    const list=[node('a',[],{maxRank:3,cost:2}),node('b',[{node:'a',rank:3}])];
    expect(wayTo(list,'b',true)).toEqual({path:['a','a','a','b'],cost:7});
    expect(wayTo(list,'b',false)).toEqual({path:['a','a','a','b'],cost:7});
    expect(wayTo([{...list[0],rank:2},list[1]],'b',true)).toEqual({path:['a','b'],cost:3});
  });
  it('goes around a skill whose own condition is not met, or says what blocks it',()=>{
    const shut={reasons:[{code:'CONDITION'}]};
    expect(wayTo(nodes({a:shut}),'goal',true)).toEqual({path:['start','dear','goal'],cost:7});
    expect(wayTo(nodes({goal:shut}),'goal',true)).toEqual({blocked:'goal'});
    expect(wayTo(nodes({a:shut}),'goal',false)).toEqual({blocked:'a'});
  });
  it('learns everything a card asks for, once, and the cheapest of a choice',()=>{
    expect(wayTo(nodes(),'goal',false)).toEqual({path:['start','a','b','dear','goal'],cost:9});
    const any=[...nodes().slice(0,4),node('goal',[{node:'b',group:'any'},{node:'dear',group:'any'}])];
    expect(wayTo(any,'goal',false)).toEqual({path:['start','a','b','goal'],cost:4});
    expect(wayTo(any.map(item=>item.node==='dear'?{...item,rank:1}:item),'goal',false)).toEqual({path:['goal'],cost:1});
  });
  it('raises a learned skill by one rank and stops at the highest',()=>{
    expect(wayTo([node('a',[],{rank:1,maxRank:3})],'a',true)).toEqual({path:['a'],cost:1});
    expect(wayTo([node('a',[],{rank:3,maxRank:3})],'a',true)).toBeUndefined();
  });
});
describe('places of a constellation',()=>{
  const wide=[node('s'),...Array.from({length:6},(_,i)=>node('m'+i,['s'])),...Array.from({length:36},(_,i)=>node('e'+i,['m'+i%6]))];
  const closest=(spots:Map<string,{x:number,y:number}>)=>{const all=[...spots.values()];return Math.min(...all.flatMap((a,i)=>all.slice(i+1).map(b=>Math.hypot(a.x-b.x,a.y-b.y))))};
  it('puts every skill apart from the others and the same way each time',()=>{
    const spots=settle(wide);
    expect(spots.size).toBe(43);expect(spots.get('s')).toEqual({x:0,y:0});
    expect(closest(spots)).toBeGreaterThan(100);
    expect([...settle(wide)]).toEqual([...spots]);
    const loose=settle([node('x',['y']),node('y',['x']),node('p'),node('q')]);
    expect(loose.size).toBe(4);expect(closest(loose)).toBeGreaterThan(60);
  });
  it('keeps saved places and finds room for a new skill beside its neighbour',()=>{
    const kept=Object.fromEntries([...settle(wide)].map(([id,at])=>[id,[at.x,at.y] as [number,number]]));
    const spots=settle([...wide,node('new',['s'])],kept);
    for(const [id,[x,y]] of Object.entries(kept))expect(spots.get(id)).toEqual({x,y});
    expect(closest(spots)).toBeGreaterThan(60);
  });
});
it('adds up what the learned ranks give',()=>{
  const damage=(value:number)=>({key:'damage',name:'Damage',unit:'%',value});
  const sum=totals([node('a',[],{rank:2,gives:[damage(5)]}),node('b',[],{rank:1,gives:[damage(.1),{key:'speed',name:'Speed',value:-2}]}),node('c',[],{gives:[damage(99)]})]);
  expect(sum.map(gainText)).toEqual(['+10.1% Damage','−2 Speed']);
});
