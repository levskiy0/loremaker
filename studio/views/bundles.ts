import type {Point} from '../entities/data';

// Hundreds of links between two areas say one thing from afar: these areas are
// connected. They are drawn as one line until a person comes closer.
export type Bundle={key:string,from:string,to:string,count:number};
type End={key:string,group:string};
type Link={key:string,from:string,to:string,active:boolean,source?:unknown,target?:unknown};

// Few links are easier to read one by one.
export const bundleFrom=60;

export function gather(nodes:End[],edges:Link[],areas:Set<string>){
  const bundled=new Set<string>(),bundles=new Map<string,Bundle>();
  if(edges.length<bundleFrom||areas.size<2)return {bundled,bundles:[]};
  const group=new Map(nodes.map(node=>[node.key,node.group]));
  for(const edge of edges){
    const a=group.get(edge.from),b=group.get(edge.to);
    if(edge.active||edge.source||edge.target||!a||!b||a===b||!areas.has(a)||!areas.has(b))continue;
    const [from,to]=a<b?[a,b]:[b,a],key=JSON.stringify([from,to]);
    const bundle=bundles.get(key)??{key,from,to,count:0};
    bundle.count++;
    bundles.set(key,bundle);bundled.add(edge.key);
  }
  return {bundled,bundles:[...bundles.values()]};
}

// 0 from afar, 1 up close. In between the single links fade in.
export const apart=(scale:number)=>Math.max(0,Math.min(1,(scale-.85)/.3));

// More links make a line a little stronger, never thick.
export const bundleWidth=(count:number)=>Math.min(3,.8+Math.log2(count)*.35);

export const middle=(points:Point[]):Point=>({
  x:points.reduce((sum,p)=>sum+p.x,0)/points.length,y:points.reduce((sum,p)=>sum+p.y,0)/points.length});

// Where a line from the middle of an area leaves its outline.
export function leave(hull:Point[],from:Point,to:Point):Point{
  const dx=to.x-from.x,dy=to.y-from.y;
  let best=0;
  hull.forEach((a,i)=>{
    const b=hull[(i+1)%hull.length],ex=b.x-a.x,ey=b.y-a.y,cross=dx*ey-dy*ex;
    if(!cross)return;
    const t=((a.x-from.x)*ey-(a.y-from.y)*ex)/cross,u=((a.x-from.x)*dy-(a.y-from.y)*dx)/cross;
    if(t>best&&u>=0&&u<=1)best=t;
  });
  return {x:from.x+dx*best,y:from.y+dy*best};
}

// A soft arc between two outlines, or nothing when the areas touch.
export function arc(a:Point[],b:Point[]):string|undefined{
  const from=middle(a),to=middle(b),start=leave(a,from,to),end=leave(b,to,from);
  const dx=end.x-start.x,dy=end.y-start.y;
  if(dx*(to.x-from.x)+dy*(to.y-from.y)<=0)return;
  const n=(v:number)=>v.toFixed(1);
  return 'M'+n(start.x)+' '+n(start.y)+'Q'+n((start.x+end.x)/2-dy*.1)+' '+n((start.y+end.y)/2+dx*.1)+' '+n(end.x)+' '+n(end.y);
}
