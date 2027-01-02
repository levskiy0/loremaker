import {describe,expect,it} from 'vitest';
import {arranger,distance,gainText,settle,totals,wayTo} from '../../studio/progression/web';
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
  it('takes the shorter of two equally dear ways, and says so when the skill itself is shut',()=>{
    const list=[node('start'),node('a',['start']),node('b',['a']),node('dear',['start'],{cost:2}),node('goal',['b','dear'])];
    for(const nodes of [list,[...list].reverse()])expect(wayTo(nodes,'goal',true)).toEqual({path:['start','dear','goal'],cost:4});
    const shut=node('goal',['a'],{reasons:[{code:'CONDITION'}] as RankNode['reasons']});
    expect(wayTo([node('start'),node('a',['start']),shut],'goal',true)).toEqual({blocked:'goal'});
  });
  it('adds the ranks a line asks for',()=>{
    const list=[node('a',[],{maxRank:3,cost:2}),node('b',[{node:'a',rank:3}])];
    expect(wayTo(list,'b',true)).toEqual({path:['a','a','a','b'],cost:7});
    expect(wayTo(list,'b',false)).toEqual({path:['a','a','a','b'],cost:7});
    expect(wayTo([{...list[0],rank:2},list[1]],'b',true)).toEqual({path:['a','b'],cost:3});
  });
  it('finds the cheap way even when the dear one is met first',()=>{
    const [start,a,b,dear,goal]=nodes();
    expect(wayTo([start,dear,a,b,{...goal,prerequisites:[...goal.prerequisites].reverse()}],'goal',true)).toEqual({path:['start','a','b','goal'],cost:4});
    // x is cheap itself, but the line from it asks for five ranks.
    const list=[node('x',[],{maxRank:5}),node('y',[],{cost:2}),node('goal',[{node:'x',rank:5},'y'])];
    expect(wayTo(list,'goal',true)).toEqual({path:['y','goal'],cost:3});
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
  it('compares choices by all their steps and passes over what is shut',()=>{
    const list=(extra:Record<string,Partial<RankNode>>={})=>[node('a',[],{maxRank:3}),node('b',[{node:'a',rank:3}],extra.b),node('c',[],{cost:3,...extra.c}),
      node('goal',[{node:'b',group:'any'},{node:'c',group:'any'}])];
    expect(wayTo(list(),'goal',false)).toEqual({path:['c','goal'],cost:4});
    expect(wayTo(list({c:{cost:5}}),'goal',false)).toEqual({path:['a','a','a','b','goal'],cost:5});
    expect(wayTo(list({c:{reasons:[{code:'CONDITION'}]}}),'goal',false)).toEqual({path:['a','a','a','b','goal'],cost:5});
    // Of two ways for one price the shorter wins.
    const even=[node('s'),node('x',['s']),node('y',['x']),node('z',['s'],{cost:2}),node('goal',['y','z'])];
    expect(wayTo(even,'goal',true)).toEqual({path:['s','z','goal'],cost:4});
    expect(wayTo([node('s'),node('alone',['gone'])],'alone',true)).toEqual({blocked:'alone'});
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
  it('draws joined branches without tangling their lines',()=>{
    // A ring of six around the start, each joined to the next, and an end over every second pair.
    const loop=Array.from({length:6},(_,i)=>node('m'+i,i?['s','m'+(i-1)]:['s'])),list=[node('s'),...loop,...[0,2,4].map(i=>node('e'+i,['m'+i,'m'+(i+1)]))];
    const spots=settle(list),lines=list.flatMap(item=>item.prerequisites.map(need=>[item.node,need.node]));
    const side=(a:string,b:string,c:string)=>{const [p,q,r]=[a,b,c].map(id=>spots.get(id)!);return Math.sign((q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x))};
    const crossed=lines.flatMap(([a,b],i)=>lines.slice(i+1).filter(([c,d])=>new Set([a,b,c,d]).size===4&&side(a,b,c)!==side(a,b,d)&&side(c,d,a)!==side(c,d,b)));
    expect(crossed).toEqual([]);
    expect(closest(spots)).toBeGreaterThan(90);
    for(const [a,b] of lines)expect(Math.hypot(spots.get(a)!.x-spots.get(b)!.x,spots.get(a)!.y-spots.get(b)!.y)).toBeLessThan(260);
  });
  it('leaves the stars of existing trees exactly where they were',()=>{
    // Most trees have no saved places. Any change here moves every one of them.
    const places=(list:RankNode[],kept?:Record<string,[number,number]>)=>Object.fromEntries([...settle(list,kept)].map(([id,{x,y}])=>[id,[x,y]]));
    expect(places([node('s'),node('a',['s']),node('b',['s']),node('c',['a']),node('d',['a','b']),node('e',['c']),node('f',['c','d'])]))
      .toEqual({s:[0,0],a:[178,65],b:[-74,136],c:[375,130],d:[93,206],e:[564,106],f:[266,264]});
    expect(places([node('s'),node('t'),node('a',['s']),node('b',['t']),node('c',['a','b']),node('d',['c'])]))
      .toEqual({s:[0,0],t:[-586,0],a:[-118,0],b:[-411,0],c:[-236,0],d:[118,0]});
    expect(places([node('s'),node('a',['s'])])).toEqual({s:[0,0],a:[0,132]});
    expect(places([node('s'),node('a',['s']),node('b',['s']),node('c',['b']),node('x',['s']),node('lone')],{s:[0,0],a:[132,0]}))
      .toEqual({s:[0,0],a:[132,0],b:[51,122],c:[183,122],x:[-93,93],lone:[102,244]});
  });
  it('lays out a very large tree in no time',()=>{
    const big=[node('s'),...Array.from({length:239},(_,i)=>node('n'+i,[i<6?'s':'n'+Math.floor(i/3)]))];
    // Against the same number of bare distances on the same machine, so that
    // neither a slow nor a busy one is taken for slow code.
    const quickest=(work:()=>void)=>Math.min(...[0,1,2].map(()=>{const from=process.cpuUsage();work();const {user,system}=process.cpuUsage(from);return (user+system)/1000}));
    let sum=0;
    const bare=quickest(()=>{for(let i=0;i<320*240*239/2;i++)sum+=Math.hypot(i%977,i%613)});
    expect(sum).toBeGreaterThan(0);
    const spent=quickest(()=>{expect(settle(big).size).toBe(240)});
    expect(spent).toBeLessThan(bare*3);
  });
  it('measures distances exactly as Math.hypot does, so that no star moves',()=>{
    expect(distance(0,0)).toBe(0);
    for(let i=1;i<2000;i++){const x=Math.sin(i)*i*3.7,y=Math.cos(i*7)*900/i;expect(distance(x,y)).toBe(Math.hypot(x,y))}
  });
  it('is worked out again only when the skills, their lines or the saved places change',()=>{
    const arrange=arranger(),first=arrange(wide);
    expect([...first]).toEqual([...settle(wide)]);
    // Hovering, learning and a fresh answer of the same tree leave the stars where they are.
    expect(arrange(wide.map(item=>({...item,rank:1,state:'learned' as const})),{})).toBe(first);
    const joined=[...wide,node('new',['s'])],more=arrange(joined);
    expect(more.has('new')).toBe(true);
    const relinked=[...wide,node('new',[wide.at(-1)!.node])];
    expect([...arrange(relinked)]).toEqual([...settle(relinked)]);
    const places={[wide[0].node]:[40,50] as [number,number]};
    expect(arrange(relinked,places).get(wide[0].node)).toEqual({x:40,y:50});
  });
  it('goes further out when every place near the neighbour is taken',()=>{
    const ring=Array.from({length:16},(_,i)=>node('m'+i,['s'])),
      kept=Object.fromEntries([['s',[0,0]],...ring.map(({node},i)=>[node,[Math.round(Math.cos(i*Math.PI/8)*132),Math.round(Math.sin(i*Math.PI/8)*132)]])]) as Record<string,[number,number]>;
    const at=settle([node('s'),...ring,node('new',['s'])],kept).get('new')!;
    expect(Math.hypot(at.x,at.y)).toBeCloseTo(132*2.4,0);
  });
  it('keeps saved places and finds room for a new skill beside its neighbour',()=>{
    const kept=Object.fromEntries([...settle(wide)].map(([id,at])=>[id,[at.x,at.y] as [number,number]]));
    const spots=settle([...wide,node('new',['s'])],kept);
    for(const [id,[x,y]] of Object.entries(kept))expect(spots.get(id)).toEqual({x,y});
    expect(closest(spots)).toBeGreaterThan(60);
    // Close to the skill it belongs to, even when that side is crowded.
    const beside=settle([node('a'),node('b',['a']),node('c',['a']),node('new',['a'])],{a:[0,0],b:[132,0],c:[900,0]}).get('new')!;
    expect(Math.round(Math.hypot(beside.x,beside.y))).toBe(132);expect(Math.hypot(beside.x-132,beside.y)).toBeGreaterThanOrEqual(130);
    // A stranger goes under everything else, not on top of it.
    const stranger=settle([node('a'),node('low'),node('new')],{a:[0,0],low:[0,500]}).get('new')!;
    expect(Math.round(Math.hypot(stranger.x,stranger.y-500))).toBe(132);
  });
});
it('adds up what the learned ranks give',()=>{
  const damage=(value:number)=>({key:'damage',name:'Damage',unit:'%',value});
  const sum=totals([node('a',[],{rank:2,gives:[damage(5)]}),node('b',[],{rank:1,gives:[damage(.1),{key:'speed',name:'Speed',value:-2}]}),node('c',[],{gives:[damage(99)]})]);
  expect(sum.map(gainText)).toEqual(['+10.1% Damage','−2 Speed']);
  expect(gainText({key:'air',name:'Air',unit:'s',value:3})).toBe('+3 s Air');
});
