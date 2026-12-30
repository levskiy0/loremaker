import type {Spot} from './layered';

// Lines with square turns. Each leaves its box and enters the next one straight,
// so an arrowhead never comes in askew. Lines of one box share a turn, lines of
// different boxes that would lie on each other turn at different places.
type Way='right'|'down';
export type Wire={id:string,start:Spot,end:Spot,
  // Where the line enters and leaves the layers it passes.
  lane?:Spot[],
  // A place beside both boxes, for a line that goes back.
  around?:number,label?:boolean};
export type Drawn={points:Spot[],label:Spot};
export const exit=18,tip=10,track=9,row=22;
type Point={u:number,v:number};
type Hop={a:Point,b:Point,label:boolean,bend:number};
const read=({x,y}:Spot,way:Way):Point=>way==='right'?{u:x,v:y}:{u:y,v:x};
const write=({u,v}:Point,way:Way):Spot=>way==='right'?{x:u,y:v}:{x:v,y:u};

// A lane almost in line with the entry is moved there instead of a tiny step.
const near=(v:number,end:number)=>Math.abs(v-end)<=12?end:v;

export function wire(wires:Wire[],way:Way):Map<string,Drawn>{
  const lines=wires.map(item=>{
    const start=read(item.start,way),end=read(item.end,way),lane=(item.lane??[]).map(at=>read(at,way));
    return {...item,start,end,lane,back:end.u-start.u<exit+tip+8};
  });
  // Named lines of several boxes enter one box side by side.
  const into=new Map<string,typeof lines>();
  for(const line of lines){const key=line.end.u+' '+line.end.v;into.set(key,[...into.get(key)??[],line])}
  const rows=new Map<string,{at:number,of:number}>();
  for(const group of into.values()){
    const named=group.filter(line=>line.label),sources=[...new Set(group.map(line=>line.start.u+' '+line.start.v))];
    named.forEach((line,at)=>rows.set(line.id,{at,of:named.length}));
    if(!named.length||sources.length<2)continue;
    const order=sources.sort((a,b)=>{const at=(key:string)=>Number(key.split(' ')[1]);return at(a)-at(b)});
    for(const line of group)line.end={...line.end,v:line.end.v+(order.indexOf(line.start.u+' '+line.start.v)-(order.length-1)/2)*Math.min(26,96/order.length)};
  }
  const hops:Hop[]=[],drawn=new Map<string,{fixed:Point[],hops:Hop[]}>();
  for(const line of lines){
    const own:Hop[]=[];
    let fixed:Point[]=[];
    if(line.back){
      const out=line.start.u+exit,home=line.end.u-exit-tip,lane=line.lane.length?line.lane:[{u:out,v:line.around??line.start.v}];
      fixed=[line.start,{u:out,v:line.start.v},{u:out,v:lane[0].v}];
      for(const [i,at] of lane.entries()){
        const last=lane[i-1];
        if(last&&last.v!==at.v){const u=(last.u+at.u)/2;fixed.push({u,v:last.v},{u,v:at.v})}
      }
      fixed.push({u:home,v:lane.at(-1)!.v},{u:home,v:line.end.v},line.end);
    }else{
      // The first and the last place belong to the layers of the two boxes.
      const lane=line.lane.length?[{...line.lane[0],v:line.start.v},...line.lane.slice(1,-1).map(at=>({...at,v:near(at.v,line.end.v)})),{...line.lane.at(-1)!,v:line.end.v}]:[line.start,line.end];
      for(let i=0;i+1<lane.length;i+=2)own.push({a:lane[i],b:lane[i+1],label:!!line.label&&i+2>=lane.length,bend:0});
      hops.push(...own);
    }
    drawn.set(line.id,{fixed,hops:own});
  }
  place(hops);
  return new Map(lines.map(line=>{
    const {fixed,hops:own}=drawn.get(line.id)!;
    const points=line.back?fixed:[line.start,...own.flatMap(({a,b,bend})=>[{u:bend,v:a.v},{u:bend,v:b.v}]),line.end];
    const at=rows.get(line.id)??{at:0,of:1},last=own.at(-1),{end}=line;
    const from=last?last.bend:end.u-exit-tip,room=end.u-tip-from;
    const label=way==='down'?{u:Math.max(from+row/2,end.u-tip-4-(at.of-at.at-.5)*row),v:end.v}:{u:from+room/2,v:end.v+(at.at-(at.of-1)/2)*row};
    return [line.id,{points:tidy(points).map(point=>write(point,way)),label:write(label,way)}];
  }));
}

