import type {Ref} from '../host';

// Shapes of a drawing in its own units: x goes right, y goes down. Everything
// here is plain arithmetic, so it is tested without a screen.
export type At=[number,number];
// The third number bends the way to the next point: 1 is a half circle to the left.
export type Corner=[number,number,number?];
export type Unit='mm'|'cm'|'m'|'km';
export type ShapeType='place'|'line'|'area'|'room'|'wall'|'door'|'item'|'lift'|'route'|'dimension'|'text';
export type FieldLink={ref:Ref,path:(string|number)[]};
export type Shape={id:string,type:ShapeType,sheet?:string,ref?:Ref,name?:string,look?:string,color?:string,up?:number,high?:number,
  at?:At,points?:Corner[],size?:At,turn?:number,width?:number,count?:number,step?:number,text?:string,sheets?:string[],
  from?:At,to?:At|{sheet:string,at?:At},offset?:number,field?:FieldLink,link?:{from:Ref,to:Ref,edge:string}};
export type SheetKind='plan'|'section'|'facade'|'wall'|'view';
export type Sheet={id:string,name?:string,kind:SheetKind,level?:number,height?:number,line?:Corner[],depth?:number,
  base?:{asset:{collection:string,id:string},at:At,width:number,opacity?:number}};
export type Drawing={of?:Ref,unit:Unit,category?:string,relation?:string,grid?:{step:number,snap?:boolean},sheets?:Sheet[],shapes?:Shape[]};
export type Box={x:number,y:number,width:number,height:number};

const inMetres:Record<Unit,number>={mm:.001,cm:.01,m:1,km:1000};
const tiny=1e-6;
export const tidy=(value:number)=>Math.round(value*1e6)/1e6+0;
export function convert(value:number,from:string,to:string):number|undefined{
  const [a,b]=[from,to].map(unit=>{const key=unit.trim().toLowerCase();return Object.hasOwn(inMetres,key)?inMetres[key as Unit]:undefined});
  return a&&b?tidy(value*a/b):undefined;
}
export const measure=(value:number,unit:string)=>Number(value.toFixed(2))+0+' '+unit;
// What a floor, a door or a person measures here, given in metres.
export const metres=(value:number,unit:Unit)=>tidy(value/inMetres[unit]);

const less=(a:Corner|At,b:Corner|At):At=>[a[0]-b[0],a[1]-b[1]];
export const distance=(a:Corner|At,b:Corner|At)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const middle=(a:Corner|At,b:Corner|At):At=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
export const top=(a:Corner,b:Corner):At=>{const m=middle(a,b),bend=a[2]??0;return [m[0]+(b[1]-a[1])/2*bend,m[1]-(b[0]-a[0])/2*bend]};
export function bendOf(a:Corner,b:Corner,pulled:At,flat=0):number{
  const chord=distance(a,b);
  if(chord<tiny)return 0;
  const m=middle(a,b),aside=((pulled[0]-m[0])*(b[1]-a[1])-(pulled[1]-m[1])*(b[0]-a[0]))/chord;
  return Math.abs(aside)<=flat?0:Math.max(-4,Math.min(4,tidy(aside/(chord/2))));
}
const pairs=(points:Corner[],closed=false):[Corner,Corner][]=>points.slice(closed?0:1).map((point,i)=>closed?[point,points[(i+1)%points.length]]:[points[i],point]);
// Arcs become short straight steps: for lengths, areas, cuts and hits.
export function flatten(points:Corner[],closed=false):At[]{
  const found:At[]=points.length?[[points[0][0],points[0][1]]]:[];
  for(const [a,b] of pairs(points,closed)){
    const bend=a[2]??0,chord=distance(a,b);
    if(bend&&chord>tiny){
      const sweep=4*Math.atan(bend),steps=Math.max(4,Math.ceil(Math.abs(sweep)/.12)),m=middle(a,b),out=(1-bend*bend)/(4*bend);
      const c:At=[m[0]-(b[1]-a[1])*out,m[1]+(b[0]-a[0])*out],r=less(a,c);
      for(let i=1;i<steps;i++){const turn=sweep*i/steps,cos=Math.cos(turn),sin=Math.sin(turn);found.push([c[0]+r[0]*cos-r[1]*sin,c[1]+r[0]*sin+r[1]*cos])}
    }
    found.push([b[0],b[1]]);
  }
  if(closed&&found.length>1)found.pop();
  return found;
}
export function path(points:Corner[],closed=false):string{
  const n=tidy;
  return points.length?'M'+n(points[0][0])+' '+n(points[0][1])+pairs(points,closed).map(([a,b],i)=>{
    const bend=a[2]??0,chord=distance(a,b);
    if(!bend||chord<tiny)return closed&&i===points.length-1?'':'L'+n(b[0])+' '+n(b[1]);
    const r=n(chord*(1+bend*bend)/(4*Math.abs(bend)));
    return 'A'+r+' '+r+' 0 '+Number(Math.abs(bend)>1)+' '+Number(bend>0)+' '+n(b[0])+' '+n(b[1]);
  }).join('')+(closed?'Z':''):'';
}
export const length=(points:Corner[],closed=false)=>pairs(flatten(points,closed),closed).reduce((sum,[a,b])=>sum+distance(a,b),0);
export const area=(points:Corner[])=>Math.abs(pairs(flatten(points,true),true).reduce((sum,[a,b])=>sum+a[0]*b[1]-b[0]*a[1],0))/2;
export function bounds(points:(Corner|At)[]):Box{
  let x=Infinity,y=Infinity,right=-Infinity,low=-Infinity;
  for(const [a,b] of points){x=Math.min(x,a);y=Math.min(y,b);right=Math.max(right,a);low=Math.max(low,b)}
  return x===Infinity?{x:0,y:0,width:0,height:0}:{x,y,width:right-x,height:low-y};
}
export const touching=(a:Box,b:Box)=>a.x<=b.x+b.width&&b.x<=a.x+a.width&&a.y<=b.y+b.height&&b.y<=a.y+a.height;

