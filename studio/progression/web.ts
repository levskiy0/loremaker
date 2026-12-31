import type {Spot} from '../kit/layered';
import type {Gain,RankNode} from '../pages/types';

// How a constellation stands and how one gets to a star. Pure functions only.
export const sizeOf={small:52,notable:72,keystone:94} as const;
export const diameter=(node:RankNode)=>sizeOf[node.size??'small'];
type Link={node:string,need:number};
export function linksOf(nodes:RankNode[]):Map<string,Link[]>{
  const links=new Map<string,Link[]>(nodes.map(node=>[node.node,[]]));
  for(const {node:id,prerequisites} of nodes)for(const {node,rank} of prerequisites){
    links.get(id)!.push({node,need:rank});
    links.get(node)?.push({node:id,need:1});
  }
  return links;
}
const starts=(nodes:RankNode[])=>nodes.filter(node=>!node.prerequisites.length);

const step=132,room=118;
// Rings around the starts. A branch gets as much of the circle as it has ends.
function rings(nodes:RankNode[]):Map<string,Spot>{
  const links=linksOf(nodes),below=new Map<string,string[]>(nodes.map(node=>[node.node,[]])),seen=new Set<string>(),roots:string[]=[];
  for(const {node:root} of [...starts(nodes),...nodes]){
    if(seen.has(root))continue;
    seen.add(root);roots.push(root);
    if(roots.length<starts(nodes).length)continue;
    const queue=roots.filter(id=>!below.get(id)!.length);
    for(const id of queue)for(const {node} of links.get(id)!)if(!seen.has(node)){seen.add(node);below.get(id)!.push(node);queue.push(node)}
  }
  const ends=new Map<string,number>();
  const count=(id:string):number=>{const total=Math.max(1,below.get(id)!.reduce((sum,next)=>sum+count(next),0));ends.set(id,total);return total};
  const total=roots.reduce((sum,id)=>sum+count(id),0),levels:{id:string,from:number,to:number}[][]=[];
  let layer:{id:string,from:number,to:number}[]=[],from=-Math.PI/2;
  for(const id of roots){const width=ends.get(id)!/total*Math.PI*2;layer.push({id,from,to:from+width});from+=width}
  while(layer.length){
    levels.push(layer);
    layer=layer.flatMap(({id,from,to})=>{
      let at=from;
      return below.get(id)!.map(next=>{const width=(to-from)*ends.get(next)!/ends.get(id)!,own={id:next,from:at,to:at+width};at+=width;return own});
    });
  }
  const spots=new Map<string,Spot>();
  let radius=roots.length===1?-step:step*.3;
  for(const level of levels){
    // The closest two neighbours of a ring say how wide it has to be.
    const turns=level.map(({from,to})=>(from+to)/2),near=Math.min(Math.PI*2,...turns.slice(1).map((turn,i)=>turn-turns[i]));
    radius=Math.max(radius+step,level.length>1?room/2/Math.sin(Math.min(Math.PI,near)/2):0);
    level.forEach(({id},i)=>spots.set(id,{x:Math.round(Math.cos(turns[i])*radius),y:Math.round(Math.sin(turns[i])*radius)}));
  }
  return spots;
}
// Math.hypot to the last digit, several times faster. The scaling matters: a
// plain square root rounds differently, and over hundreds of steps that moves
// the stars of every tree without saved places.
export function distance(x:number,y:number):number{
  const most=Math.max(Math.abs(x),Math.abs(y));
  if(!most)return 0;
  const a=x/most,b=y/most;
  return Math.sqrt(a*a+b*b)*most;
}
// Rings know nothing of lines between branches. Joined skills draw together and
// strangers move apart, always in the same way, until few lines cross.
const crowd=240;
function relax(nodes:RankNode[],spots:Map<string,Spot>):Map<string,Spot>{
  if(nodes.length<3||nodes.length>crowd)return spots;
  const at=nodes.map(({node})=>({...spots.get(node)!})),index=new Map(nodes.map(({node},i)=>[node,i]));
  const lines=nodes.flatMap(({prerequisites},i)=>prerequisites.flatMap(({node})=>index.has(node)?[[i,index.get(node)!]]:[]));
  const moves=at.map(()=>({x:0,y:0}));
  const push=(shove:(gap:number)=>number)=>{
    for(const move of moves)move.x=move.y=0;
    for(let i=0;i<at.length;i++){
      const a=at[i],own=moves[i];
      for(let j=i+1;j<at.length;j++){
        const b=at[j],other=moves[j],x=a.x-b.x,y=a.y-b.y,gap=distance(x,y)||1,by=shove(gap)/gap;
        if(!by)continue;
        own.x+=x*by;own.y+=y*by;other.x-=x*by;other.y-=y*by;
      }
    }
  };
  for(let left=260;left--;){
    const most=step*.5*left/260+1;
    push(gap=>step*step/gap);
    for(const [i,j] of lines){
      const x=at[i].x-at[j].x,y=at[i].y-at[j].y,by=Math.hypot(x,y)/step;
      moves[i].x-=x*by;moves[i].y-=y*by;moves[j].x+=x*by;moves[j].y+=y*by;
    }
    moves.forEach(({x,y},i)=>{const size=Math.hypot(x,y)||1,by=Math.min(size,most)/size;at[i].x+=x*by;at[i].y+=y*by});
  }
  for(let left=60;left--;){
    push(gap=>Math.max(0,room-gap)/2);
    moves.forEach(({x,y},i)=>{at[i].x+=x;at[i].y+=y});
  }
  // The first start stays in the middle.
  const first=at[index.get((starts(nodes)[0]??nodes[0]).node)!],{x,y}=first;
  return new Map(nodes.map(({node},i)=>[node,{x:Math.round(at[i].x-x),y:Math.round(at[i].y-y)}]));
}
// Kept places win. A new skill settles beside the one it is joined to, where
// there is the most room.
export function settle(nodes:RankNode[],kept:Record<string,[number,number]>={}):Map<string,Spot>{
  const own=nodes.filter(node=>kept[node.node]);
  if(!own.length)return relax(nodes,rings(nodes));
  const spots=new Map<string,Spot>(own.map(({node})=>[node,{x:kept[node][0],y:kept[node][1]}])),links=linksOf(nodes);
  let waiting=nodes.filter(node=>!kept[node.node]);
  while(waiting.length){
    const next=waiting.find(({node})=>links.get(node)!.some(link=>spots.has(link.node)))??waiting[0];
    const beside=links.get(next.node)!.map(link=>spots.get(link.node)).find(Boolean)??[...spots.values()].reduce((low,at)=>at.y>low.y?at:low);
    const free=(at:Spot)=>Math.min(...[...spots.values()].map(other=>Math.hypot(other.x-at.x,other.y-at.y)));
    const options=[1,1.6,2.4].flatMap(far=>Array.from({length:16},(_,i)=>({x:Math.round(beside.x+Math.cos(i*Math.PI/8)*step*far),y:Math.round(beside.y+Math.sin(i*Math.PI/8)*step*far)})));
    spots.set(next.node,options.find(at=>free(at)>=step*.99)??options.reduce((best,at)=>free(at)>free(best)?at:best));
    waiting=waiting.filter(node=>node!==next);
  }
  return spots;
}
// A tree is drawn again on every hover and every learned rank, and its stars
// stay where they are. Only its skills, lines and saved places move them.
export function arranger(){
  let known:string|undefined,spots=new Map<string,Spot>();
  return (nodes:RankNode[],kept:Record<string,[number,number]>={})=>{
    const shape=JSON.stringify([nodes.map(({node,prerequisites})=>[node,prerequisites.map(need=>need.node)]),kept]);
    if(shape!==known){spots=settle(nodes,kept);known=shape}
    return spots;
  };
}

