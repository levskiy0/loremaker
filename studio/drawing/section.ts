import {isLiquid,isSolid,cut,distance,flatten,footprints,metres,type At,type Shape,type Sheet,type Unit} from './model';

// One rectangle of a view from the side. y is the height, upwards is minus.
export type Part={shape:string,sheet:string,kind:'room'|'wall'|'door'|'item'|'lift'|'area',cut:boolean,x:number,y:number,width:number,height:number,far:number,look?:string,color?:string,name?:string,ref?:Shape['ref']};
const layer={room:0,area:1,wall:2,item:3,lift:3,door:4};

// Keeps the part of an outline between two heights of one axis.
function clip(points:At[],axis:0|1,least:number,most:number):At[]{
  let list=points;
  for(const [limit,sign] of [[least,1],[most,-1]]){
    if(!Number.isFinite(limit))continue;
    const from=list;list=[];
    from.forEach((a,i)=>{
      const b=from[(i+1)%from.length],da=(a[axis]-limit)*sign,db=(b[axis]-limit)*sign;
      if(da>=0)list.push(a);
      if(da>=0!==db>=0){const part=da/(da-db);list.push([a[0]+(b[0]-a[0])*part,a[1]+(b[1]-a[1])*part])}
    });
  }
  return list;
}

// What a line on the plan shows: everything it cuts, and paler what lies to
// its left. A line around a corner is unrolled into one long wall.
export function sideView(shapes:Shape[],view:Sheet,sheets:Sheet[],unit:Unit='m'):Part[]{
  if(!view.line||view.kind==='plan'||view.kind==='view')return [];
  const plans=sheets.filter(sheet=>sheet.kind==='plan'),line=flatten(view.line),found:Part[]=[];
  const depth=view.depth??(view.kind==='wall'?metres(1,unit):Infinity),edge=metres(.001,unit);
  // A plan without walls is still a building: from outside its rooms are the walls.
  const bare=new Set(view.kind==='facade'?plans.filter(plan=>!shapes.some(shape=>shape.type==='wall'&&(shape.sheet===undefined||shape.sheet===plan.id))).map(plan=>plan.id):[]);
  let start=0;
  for(let i=1;i<line.length;i++){
    const a=line[i-1],b=line[i],size=distance(a,b);
    if(!size)continue;
    const [ux,uy]=[(b[0]-a[0])/size,(b[1]-a[1])/size];
    for(const plan of plans)for(const shape of shapes){
      if(shape.sheet!==undefined&&shape.sheet!==plan.id)continue;
      const kind=shape.type;
      if(kind!=='room'&&kind!=='wall'&&kind!=='door'&&kind!=='item'&&kind!=='lift'&&!(kind==='area'&&(shape.high||isSolid(shape)||isLiquid(shape))))continue;
      const liquid=isLiquid(shape);
      const high=shape.high??(liquid?metres(.5,unit):kind==='door'?metres(shape.look==='window'?1.2:2.1,unit):kind==='item'?metres(1,unit):plan.height??metres(3,unit));
      const floor=(plan.level??0)+(shape.up??(kind==='door'&&shape.look==='window'?metres(.9,unit):0))-(liquid?high:0);
      const part=(x:number,to:number,isCut:boolean,far:number)=>found.push({shape:shape.id,sheet:plan.id,kind,cut:isCut,x:start+x,y:-floor-high,width:to-x,height:high,far,
        ...shape.look&&{look:shape.look},...shape.color&&{color:shape.color},...shape.name&&{name:shape.name},...shape.ref&&{ref:shape.ref}});
      for(const outline of footprints(shape,unit)){
        const met=view.kind==='section'?cut(outline,a,b):[];
        for(const [x,to] of met)part(x,to,true,0);
        // A room is the space between its walls, seen only where it is cut.
        if(met.length||liquid||kind==='room'&&!bare.has(plan.id))continue;
        const local=outline.map(([x,y]):At=>[(x-a[0])*ux+(y-a[1])*uy,(x-a[0])*uy-(y-a[1])*ux]);
        const seen=clip(clip(local,1,-edge,depth),0,0,size);
        if(seen.length<3)continue;
        const along=seen.map(point=>point[0]),x=Math.min(...along),to=Math.max(...along);
        if(to-x>edge)part(x,to,false,Math.max(0,Math.min(...seen.map(point=>point[1]))));
      }
    }
    start+=size;
  }
  // Far things first, so near ones cover them. What is cut comes last.
  // The front of a room hides what stands right behind it.
  const near=(part:Part)=>part.kind==='room'?part.far-metres(.3,unit):part.far;
  return found.sort((a,b)=>Number(a.cut)-Number(b.cut)||(a.cut?0:Math.abs(near(b)-near(a))>metres(.25,unit)?near(b)-near(a):0)||layer[a.kind]-layer[b.kind]||b.far-a.far);
}