const turned=([x,y]:At,degrees=0):At=>{const turn=degrees*Math.PI/180,cos=Math.cos(turn),sin=Math.sin(turn);return [x*cos-y*sin,x*sin+y*cos]};
export const closed=(shape:Shape)=>shape.type==='area'||shape.type==='room';
export const solid=(shape:Shape)=>['item','lift','door'].includes(shape.type);
export function sizeOf(shape:Shape,unit:Unit='m'):At{
  if(shape.type==='item')return shape.size!;
  if(shape.type==='lift'){const side=shape.width??metres(2,unit);return [side,side]}
  return [shape.width??metres(.9,unit),shape.size?.[1]??metres(.2,unit)];
}
// The places of a row, beginning with its own.
export function copies(shape:Shape):At[]{
  const at=shape.at!,step=shape.step??(shape.size?.[0]??1)*1.2;
  return Array.from({length:shape.count??1},(_,i)=>{const by=turned([step*i,0],shape.turn);return [at[0]+by[0],at[1]+by[1]]});
}
// The ground a shape takes, as outlines.
export function footprints(shape:Shape,unit:Unit='m'):At[][]{
  if(closed(shape))return [flatten(shape.points!,true)];
  if(shape.type==='wall'){
    const half=(shape.width??metres(.2,unit))/2;
    return pairs(flatten(shape.points!)).filter(([a,b])=>distance(a,b)>tiny).map(([a,b])=>{
      const d=distance(a,b),n:At=[(b[1]-a[1])/d*half,-(b[0]-a[0])/d*half];
      return [[a[0]+n[0],a[1]+n[1]],[b[0]+n[0],b[1]+n[1]],[b[0]-n[0],b[1]-n[1]],[a[0]-n[0],a[1]-n[1]]];
    });
  }
  if(!solid(shape))return [];
  const [w,h]=sizeOf(shape,unit),corners:At[]=[[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]];
  return copies(shape).map(at=>corners.map(corner=>{const by=turned(corner,shape.turn);return [at[0]+by[0],at[1]+by[1]]}));
}
export const isAt=(value:Shape['to']):value is At=>Array.isArray(value);
// The points a new line can hold on to.
export function anchors(shape:Shape,unit:Unit='m'):At[]{
  if(shape.points)return shape.points.map(([x,y])=>[x,y]);
  if(shape.type==='dimension')return [shape.from!,shape.to as At];
  return [...shape.at?[shape.at]:[],...shape.type==='item'||shape.type==='lift'?footprints(shape,unit).flat():[]];
}
const boxes=new WeakMap<Shape,{unit:Unit,box:Box}>();
export function boundsOf(shape:Shape,unit:Unit='m'):Box{
  const known=boxes.get(shape);
  if(known?.unit===unit)return known.box;
  const taken=footprints(shape,unit).flat(),box=bounds(taken.length?taken:shape.points?flatten(shape.points):[...anchors(shape,unit),...shape.type==='dimension'?dimensionLine(shape):[]]);
  boxes.set(shape,{unit,box});
  return box;
}
// The name of a shape stands here: in its middle, and always inside.
export function mark(shape:Shape):At{
  if(shape.at)return shape.at;
  if(shape.type==='dimension')return middle(shape.from!,shape.to as At);
  const points=flatten(shape.points!,closed(shape));
  if(!closed(shape)){
    let left=length(points)/2;
    for(const [a,b] of pairs(points)){
      const d=distance(a,b);
      if(d>=left&&d)return [tidy(a[0]+(b[0]-a[0])*left/d),tidy(a[1]+(b[1]-a[1])*left/d)];
      left-=d;
    }
    return [points[0][0],points[0][1]];
  }
  const box=bounds(points),centre:At=[box.x+box.width/2,box.y+box.height/2];
  if(inside(points,centre))return centre;
  const widest=[.5,.25,.75,.1,.9].flatMap(part=>{const y=box.y+box.height*part;return cut(points,[box.x-1,y],[box.x+box.width+1,y]).map(([a,b])=>({size:b-a,at:[box.x-1+(a+b)/2,y] as At}))})
    .sort((a,b)=>b.size-a.size)[0];
  return widest?.at??centre;
}

