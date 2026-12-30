// Places a directed graph in layers so that arrows run one way. Pure and
// deterministic: the same graph always gives the same picture.
export type Box={id:string,width:number,height:number};
export type Arrow={id:string,from:string,to:string,label?:string};
export type Spot={x:number,y:number};
export type Placed={points:Map<string,Spot>,routes:Map<string,Spot[]>,width:number,height:number};

type Cell={id:string,size:number,depth:number,dummy?:boolean,at:number};
export const gap={layer:72,node:26,part:64};

function parts(boxes:Box[],arrows:Arrow[]){
  const around=new Map<string,string[]>(boxes.map(box=>[box.id,[]]));
  for(const {from,to} of arrows){around.get(from)!.push(to);around.get(to)!.push(from)}
  const seen=new Set<string>(),found:string[][]=[];
  for(const {id} of boxes){
    if(seen.has(id))continue;
    const part=[id];seen.add(id);
    for(const at of part)for(const next of around.get(at)!)if(!seen.has(next)){seen.add(next);part.push(next)}
    found.push(part);
  }
  return found;
}

// Walk from the sources and turn the arrows that close a loop around.
function acyclic(ids:string[],arrows:Arrow[]){
  const out=new Map<string,Arrow[]>(ids.map(id=>[id,[]])),incoming=new Map(ids.map(id=>[id,0]));
  for(const arrow of arrows){out.get(arrow.from)!.push(arrow);incoming.set(arrow.to,incoming.get(arrow.to)!+1)}
  const state=new Map<string,1|2>(),turned=new Set<string>();
  const roots=[...ids.filter(id=>!incoming.get(id)),...ids];
  for(const root of roots){
    if(state.has(root))continue;
    const stack:{id:string,next:number}[]=[{id:root,next:0}];
    state.set(root,1);
    while(stack.length){
      const top=stack.at(-1)!,arrow=out.get(top.id)![top.next++];
      if(!arrow){state.set(top.id,2);stack.pop();continue}
      const seen=state.get(arrow.to);
      if(seen===1)turned.add(arrow.id);
      else if(!seen){state.set(arrow.to,1);stack.push({id:arrow.to,next:0})}
    }
  }
  return turned;
}

function ranks(ids:string[],links:{from:string,to:string}[]){
  const rank=new Map(ids.map(id=>[id,0])),left=new Map(ids.map(id=>[id,0])),out=new Map<string,string[]>(ids.map(id=>[id,[]]));
  for(const {from,to} of links){left.set(to,left.get(to)!+1);out.get(from)!.push(to)}
  const queue=ids.filter(id=>!left.get(id));
  for(const id of queue)for(const to of out.get(id)!){
    rank.set(to,Math.max(rank.get(to)!,rank.get(id)!+1));
    left.set(to,left.get(to)!-1);
    if(!left.get(to))queue.push(to);
  }
  // A source with a distant target sits right before it.
  for(const id of [...queue].reverse()){
    const next=out.get(id)!;
    if(next.length&&!links.some(link=>link.to===id))rank.set(id,Math.min(...next.map(to=>rank.get(to)!))-1);
  }
  return rank;
}

