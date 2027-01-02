import {area,bounds,boundsOf,closed,flatten,inside,path,tidy,type At,type Box,type Corner,type Shape,type Sheet,type Unit} from './model';

// How a sheet of open ground is drawn. Nothing here changes what is stored: a
// coast is kept as a few corners and only looks like a coast.
export type Terrain={base?:string,open?:boolean,box:Box,size:number};
const natural=new Set(['land','water','forest','sand','rock','swamp','lava','ice']);
export const isGround=(shape:Shape)=>shape.type==='area'&&natural.has(shape.look??'');
const straight=(shape:Shape)=>!shape.points!.some(point=>point[2]);
const near=(a:number,b:number,size:number)=>Math.abs(a-b)<=size*.004;

// A plan with walls is a building. One with land, water or woods is a map.
export function terrainOf(sheet:Sheet,shapes:Shape[],unit:Unit):Terrain|undefined{
  if(sheet.kind!=='plan'||shapes.some(shape=>shape.type==='room'||shape.type==='wall')||!shapes.some(isGround))return;
  const spots=shapes.filter(shape=>shape.type!=='dimension'&&shape.type!=='text'),box=bounds(spots.flatMap(shape=>{const {x,y,width,height}=boundsOf(shape,unit);return [[x,y],[x+width,y+height]] as At[]})),size=Math.max(box.width,box.height);
  // The ground everything lies on goes on past the edge of the sheet.
  const base=spots.find(shape=>isGround(shape)&&straight(shape)&&shape.points!.length===4&&area(shape.points!)>=box.width*box.height*.97);
  if(base)return {base:base.id,open:true,box:boundsOf(base,unit),size};
  // Land and water can share the sheet instead. Then it has ground in every corner.
  const {x,y,width,height}=box,by=size*.004,grounds=spots.filter(isGround).map(shape=>flatten(shape.points!,true));
  const open=([[x+by,y+by],[x+width-by,y+by],[x+by,y+height-by],[x+width-by,y+height-by]] as At[]).every(at=>grounds.some(points=>inside(points,at)));
  return {...open&&{open},box,size};
}
// Smooth noise of a point, the same wherever two outlines meet.
const spot=(x:number,y:number,seed:number)=>{const value=Math.sin(x*127.1+y*311.7+seed*74.7)*43758.5453;return value-Math.floor(value)-.5};
function noise(x:number,y:number,seed:number){
  const [i,j]=[Math.floor(x),Math.floor(y)],[u,v]=[x-i,y-j].map(part=>part*part*(3-2*part));
  return (spot(i,j,seed)*(1-u)+spot(i+1,j,seed)*u)*(1-v)+(spot(i,j+1,seed)*(1-u)+spot(i+1,j+1,seed)*u)*v;
}
const waves=[[16,.3],[42,.34],[110,.36]];
function worn([x,y]:At,{box,size}:Terrain):At{
  let dx=0,dy=0;
  const [a,b]=[(x-box.x)/size,(y-box.y)/size];
  waves.forEach(([times,part],i)=>{dx+=noise(a*times,b*times,i*2+1)*part/times;dy+=noise(a*times,b*times,i*2+2)*part/times});
  return [tidy(x+dx*size),tidy(y+dy*size)];
}
// What reaches the edge of the sheet goes on behind it.
function beyond([x,y]:At,{open,box,size}:Terrain):At{
  if(!open)return [x,y];
  const far=size*6;
  return [near(x,box.x,size)?x-far:near(x,box.x+box.width,size)?x+far:x,near(y,box.y,size)?y-far:near(y,box.y+box.height,size)?y+far:y];
}
const outside=(at:At,{box,size}:Terrain)=>at[0]<box.x-size*.01||at[1]<box.y-size*.01||at[0]>box.x+box.width+size*.01||at[1]>box.y+box.height+size*.01;
const kept=new WeakMap<Shape,{terrain:Terrain,d:string}>();
// The outline of a ground or the course of a river as it is drawn.
export function natureOf(shape:Shape,terrain:Terrain):string{
  const known=kept.get(shape);
  if(known?.terrain===terrain)return known.d;
  const round=closed(shape),points=shape.points!,plain=straight(shape),list=points.flatMap((point,i):Corner[]=>{
    const at:At=[point[0],point[1]],far=beyond(at,terrain);
    if(far[0]===at[0]&&far[1]===at[1])return [point];
    // The corner itself stays, so the shore before and after it keeps its bend.
    const inner=(other?:Corner)=>{const to=other&&beyond([other[0],other[1]],terrain);return !!to&&to[0]===other![0]&&to[1]===other![1]},before=inner(points[i-1]??(round?points.at(-1):undefined)),after=inner(points[i+1]??(round?points[0]:undefined));
    return [...before?[at]:[],far,...after?[point]:[]];
  });
  let d:string;
  // A side along the edge is out of sight, and a straight one stays straight.
  if(plain||!round&&shape.look!=='river')d=path(list,round);
  else{
    const raw=flatten(list,round),step=terrain.size/220,fine:At[]=[];
    raw.forEach((from,i)=>{
      const to=raw[i+1]??(round?raw[0]:undefined),long=to?Math.hypot(to[0]-from[0],to[1]-from[1]):0;
      fine.push(from);
      if(!to)return;
      // Far behind the edge nobody looks, so a side that leaves the sheet is only worn near it.
      const count=Math.round(long/step),near=Math.round(terrain.size*1.5/step),[start,end]=[outside(from,terrain),outside(to,terrain)];
      for(let n=1;n<count;n++)if(start&&end?false:start?count-n<near:n<near||!end)fine.push([from[0]+(to[0]-from[0])*n/count,from[1]+(to[1]-from[1])*n/count]);
    });
    // A river still ends where its place is.
    d=path(fine.map((at,i)=>!round&&(!i||i===fine.length-1)?at:worn(at,terrain)),round);
  }
  kept.set(shape,{terrain,d});
  return d;
}
// Words that stand on open water are the name of that water.
export function afloat(shape:Shape,shapes:Shape[],{base}:Terrain):boolean{
  const sea=shapes.find(item=>item.id===base);
  return shape.type==='text'&&!!shape.at&&sea?.look==='water'&&!shapes.some(item=>item!==sea&&isGround(item)&&item.look!=='water'&&inside(flatten(item.points!,true),shape.at!));
}
// Grounds lie below, water runs over them, then ways, then what stands there.
const order=(shape:Shape)=>shape.type==='area'?0:shape.type==='line'?shape.look==='river'?1:shape.look==='ferry'||shape.look==='border'?2:3:4;
export const layered=(shapes:Shape[])=>shapes.map((shape,i)=>({shape,i})).sort((a,b)=>order(a.shape)-order(b.shape)||a.i-b.i).map(item=>item.shape);