export function inside(points:At[],[x,y]:At):boolean{
  let within=false;
  for(const [a,b] of pairs(points,true))if(a[1]>y!==b[1]>y&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])within=!within;
  return within;
}
export function nearest([x,y]:At,a:At|Corner,b:At|Corner):At{
  const dx=b[0]-a[0],dy=b[1]-a[1],size=dx*dx+dy*dy,part=size?Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/size)):0;
  return [a[0]+dx*part,a[1]+dy*part];
}
export const away=(at:At,points:At[],round=false)=>Math.min(...pairs(points,round).map(([a,b])=>distance(at,nearest(at,a,b))));
// Where a line runs inside an outline, as distances from its start.
export function cut(points:At[],from:At,to:At):[number,number][]{
  const d=distance(from,to);
  if(d<tiny)return [];
  const [ux,uy]=[(to[0]-from[0])/d,(to[1]-from[1])/d];
  const local=points.map(([x,y]):At=>[(x-from[0])*ux+(y-from[1])*uy,-(x-from[0])*uy+(y-from[1])*ux]),met:number[]=[];
  for(const [a,b] of pairs(local,true))if(a[1]>0!==b[1]>0)met.push(a[0]-a[1]*(b[0]-a[0])/(b[1]-a[1]));
  met.sort((a,b)=>a-b);
  const found:[number,number][]=[];
  for(let i=0;i+1<met.length;i+=2){const a=Math.max(0,met[i]),b=Math.min(d,met[i+1]);if(b-a>tiny)found.push([a,b])}
  return found;
}