function arrange(boxes:Box[],arrows:Arrow[],along:'width'|'height'){
  const across=along==='width'?'height':'width';
  const ids=boxes.map(box=>box.id),byId=new Map(boxes.map(box=>[box.id,box]));
  const real=arrows.filter(arrow=>arrow.from!==arrow.to);
  const turned=acyclic(ids,real);
  const links=real.map(arrow=>turned.has(arrow.id)?{...arrow,from:arrow.to,to:arrow.from}:arrow);
  const rank=ranks(ids,links);
  const layers:Cell[][]=[],cells=new Map<string,Cell>();
  const put=(id:string,depth:number,size:number,dummy?:boolean)=>{
    const cell={id,depth,size,dummy,at:0};
    (layers[depth]??=[]).push(cell);cells.set(id,cell);
    return cell;
  };
  for(const box of boxes)put(box.id,rank.get(box.id)!,box[across]);
  for(let i=0;i<layers.length;i++)layers[i]??=[];
  // A long arrow owns a narrow lane in every layer it crosses.
  const chains=new Map<string,string[]>(),pairs:[string,string][]=[];
  for(const {id,from,to} of links){
    const chain=[from];
    for(let depth=rank.get(from)!+1;depth<rank.get(to)!;depth++)chain.push(put(id+'\u0000'+depth,depth,10,true).id);
    chain.push(to);
    chains.set(id,chain);
    for(let i=1;i<chain.length;i++)pairs.push([chain[i-1],chain[i]]);
  }
  const before=new Map<string,string[]>(),after=new Map<string,string[]>();
  for(const [a,b] of pairs){
    after.set(a,[...after.get(a)??[],b]);before.set(b,[...before.get(b)??[],a]);
  }
  for(let sweep=0;sweep<8;sweep++){
    const down=sweep%2===0,near=down?before:after;
    for(let step=1;step<layers.length;step++){
      const depth=down?step:layers.length-1-step,layer=layers[depth],other=layers[depth+(down?-1:1)];
      const position=new Map(other.map((cell,i)=>[cell.id,i]));
      const weight=new Map(layer.map((cell,i)=>{
        const places=(near.get(cell.id)??[]).map(id=>position.get(id)!).filter(at=>at!==undefined);
        return [cell.id,places.length?places.reduce((a,b)=>a+b)/places.length:i];
      }));
      layer.sort((a,b)=>weight.get(a.id)!-weight.get(b.id)!);
    }
  }
  const space=(a:Cell,b:Cell)=>(a.size+b.size)/2+(a.dummy||b.dummy?gap.node*.7:gap.node);
  for(const layer of layers){
    let at=0;
    layer.forEach((cell,i)=>{at=i?at+space(layer[i-1],cell):0;cell.at=at});
    const middle=at/2;
    for(const cell of layer)cell.at-=middle;
  }
  // Pull every box toward its neighbours without letting two overlap.
  for(let pass=0;pass<14;pass++){
    const down=pass%2===0,near=down?before:after;
    for(const layer of down?layers:[...layers].reverse()){
      const wish=layer.map(cell=>{
        const list=near.get(cell.id)??[];
        return list.length?list.reduce((sum,id)=>sum+cells.get(id)!.at,0)/list.length:cell.at;
      });
      // Two one-sided passes. Their average keeps a group centred on its wish.
      const low=[...wish],high=[...wish];
      for(let i=1;i<layer.length;i++)low[i]=Math.max(low[i],low[i-1]+space(layer[i-1],layer[i]));
      for(let i=layer.length-2;i>=0;i--)high[i]=Math.min(high[i],high[i+1]-space(layer[i],layer[i+1]));
      layer.forEach((cell,i)=>{cell.at=(low[i]+high[i])/2});
    }
  }
  // Names on lines need a place between the layers: one under another above the
  // same box, or beside each other's line when the picture runs to the right.
  const extra=layers.map(()=>0),named=new Map<string,number>();
  for(const {to,label} of links){
    if(!label)continue;
    const count=(named.get(to)??0)+1,depth=rank.get(to)!-1;
    named.set(to,count);
    extra[depth]=Math.max(extra[depth],along==='height'?count*22+46:Math.min(150,label.length*6.7+16)+44);
  }
  const starts:number[]=[],edges:{from:number,to:number}[]=[];
  let total=0;
  layers.forEach((layer,i)=>{
    const thick=Math.max(0,...layer.filter(cell=>!cell.dummy).map(cell=>byId.get(cell.id)![along]));
    starts[i]=total+thick/2;
    edges[i]={from:total,to:total+thick};
    total+=thick+(i<layers.length-1?Math.max(gap.layer,extra[i]):0);
  });
  let low=Infinity,high=-Infinity;
  for(const cell of cells.values()){low=Math.min(low,cell.at-cell.size/2);high=Math.max(high,cell.at+cell.size/2)}
  const spot=(id:string):Spot=>{
    const cell=cells.get(id)!,main=starts[cell.depth],side=cell.at-low;
    return along==='width'?{x:main,y:side}:{x:side,y:main};
  };
  const points=new Map(ids.map(id=>[id,spot(id)]));
  const routes=new Map<string,Spot[]>();
  for(const [id,chain] of chains){
    // Where the line leaves one layer and enters the next.
    const all=chain.flatMap((name,i)=>{
      const {x,y}=spot(name),{from,to}=edges[cells.get(name)!.depth],at=(main:number)=>along==='width'?{x:main,y}:{x,y:main};
      return [...i?[at(from)]:[],...i<chain.length-1?[at(to)]:[]];
    });
    // A line that goes back only follows its lanes.
    routes.set(id,turned.has(id)?all.slice(1,-1).reverse():all);
  }
  const side=high-low;
  return {points,routes,width:along==='width'?total:side,height:along==='width'?side:total};
}

export function layered(boxes:Box[],arrows:Arrow[],direction:'right'|'down'='right',aspect=1.6):Placed{
  const known=new Set(boxes.map(box=>box.id));
  const valid=arrows.filter(arrow=>known.has(arrow.from)&&known.has(arrow.to));
  const groups=parts(boxes,valid).map(ids=>{
    const own=new Set(ids);
    return arrange(boxes.filter(box=>own.has(box.id)),valid.filter(arrow=>own.has(arrow.from)),direction==='right'?'width':'height');
  }).sort((a,b)=>b.width*b.height-a.width*a.height);
  // Separate parts fill rows, the largest first, like lines of text.
  const area=groups.reduce((sum,group)=>sum+(group.width+gap.part)*(group.height+gap.part),0);
  const limit=Math.max(Math.sqrt(area*aspect),...groups.map(group=>group.width));
  const points=new Map<string,Spot>(),routes=new Map<string,Spot[]>();
  let x=0,y=0,tall=0,width=0;
  for(const group of groups){
    if(x&&x+group.width>limit){x=0;y+=tall+gap.part;tall=0}
    const move=(point:Spot)=>({x:point.x+x,y:point.y+y});
    for(const [id,point] of group.points)points.set(id,move(point));
    for(const [id,route] of group.routes)routes.set(id,route.map(move));
    x+=group.width+gap.part;tall=Math.max(tall,group.height);width=Math.max(width,x-gap.part);
  }
  return {points,routes,width,height:y+tall};
}