// Small marks that say what the ground is. They keep their size on the screen.
export const textured=new Set(['forest','sand','rock','swamp']);
export const Textures=({id,near=1}:{id:string,near?:number})=><defs>{([
  ['forest',26,<g key="f" fill="#274a35"><path d="M6 11a3.4 3.4 0 1 1 6.8 0zM17 22.500a3.200 3.200 0 1 1 6.400 0z"/><path d="M9.400 11v2M20.200 22.500v2" stroke="#274a35" strokeWidth="1.200"/></g>],
  ['sand',16,<g key="s" fill="#d8c894" fillOpacity=".5"><circle cx="4" cy="5" r=".8"/><circle cx="12" cy="12" r=".8"/><circle cx="11" cy="3" r=".6"/></g>],
  ['rock',30,<g key="r" fill="none" stroke="#c9ccd4" strokeOpacity=".42" strokeWidth="1.200" strokeLinejoin="round"><path d="M4 13L9 5L14 13M9 5L10.500 9M18 27L22 20.500L26 27M22 20.500L23 24"/></g>],
  ['swamp',24,<g key="w" fill="none" stroke="#9fb08a" strokeOpacity=".5" strokeWidth="1.100"><path d="M3 8H11M6 8V5M8 8V4M14 19H22M17 19V16M19 19V15"/></g>]
] as const).map(([name,size,marks])=><pattern key={name} id={id+name} width={size} height={size} patternUnits="userSpaceOnUse" patternTransform={'scale('+near+')'}>{marks}</pattern>)}</defs>;
export function Ground({shapes,terrain}:{shapes:Shape[],terrain:Terrain}){
  const base=shapes.find(shape=>shape.id===terrain.base),{box,size}=terrain,far=size*6;
  const coast=base?.look==='water'?shapes.filter(shape=>shape!==base&&isGround(shape)&&shape.look!=='water').map(shape=>natureOf(shape,terrain)).join(''):'';
  return <>{base&&<g data-look={base.look}><rect className="dw-base" x={box.x-far} y={box.y-far} width={box.width+far*2} height={box.height+far*2}/></g>}
    {coast&&<><path className="dw-shoal" data-far d={coast}/><path className="dw-shoal" data-mid d={coast}/><path className="dw-shoal" data-near d={coast}/></>}</>;
}