// ---- Precision ----
type Snap={shapes:Shape[],step?:number,near:number,skip?:Set<string>,unit?:Unit};
export function snap(at:At,{shapes,step,near,skip,unit}:Snap):{at:At,on?:'point'|'line'|'grid',shape?:string}{
  const toGrid=(value:number)=>step?tidy(Math.round(value/step)*step):value;
  let best:{at:At,shape:string}|undefined,least=near;
  const reach={x:at[0]-near,y:at[1]-near,width:near*2,height:near*2};
  const free=near?shapes.filter(shape=>!skip?.has(shape.id)&&touching(boundsOf(shape,unit),reach)):[];
  for(const shape of free)for(const point of anchors(shape,unit)){const d=distance(at,point);if(d<least-tiny||d<=least+tiny&&(!best||shape.type==='place')){least=d;best={at:point,shape:shape.id}}}
  if(best)return {at:[best.at[0],best.at[1]],on:'point',shape:best.shape};
  let on:{a:At,b:At,shape:string}|undefined;
  least=near;
  for(const shape of free)if(shape.points)for(const [a,b] of pairs(flatten(shape.points,closed(shape)),closed(shape))){const d=distance(at,nearest(at,a,b));if(d<least){least=d;on={a:a as At,b:b as At,shape:shape.id}}}
  // On a line the grid still decides how far along.
  if(on){const {a,b,shape}=on,point=nearest([toGrid(at[0]),toGrid(at[1])],a,b);return {at:[tidy(point[0]),tidy(point[1])],on:'line',shape}}
  return step?{at:[toGrid(at[0]),toGrid(at[1])],on:'grid'}:{at,on:undefined};
}
export function square(from:At,to:At):At{
  const [dx,dy]=less(to,from),turn=Math.round(Math.atan2(dy,dx)/(Math.PI/4))*Math.PI/4,size=dx*Math.cos(turn)+dy*Math.sin(turn);
  return [tidy(from[0]+Math.cos(turn)*size),tidy(from[1]+Math.sin(turn)*size)];
}
export function along(from:At,toward:At,size:number):At{
  const d=distance(from,toward);
  return d<tiny?[from[0]+size,from[1]]:[tidy(from[0]+(toward[0]-from[0])/d*size),tidy(from[1]+(toward[1]-from[1])/d*size)];
}
// Small things lie on large ones, so they answer first.
const rank:Record<ShapeType,number>={place:0,text:0,door:1,lift:1,item:2,dimension:3,line:4,route:4,wall:4,area:5,room:5};
export function hit(shapes:Shape[],at:At,near:number,unit:Unit='m'):Shape|undefined{
  let best:Shape|undefined,first=Infinity,least=Infinity;
  for(const shape of shapes){
    const box=boundsOf(shape,unit),reach=near*1.6+Math.abs(shape.offset??0);
    if(!touching(box,{x:at[0]-reach,y:at[1]-reach,width:reach*2,height:reach*2}))continue;
    const met=shape.type==='dimension'?away(at,dimensionLine(shape))<=near:shape.type==='line'||shape.type==='route'?away(at,flatten(shape.points!))<=near:
      shape.type==='place'||shape.type==='text'?distance(at,shape.at!)<=near*1.6:footprints(shape,unit).some(outline=>inside(outline,at)||away(at,outline,true)<=near);
    // Of two outlines the smaller one is meant, of two equals the upper one.
    const size=closed(shape)?area(shape.points!):0,order=rank[shape.type];
    if(met&&(order<first||order===first&&size<=least)){first=order;least=size;best=shape}
  }
  return best;
}

// ---- Changes ----
export const corners=(shape:Shape):Corner[]=>shape.points??(shape.type==='dimension'?[shape.from!,shape.to as At]:shape.at?[shape.at]:[]);
export function withPoint(shape:Shape,index:number,[x,y]:At):Shape{
  if(shape.points)return {...shape,points:shape.points.map((point,i)=>i===index?(point[2]?[x,y,point[2]]:[x,y]):point)};
  return shape.type==='dimension'?{...shape,[index?'to':'from']:[x,y]}:{...shape,at:[x,y]};
}
export const bent=(shape:Shape,index:number,bend:number):Shape=>({...shape,points:shape.points!.map(([x,y,old],i)=>i===index?(bend?[x,y,bend]:[x,y]):old?[x,y,old]:[x,y])});
export const inserted=(shape:Shape,after:number,at:At):Shape=>({...shape,points:[...shape.points!.slice(0,after+1),at,...shape.points!.slice(after+1)],
  ...shape.sheets&&{sheets:[...shape.sheets.slice(0,after+1),shape.sheets[after],...shape.sheets.slice(after+1)]}});