export type Way={path:string[],cost:number}|{blocked:string};
const refused=(node:RankNode)=>node.rank===0&&node.reasons.some(reason=>reason.code==='CONDITION');
// Everything to learn, in order, to get to a skill for the fewest points.
export function wayTo(nodes:RankNode[],target:string,web:boolean):Way|undefined{
  const byId=new Map(nodes.map(node=>[node.node,node])),end=byId.get(target);
  if(!end||end.rank>=end.maxRank)return;
  const priced=(path:string[]):Way=>({path,cost:path.reduce((sum,id)=>sum+byId.get(id)!.cost,0)});
  if(end.rank>0)return priced([target]);
  return web?across():upwards();
  function across():Way{
    if(refused(end!))return {blocked:target};
    const links=linksOf(nodes),best=new Map<string,{cost:number,steps:number,path:string[]}>(),done=new Set<string>();
    const offer=(id:string,cost:number,path:string[])=>{const old=best.get(id);if(!old||cost<old.cost||cost===old.cost&&path.length<old.steps)best.set(id,{cost,steps:path.length,path})};
    for(const node of nodes){
      if(node.rank>0)offer(node.node,0,[]);
      else if(!node.prerequisites.length&&!refused(node))offer(node.node,node.cost,[node.node]);
    }
    for(;;){
      let id:string|undefined;
      for(const [next,item] of best)if(!done.has(next)&&(id===undefined||item.cost<best.get(id)!.cost||item.cost===best.get(id)!.cost&&item.steps<best.get(id)!.steps))id=next;
      if(id===undefined)return {blocked:target};
      const {cost,path}=best.get(id)!,node=byId.get(id)!;
      if(id===target)return priced(path);
      done.add(id);
      for(const {node:next} of links.get(id)!){
        const other=byId.get(next)!;
        if(done.has(next)||refused(other))continue;
        // The line may ask for more ranks of this skill than it has so far.
        const need=links.get(next)!.filter(link=>link.node===id).reduce((least,link)=>Math.min(least,link.need),Infinity);
        const more=Math.max(0,need-Math.max(node.rank,1));
        offer(next,cost+more*node.cost+other.cost,[...path,...Array<string>(more).fill(id),next]);
      }
    }
  }
  function upwards():Way{
    const price=new Map<string,number>(),planned=new Map(nodes.map(node=>[node.node,node.rank])),path:string[]=[];
    const group=(node:RankNode)=>[...Map.groupBy(node.prerequisites.filter(need=>need.group!==undefined),need=>need.group!).values()];
    // A rough price is enough to choose between ways that each open the skill.
    const worth=(id:string,rank:number):number=>{
      const node=byId.get(id);
      if(!node||refused(node))return Infinity;
      if(node.rank>=rank)return 0;
      if(!price.has(id))price.set(id,node.rank?0:node.prerequisites.filter(need=>need.group===undefined).reduce((sum,need)=>sum+worth(need.node,need.rank),0)+
        group(node).reduce((sum,any)=>sum+Math.min(...any.map(need=>worth(need.node,need.rank))),0));
      return price.get(id)!+(rank-node.rank)*node.cost;
    };
    const ensure=(id:string,rank:number):string|undefined=>{
      const node=byId.get(id);
      if(!node||refused(node))return id;
      if(planned.get(id)!>=rank)return;
      if(!planned.get(id)){
        const wanted=[...node.prerequisites.filter(need=>need.group===undefined),
          ...group(node).flatMap(any=>any.some(need=>planned.get(need.node)!>=need.rank)?[]:[any.reduce((best,need)=>worth(need.node,need.rank)<worth(best.node,best.rank)?need:best)])];
        for(const need of wanted){const blocked=ensure(need.node,need.rank);if(blocked)return blocked}
      }
      while(planned.get(id)!<rank){planned.set(id,planned.get(id)!+1);path.push(id)}
    };
    const blocked=ensure(target,1);
    return blocked?{blocked}:priced(path);
  }
}

// What all learned skills give together.
export function totals(nodes:RankNode[]):Gain[]{
  const sums=new Map<string,Gain>();
  for(const node of nodes)for(const gain of node.rank?node.gives??[]:[]){
    const old=sums.get(gain.key);
    sums.set(gain.key,{...gain,value:Number(((old?.value??0)+gain.value*node.rank).toFixed(6))});
  }
  return [...sums.values()];
}
export const gainText=({name,unit,value}:Gain)=>(value>0?'+':'−')+Math.abs(value)+(unit==='%'?'%':unit?' '+unit:'')+' '+name;
