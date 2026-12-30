import {expect,test} from 'vitest';
import {tip,trace,wire,type Wire} from '../../studio/kit/elbow';
import {layered} from '../../studio/kit/layered';

const at=(x:number,y:number)=>({x,y});
const square=(points:{x:number,y:number}[])=>points.slice(1).every((point,i)=>Math.abs(point.x-points[i].x)<.1||Math.abs(point.y-points[i].y)<.1);
const line=(id:string,start:[number,number],end:[number,number],more:Partial<Wire>={}):Wire=>({id,start:at(...start),end:at(...end),...more});

test('a line has square turns only and enters its box straight, both ways',()=>{
  for(const way of ['down','right'] as const){
    const turn=([x,y]:[number,number]):[number,number]=>way==='down'?[x,y]:[y,x];
    const {points}=wire([line('a',turn([0,0]),turn([200,100]))],way).get('a')!;
    expect(square(points)).toBe(true);
    expect(points).toHaveLength(4);
    const [before,end]=points.slice(-2),along=way==='down'?end.y-before.y:end.x-before.x;
    expect(way==='down'?before.x:before.y).toBe(200);
    expect(along).toBeGreaterThan(tip);
  }
});
test('answers of one box share their turn, lines of two boxes never lie on each other',()=>{
  const got=wire([line('a',[0,0],[-200,100]),line('b',[0,0],[200,100]),line('c',[100,0],[-100,100])],'down');
  const turn=(id:string)=>got.get(id)!.points[1].y;
  expect(turn('a')).toBe(turn('b'));
  expect(Math.abs(turn('c')-turn('a'))).toBeGreaterThan(6);
  for(const id of ['a','b','c']){expect(turn(id)).toBeGreaterThan(5);expect(turn(id)).toBeLessThan(100-tip)}
});
test('named lines of two boxes enter side by side in the order they come, names do not cover each other',()=>{
  const got=wire([line('right',[300,0],[100,120],{label:true}),line('left',[-100,0],[100,120],{label:true})],'down');
  const [left,right]=['left','right'].map(id=>got.get(id)!);
  expect(left.points.at(-1)!.x).toBeLessThan(right.points.at(-1)!.x);
  expect(Math.abs(left.label.y-right.label.y)).toBeGreaterThanOrEqual(20);
  for(const {points,label} of [left,right])expect(label.x).toBe(points.at(-1)!.x);
  // Without names they simply join.
  const plain=wire([line('a',[300,0],[100,120]),line('b',[-100,0],[100,120])],'down');
  expect(plain.get('a')!.points.at(-1)).toEqual(plain.get('b')!.points.at(-1));
});
test('two answers to the same place stand one under another before it',()=>{
  const got=wire(['a','b','c'].map(id=>line(id,[0,0],[150,130],{label:true})),'down'),rows=['a','b','c'].map(id=>got.get(id)!.label.y);
  expect(rows[1]-rows[0]).toBeGreaterThanOrEqual(20);expect(rows[2]-rows[1]).toBeGreaterThanOrEqual(20);
  expect(Math.max(...rows)).toBeLessThan(130-tip);
});
test('a line that goes back leaves and returns around both boxes',()=>{
  const {points}=wire([line('back',[0,200],[0,0],{around:130})],'down').get('back')!;
  expect(square(points)).toBe(true);
  expect(Math.max(...points.map(point=>point.x))).toBe(130);
  expect(points.at(-2)!.y).toBeLessThan(0);
});
test('a long line stays out of every box on its way',()=>{
  const boxes=['a','b','c','d','side'].map((id,i)=>({id,width:160,height:i===4?120:60}));
  const arrows=[['a','b'],['b','c'],['c','d'],['a','d'],['a','side']].map(([from,to])=>({id:from+to,from,to,label:from==='a'?'name':undefined}));
  const {points,routes}=layered(boxes,arrows,'down'),half=(id:string)=>boxes.find(box=>box.id===id)!.height/2;
  const got=wire(arrows.map(({id,from,to,label})=>({id,start:at(points.get(from)!.x,points.get(from)!.y+half(from)),end:at(points.get(to)!.x,points.get(to)!.y-half(to)),lane:routes.get(id),label:!!label})),'down');
  for(const {points:way} of got.values()){
    expect(square(way)).toBe(true);
    for(const [i,b] of way.slice(1).entries())for(const box of boxes){
      const a=way[i],{x,y}=points.get(box.id)!;
      const inside=Math.max(a.x,b.x)>x-box.width/2+1&&Math.min(a.x,b.x)<x+box.width/2-1&&Math.max(a.y,b.y)>y-box.height/2+1&&Math.min(a.y,b.y)<y+box.height/2-1;
      expect(inside,box.id).toBe(false);
    }
  }
});
test('the drawn line ends where its arrowhead begins',()=>{
  expect(trace([at(0,0),at(0,50)])).toBe('M0.0 0.0 L0.0 '+(50-tip)+'.0');
  expect(trace([at(0,0),at(0,40),at(60,40),at(60,100)])).toMatch(/^M0\.0 0\.0 L0\.0 31\.0 Q0\.0 40\.0 9\.0 40\.0 .* L60\.0 90\.0$/);
});