// The legs of a way that lie on one floor, and those on the others.
export function legs({points=[],sheets}:Shape,sheet?:string):{here:Corner[][],away:Corner[][]}{
  if(!sheets||!sheet)return {here:[points],away:[]};
  const here:Corner[][]=[],away:Corner[][]=[];
  points.slice(1).forEach((to,i)=>(sheets[i]===sheet&&sheets[i+1]===sheet?here:away).push([points[i],to]));
  return {here,away};
}
export function withoutPoint(shape:Shape,index:number):Shape|undefined{
  return shape.points&&shape.points.length>(closed(shape)?3:2)?{...shape,points:shape.points.filter((_,i)=>i!==index),...shape.sheets&&{sheets:shape.sheets.filter((_,i)=>i!==index)}}:undefined;
}
function mapped(shape:Shape,change:(at:At)=>At,flip=false):Shape{
  const next={...shape};
  if(shape.points)next.points=shape.points.map(([x,y,bend])=>{const [a,b]=change([x,y]).map(tidy);return bend?[a,b,flip?-bend:bend]:[a,b]});
  if(shape.at)next.at=change(shape.at).map(tidy) as At;
  if(shape.type==='dimension'){next.from=change(shape.from!).map(tidy) as At;next.to=change(shape.to as At).map(tidy) as At}
  return next;
}
export const moved=(shape:Shape,dx:number,dy:number)=>mapped(shape,([x,y])=>[x+dx,y+dy]);
export function mirrored(shape:Shape,at:number,axis:'x'|'y'):Shape{
  const next=mapped(shape,([x,y])=>axis==='x'?[2*at-x,y]:[x,2*at-y],true);
  if(shape.turn)next.turn=-shape.turn;
  if(shape.offset)next.offset=-shape.offset;
  return next;
}
// A drawn size stands beside what it measures.
export function dimensionLine(shape:Shape):[At,At]{
  const a=shape.from!,b=shape.to as At,d=distance(a,b),by=shape.offset??0;
  if(d<tiny||!by)return [a,b];
  const n:At=[(b[1]-a[1])/d*by,-(b[0]-a[0])/d*by];
  return [[a[0]+n[0],a[1]+n[1]],[b[0]+n[0],b[1]+n[1]]];
}
export const spanOf=(shape:Shape)=>distance(shape.from!,shape.to as At);
// Pulls the far end of a size to a new length, with every corner that lies
// there. What only stands near by keeps its place. A thing is one body though:
// the hilt goes along with the end of a longer blade.
export function stretch(shapes:Shape[],size:Shape,next:number,body=false):Shape[]{
  const from=size.from!,to=size.to as At,old=distance(from,to);
  if(old<tiny||!(next>0)||Math.abs(next-old)<tiny)return [];
  const ux=(to[0]-from[0])/old,uy=(to[1]-from[1])/old,by=next-old,near=old*1e-4+tiny;
  const beyond=([x,y]:At|Corner)=>(x-from[0])*ux+(y-from[1])*uy>=old-near;
  const same=(a:At|Corner,b:At|Corner)=>distance(a,b)<=near;
  const shift=([x,y]:At):At=>[x+ux*by,y+uy*by],around=shapes.filter(shape=>shape.sheet===size.sheet);
  const pulled:At[]=[to],found=new Map<string,Shape>();
  const held=(shape:Shape)=>found.has(shape.id)||anchors(shape).some(point=>same(point,to))||footprints(shape).some(outline=>outline.some(point=>same(point,to)));
  for(const shape of around)if(shape.type==='item'&&held(shape)&&(shape.count??1)===1){
    // A thing with a size grows on the side of the pull.
    const [lx,ly]=turned([ux,uy],-(shape.turn??0)),side:0|1|-1=Math.abs(lx)>.999?0:Math.abs(ly)>.999?1:-1;
    if(side===-1)continue;
    const grown=shape.size!.map((value,i)=>i===side?tidy(value+by):value) as At;
    if(grown[side]<=0)continue;
    pulled.push(...footprints(shape)[0].filter(beyond));
    found.set(shape.id,{...shape,size:grown,at:[tidy(shape.at![0]+ux*by/2),tidy(shape.at![1]+uy*by/2)]});
  }
  const pull=(shape:Shape,which:(at:At)=>boolean)=>mapped(shape,at=>which(at)?shift(at):at);
  for(const shape of around)if(shape.id!==size.id&&shape.points&&anchors(shape).some(point=>same(point,to))){
    pulled.push(...anchors(shape).filter(beyond));
    found.set(shape.id,pull(shape,beyond));
  }
  if(body){
    const reach=(shape:Shape)=>{const {x,y,width,height}=boundsOf(shape);return {x:x-near,y:y-near,width:width+near*2,height:height+near*2}};
    const rest=around.filter(shape=>shape.type!=='dimension'&&!found.has(shape.id)&&anchors(shape).every(beyond));
    // One touches the next: guard, grip, pommel.
    for(let along=around.filter(shape=>found.has(shape.id)&&shape.id!==size.id);along.length;){
      const met=rest.filter(shape=>!found.has(shape.id)&&along.some(other=>touching(reach(other),boundsOf(shape))));
      for(const shape of met)found.set(shape.id,moved(shape,ux*by,uy*by));
      along=met;
    }
  }
  for(const shape of around)if(!found.has(shape.id)&&corners(shape).some(point=>pulled.some(other=>same(point,other))))
    found.set(shape.id,pull(shape,at=>pulled.some(other=>same(at,other))));
  found.set(size.id,{...size,to:shift(to).map(tidy) as At});
  return [...found.values()];
}