function place(hops:Hop[]){
  const fans=new Map<string,Hop[]>();
  for(const hop of hops){const key=hop.a.u+' '+hop.a.v;fans.set(key,[...fans.get(key)??[],hop])}
  const all=[...fans.values()].map(list=>({list,track:0,low:Math.min(...list.flatMap(({a,b})=>[a.v,b.v])),high:Math.max(...list.flatMap(({a,b})=>[a.v,b.v])),
    from:Math.max(...list.map(({a})=>a.u)),to:Math.min(...list.map(({b})=>b.u))})).sort((a,b)=>a.from-b.from||a.low-b.low||a.high-b.high);
  type Fan=typeof all[number];
  const strips:{from:number,to:number,fans:Fan[]}[]=[];
  // Lines between the same two layers share one free strip.
  for(const fan of all){
    const strip=strips.find(item=>Math.min(item.to,fan.to)-Math.max(item.from,fan.from)>exit+tip);
    if(strip){strip.fans.push(fan);strip.from=Math.max(strip.from,fan.from);strip.to=Math.min(strip.to,fan.to)}
    else strips.push({from:fan.from,to:fan.to,fans:[fan]});
  }
  for(const {from,to,fans} of strips){
    const turning=fans.filter(fan=>fan.high-fan.low>.5);
    turning.forEach((fan,i)=>{
      const taken=new Set(turning.slice(0,i).filter(other=>other.low<fan.high+track&&fan.low<other.high+track).map(other=>other.track));
      while(taken.has(fan.track))fan.track++;
    });
    const count=Math.max(1,...turning.map(fan=>fan.track+1)),named=fans.some(fan=>fan.list.some(hop=>hop.label));
    const low=from+exit*.8,high=Math.max(low,to-tip-8),step=Math.min(track,(high-low)/Math.max(1,count-1));
    const first=named?low:Math.max(low,(low+high)/2-step*(count-1)/2);
    for(const fan of fans)for(const hop of fan.list)hop.bend=first+fan.track*step;
  }
}
// Without places where the line does not turn.
function tidy(points:Point[]):Point[]{
  return points.filter((at,i)=>{
    const a=points[i-1],b=points[i+1];
    return !a||!b||!(Math.abs(a.u-at.u)<.05&&Math.abs(at.u-b.u)<.05||Math.abs(a.v-at.v)<.05&&Math.abs(at.v-b.v)<.05);
  });
}

// The line stops where its arrowhead begins.
export function trace(points:Spot[],radius=9):string{
  const all=[...points],end=all.at(-1)!,before=all.at(-2)!,length=Math.hypot(end.x-before.x,end.y-before.y)||1;
  all[all.length-1]={x:end.x-(end.x-before.x)/length*tip,y:end.y-(end.y-before.y)/length*tip};
  const text=(at:Spot)=>at.x.toFixed(1)+' '+at.y.toFixed(1);
  let path='M'+text(all[0]);
  for(let i=1;i<all.length-1;i++){
    const [a,at,b]=[all[i-1],all[i],all[i+1]],one=Math.hypot(a.x-at.x,a.y-at.y)||1,two=Math.hypot(b.x-at.x,b.y-at.y)||1,r=Math.min(radius,one/2,two/2);
    path+=' L'+text({x:at.x+(a.x-at.x)/one*r,y:at.y+(a.y-at.y)/one*r})+' Q'+text(at)+' '+text({x:at.x+(b.x-at.x)/two*r,y:at.y+(b.y-at.y)/two*r});
  }
  return path+' L'+text(all.at(-1)!);
}
