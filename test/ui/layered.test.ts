import {expect,test} from 'vitest';
import {layered,type Arrow,type Box} from '../../studio/kit/layered';

const box=(id:string,width=160,height=60):Box=>({id,width,height});
const arrow=(from:string,to:string):Arrow=>({id:from+'-'+to,from,to});
function overlaps(boxes:Box[],points:Map<string,{x:number,y:number}>){
  return boxes.flatMap((a,i)=>boxes.slice(i+1).filter(b=>{
    const p=points.get(a.id)!,q=points.get(b.id)!;
    return Math.abs(p.x-q.x)<(a.width+b.width)/2&&Math.abs(p.y-q.y)<(a.height+b.height)/2;
  }).map(b=>a.id+'/'+b.id));
}

test('arrows run in one direction and boxes never overlap',()=>{
  const boxes=['a','b','c','d','e','f'].map((id,i)=>box(id,120+i*20,40+i*12));
  const arrows=[arrow('a','b'),arrow('a','c'),arrow('b','d'),arrow('c','d'),arrow('d','e'),arrow('a','e'),arrow('c','f')];
  const {points}=layered(boxes,arrows);
  for(const {from,to} of arrows)expect(points.get(from)!.x).toBeLessThan(points.get(to)!.x);
  expect(overlaps(boxes,points)).toEqual([]);
  const down=layered(boxes,arrows,'down');
  for(const {from,to} of arrows)expect(down.points.get(from)!.y).toBeLessThan(down.points.get(to)!.y);
  expect(overlaps(boxes,down.points)).toEqual([]);
});

test('a loop, a self arrow and an unknown target still give a complete picture',()=>{
  const boxes=['a','b','c'].map(id=>box(id));
  const {points,routes}=layered(boxes,[arrow('a','b'),arrow('b','c'),arrow('c','a'),arrow('b','b'),arrow('c','gone')]);
  expect([...points.keys()].sort()).toEqual(['a','b','c']);
  expect(points.get('a')!.x).toBeLessThan(points.get('b')!.x);
  // The returning arrow passes the middle layer in its own lane.
  expect(routes.get('c-a')).toHaveLength(2);
  expect(Math.abs(routes.get('c-a')![0].y-points.get('b')!.y)).toBeGreaterThan(30);
});

test('the same graph gives the same picture, and separate parts keep apart',()=>{
  const boxes=Array.from({length:60},(_,i)=>box('n'+i,150,50+i%3*30));
  const arrows=Array.from({length:24},(_,i)=>arrow('n'+i,'n'+(i+7)));
  const first=layered(boxes,arrows),second=layered(boxes,arrows);
  expect([...first.points]).toEqual([...second.points]);
  expect(overlaps(boxes,first.points)).toEqual([]);
  expect(first.width/first.height).toBeGreaterThan(.5);
  expect(first.width/first.height).toBeLessThan(4);
});

test('two hundred nodes and four hundred arrows are placed within a frame budget',()=>{
  const boxes=Array.from({length:200},(_,i)=>box('n'+i));
  const arrows=Array.from({length:400},(_,i)=>({id:'e'+i,from:'n'+i%180,to:'n'+Math.min(199,i%180+1+i*7%19)}));
  layered(boxes,arrows);
  const start=process.cpuUsage();
  const {points}=layered(boxes,arrows);
  expect(process.cpuUsage(start).user/1000).toBeLessThan(120);
  expect(overlaps(boxes,points)).toEqual([]);
});

test('few crossings: parallel chains stay parallel whatever order they are given in',()=>{
  const boxes=['s','a1','b1','c1','c2','a2','b2'].map(id=>box(id));
  const {points}=layered(boxes,[arrow('s','a1'),arrow('s','b1'),arrow('s','c1'),arrow('a1','a2'),arrow('b1','b2'),arrow('c1','c2')]);
  const order=(ids:string[])=>[...ids].sort((p,q)=>points.get(p)!.y-points.get(q)!.y).map(id=>id[0]).join('');
  expect(order(['a1','b1','c1'])).toBe(order(['a2','b2','c2']));
});
test('neighbours keep the same gap, a chain is a straight line',()=>{
  const boxes=[box('a',100,40),box('b',200,80),box('c',100,40)];
  const chain=layered(boxes,[arrow('a','b'),arrow('b','c')]).points;
  expect(new Set(['a','b','c'].map(id=>Math.round(chain.get(id)!.y))).size).toBe(1);
  const right=(id:string,width:number)=>chain.get(id)!.x+width/2;
  expect(chain.get('b')!.x-100-right('a',100)).toBeCloseTo(chain.get('c')!.x-50-right('b',200));
  const fan=layered([box('s'),box('p',160,40),box('q',160,100),box('r',160,60)],[arrow('s','p'),arrow('s','q'),arrow('s','r')]);
  const edges=[['p',40],['q',100],['r',60]].map(([id,height])=>({at:fan.points.get(id as string)!.y,half:+height/2})).sort((a,b)=>a.at-b.at);
  expect(edges.slice(1).map((edge,i)=>Math.round(edge.at-edge.half-edges[i].at-edges[i].half))).toEqual([26,26]);
  expect(fan.points.get('s')!.y).toBeGreaterThan(edges[0].at);
  expect(fan.points.get('s')!.y).toBeLessThan(edges[2].at);
});
test('the picture reports the room it takes, and loose boxes fill rows',()=>{
  const boxes=Array.from({length:12},(_,i)=>box('n'+i,160,60));
  const {points,width,height}=layered(boxes,[]);
  const all=boxes.map(item=>points.get(item.id)!);
  expect(Math.min(...all.map(p=>p.x))).toBe(80);
  expect(Math.min(...all.map(p=>p.y))).toBe(30);
  expect(Math.max(...all.map(p=>p.x))+80).toBe(width);
  expect(Math.max(...all.map(p=>p.y))+30).toBe(height);
  expect(new Set(all.map(p=>p.y)).size).toBeGreaterThan(1);
  expect(overlaps(boxes,points)).toEqual([]);
});
test('a loop without a beginning is still laid out from one box to the next',()=>{
  const {points}=layered(['a','b','c'].map(id=>box(id)),[arrow('a','b'),arrow('b','c'),arrow('c','a')]);
  expect(points.get('a')!.x).toBeLessThan(points.get('b')!.x);
  expect(points.get('b')!.x).toBeLessThan(points.get('c')!.x);
});