// A door belongs into the nearest wall and turns with it.
export function onWall(shapes:Shape[],at:At,near:number):{at:At,turn:number}|undefined{
  let best:{at:At,turn:number}|undefined,least=near;
  for(const shape of shapes)if(shape.type==='wall'||shape.type==='room')for(const [a,b] of pairs(flatten(shape.points!,closed(shape)),closed(shape))){
    const point=nearest(at,a,b),d=distance(at,point);
    if(d<least){least=d;best={at:[tidy(point[0]),tidy(point[1])],turn:tidy(((Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI)%180+180)%180)}}
  }
  return best;
}

// A hand pulled along a wall opens as much of it. The corner ends the way.
export function spanWall(shapes:Shape[],from:At,to:At,near:number):{at:At,turn:number,width:number}|undefined{
  const start=onWall(shapes,from,near);
  if(!start)return;
  for(const shape of shapes)if(shape.type==='wall'||shape.type==='room')for(const [a,b] of pairs(flatten(shape.points!,closed(shape)),closed(shape))){
    if(distance(start.at,nearest(start.at,a,b))>tiny*10)continue;
    if(Math.abs(tidy(((Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI)%180+180)%180)-start.turn)>tiny)continue;
    const end=nearest(to,a,b),width=tidy(distance(start.at,end));
    return width>tiny?{at:[tidy((start.at[0]+end[0])/2),tidy((start.at[1]+end[1])/2)],turn:start.turn,width}:undefined;
  }
}
// One end of an opening follows the hand, the other stays where it is.
export function widened(shape:Shape,end:0|1,to:At,unit:Unit='m'):Shape{
  const [ux,uy]=turned([1,0],shape.turn),half=sizeOf(shape,unit)[0]/2,side=end?1:-1,least=metres(.05,unit);
  const fixed:At=[shape.at![0]-ux*half*side,shape.at![1]-uy*half*side],width=Math.max(least,tidy(((to[0]-fixed[0])*ux+(to[1]-fixed[1])*uy)*side));
  return {...shape,width,at:[tidy(fixed[0]+ux*width/2*side),tidy(fixed[1]+uy*width/2*side)]};
}
export function thickened(shape:Shape,to:At,unit:Unit='m'):Shape{
  const step=metres(.01,unit);
  return {...shape,width:Math.max(metres(.05,unit),tidy(Math.round(away(to,flatten(shape.points!))*2/step)*step))};
}

// What a body is made of. A solid one fills its ground up to the ceiling, a
// liquid one hangs down from its surface. Anything else is flat.
export const solids=new Set(['solid','rock','column']);
export const liquids=new Set(['water','lava','acid','swamp','oil']);
export const isSolid=(shape:{type:string,look?:string})=>shape.type==='area'&&solids.has(shape.look??'');
export const isLiquid=(shape:{type:string,look?:string})=>shape.type==='area'&&liquids.has(shape.look??'');

// A door is as deep as the wall it stands in. Only for the eye, never saved.
export function fitted(shapes:Shape[],unit:Unit='m'):Shape[]{
  const walls=shapes.filter(shape=>shape.type==='wall');
  return shapes.map(shape=>{
    const wall=shape.type==='door'&&walls.find(wall=>wall.sheet===shape.sheet&&away(shape.at!,flatten(wall.points!))<=(wall.width??metres(.2,unit))/2+tiny);
    return wall&&wall.width?{...shape,size:[sizeOf(shape,unit)[0],wall.width] as At}:shape;
  });
}

// One edit of a drawing. It names whole shapes, so making it twice is making it once.
export type Patch={put?:Shape[],drop?:string[],sheets?:Sheet[],set?:Partial<Drawing>,front?:string[],back?:string[]};
export function apply(drawing:Drawing,{put=[],drop=[],sheets,set,front,back}:Patch):Drawing{
  const fresh=new Map(put.map(shape=>[shape.id,shape])),gone=new Set(drop);
  let shapes=(drawing.shapes??[]).flatMap(shape=>{if(gone.has(shape.id))return [];const next=fresh.get(shape.id);fresh.delete(shape.id);return [next??shape]});
  shapes=[...shapes,...[...fresh.values()].filter(shape=>!gone.has(shape.id))];
  const lead=front??back;
  if(lead){const some=shapes.filter(shape=>lead.includes(shape.id)),rest=shapes.filter(shape=>!lead.includes(shape.id));shapes=front?[...rest,...some]:[...some,...rest]}
  const next:Record<string,unknown>={...drawing,...set,...sheets&&{sheets}};
  for(const key of Object.keys(next))if(next[key]===undefined)delete next[key];
  const known=new Set((next.sheets as Sheet[]|undefined)?.map(sheet=>sheet.id));
  // What was drawn on a sheet leaves together with it.
  if(sheets)shapes=shapes.filter(shape=>shape.sheet===undefined||known.has(shape.sheet)).map(shape=>{
    if(shape.type==='lift'&&shape.to&&!isAt(shape.to)&&!known.has(shape.to.sheet)){const {to,...rest}=shape;return rest}
    if(shape.sheets?.some(id=>!known.has(id))){const {sheets,...rest}=shape;return rest}
    return shape;
  });
  return {...next,shapes} as Drawing;
}
// Sizes, roads and walls hold on to the corners they were drawn to.
export function followed(shapes:Shape[],changed:Shape[]):Shape[]{
  const before=new Map(shapes.map(shape=>[shape.id,shape])),next=new Map(changed.map(shape=>[shape.id,shape]));
  for(const shape of changed){
    const old=before.get(shape.id);
    if(!old||old===shape)continue;
    const from=anchors(old),to=anchors(shape);
    if(from.length!==to.length)continue;
    const steps=from.flatMap((at,i)=>distance(at,to[i])>tiny?[{at,to:to[i]}]:[]),whole=steps.length===from.length&&steps.every(step=>Math.abs(step.to[0]-step.at[0]-steps[0].to[0]+steps[0].at[0])<tiny&&Math.abs(step.to[1]-step.at[1]-steps[0].to[1]+steps[0].at[1])<tiny);
    if(!steps.length)continue;
    for(const other of shapes){
      if(next.has(other.id)||other.sheet!==old.sheet)continue;
      const holds=other.type==='dimension'||shape.type==='place'&&(other.type==='line'||other.type==='route')||shape.type==='wall'&&other.type==='wall';
      if(holds){
        const result=mapped(other,at=>steps.find(step=>distance(step.at,at)<=tiny*10)?.to??at);
        if(anchors(result).some((at,i)=>distance(at,anchors(other)[i])>tiny))next.set(other.id,result);
      }else if(whole&&other.type==='door'&&(shape.type==='wall'||shape.type==='room')&&away(other.at!,flatten(old.points!,closed(old)),closed(old))<=tiny*10)
        next.set(other.id,moved(other,steps[0].to[0]-steps[0].at[0],steps[0].to[1]-steps[0].at[1]));
    }
  }
  return [...next.values()];
}

// Names that fit: the important ones first, and none over another.
const speaks:Partial<Record<ShapeType,number>>={place:0,text:0,dimension:.9,room:1,area:2,lift:3,item:4,line:5,route:5};
export type Label={shape:Shape,at:At,text:string,note?:string};
export function labelsOf(shapes:Shape[],scale:number,unit:Unit,nameOf:(shape:Shape)=>string|undefined,always?:Set<string>):Label[]{
  const taken:Box[]=[],found:Label[]=[],numbers=new Map<Shape,Box>();
  const list=shapes.flatMap(shape=>{const text=speaks[shape.type]===undefined||shape.type==='dimension'?undefined:shape.type==='text'?shape.text:nameOf(shape);return text?[{shape,text}]:[]});
  const grounds=shapes.filter(shape=>shape.type==='area');
  const weight=({shape}:{shape:Shape})=>(always?.has(shape.id)?-10:0)+speaks[shape.type]!-(shape.ref?.5:0);
  // The number of a size is drawn with the size itself. Names of grounds step aside.
  for(const shape of shapes)if(shape.type==='dimension'){const [a,b]=dimensionLine(shape),[x,y]=middle(a,b),half=26/scale;list.push({shape,text:''});numbers.set(shape,{x:x-half,y:y-half,width:half*2,height:half*2})}
  for(const {shape,text} of list.map(item=>({...item,order:weight(item)})).sort((a,b)=>a.order-b.order)){
    if(numbers.has(shape)){taken.push(numbers.get(shape)!);continue}
    const box=boundsOf(shape,unit),centre=mark(shape),wide=Math.min(170,[...text.slice(0,26)].reduce((sum,letter)=>sum+(letter!==letter.toLowerCase()?8.2:6.8),10)),width=wide/scale,own=always?.has(shape.id);
    const room=closed(shape),note=shape.type==='room'&&box.height*scale>52?Number(area(shape.points!).toFixed(1))+' '+unit+'²':undefined;
    const small=shape.ref?Math.max(box.width,box.height)*scale<34:box.width*scale<Math.min(wide,72)||box.height*scale<15;
    if(!own&&(room||shape.type==='item'||shape.type==='lift')&&(small||shape.type==='room'&&box.width*scale<wide*.95))continue;
    const height=(note?32:18)/scale,cover=([x,y]:At)=>({x:x-width/2,y:shape.type==='place'?y+8/scale:y-height/2,width,height});
    const free=(spot:At)=>!taken.some(other=>touching(other,cover(spot)));
    // A large ground can say its name beside what stands in its middle.
    const spots:At[]=room?[centre,...([[.25,0],[-.25,0],[0,.25],[0,-.25]] as At[]).map(([x,y]):At=>[centre[0]+x*box.width,centre[1]+y*box.height]).filter(spot=>inside(flatten(shape.points!,true),spot))]:[centre];
    const at=own?centre:(spots.length>1&&spots.find(spot=>free(spot)&&!grounds.some(other=>other!==shape&&touching(boundsOf(other,unit),cover(spot))&&boundsOf(other,unit).width<box.width)))||spots.find(free);
    if(!at)continue;
    const over=cover(at);
    taken.push(over);found.push({shape,at,text,note});
  }
  return found;
}

// ---- Views from the side ----
// Every line on a plan has a letter of its own. A letter that ends the name of
// the view is kept, so the plan and the list say the same. Letters that look
// alike in two alphabets count as one.
const alike:Record<string,string>=Object.fromEntries([...'АВЕКМНОРСТХ'].map((letter,i)=>[letter,'ABEKMHOPCTX'[i]]));
export function marksOf(sheets:Sheet[]):Map<string,string>{
  const lines=sheets.filter(sheet=>sheet.line),found=new Map<string,string>(),taken=new Set<string>(),plain=(letter:string)=>alike[letter]??letter;
  for(const sheet of lines){
    const letter=/\s(\p{Lu})$/u.exec(sheet.name?.trim()??'')?.[1];
    if(letter&&!taken.has(plain(letter))){found.set(sheet.id,letter);taken.add(plain(letter))}
  }
  for(const sheet of lines)if(!found.has(sheet.id)){const letter=nextMark(taken);found.set(sheet.id,letter);taken.add(letter)}
  return new Map(lines.map(sheet=>[sheet.id,found.get(sheet.id)!]));
}
export function nextMark(taken:Iterable<string>):string{
  const used=new Set([...taken].map(letter=>alike[letter]??letter));
  for(let i=0;;i++){const letter=String.fromCharCode(65+i%26)+(i<26?'':Math.floor(i/26)+1);if(!used.has(letter))return letter}
}
// The same line walked from its other end, so it looks to its other side.
export const backwards=(points:Corner[]):Corner[]=>points.map((_,i)=>{const at=points.length-1-i,[x,y]=points[at],bend=at?points[at-1][2]:undefined;return bend?[x,y,-bend]:[x,y]});
