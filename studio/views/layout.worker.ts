import {forceCollide,forceLink,forceManyBody,forceSimulation,forceX,forceY,
  type SimulationLinkDatum,type SimulationNodeDatum} from 'd3-force';

// `drop` moves the center of a tall body (an expanded table) below its header.
// A held body stays where it is until a person drags something.
export type Body={x:number,y:number,r:number,pad:number,drop:number,fixed:boolean,held:boolean,group:number};
export type Link={source:number,target:number,weight:number};
export type Command=
  {type:'start',epoch:number,bodies:Body[],links:Link[],focus:number,alpha:number,lead:number,still:boolean,aspect:number,spacing:number,rest:boolean}|
  {type:'drag',epoch:number,index:number,x:number,y:number}|{type:'release',epoch:number}|
  {type:'pause'}|{type:'resume'}|{type:'stop'};
export type Frame={epoch:number,positions:Float32Array,settled:boolean};
type Particle=Body & SimulationNodeDatum & {x:number,y:number,vx:number,vy:number,degree:number,index:number};
type Spring=SimulationLinkDatum<Particle> & {source:Particle,target:Particle,weight:number};

const host=self as unknown as {onmessage:(event:{data:Command})=>void,postMessage:(data:Frame,transfer:Transferable[])=>void};
let epoch=0,timer=0,dragging=false,paused=false,done=true;
let particles:Particle[]=[];
let simulation=forceSimulation<Particle>().stop();

function send(settled:boolean){
  const positions=new Float32Array(particles.length*2);
  particles.forEach((p,i)=>{positions[i*2]=p.x;positions[i*2+1]=p.y-p.drop});
  host.postMessage({epoch,positions,settled},[positions.buffer]);
}
function halt(){clearTimeout(timer);timer=0}
function run(){if(!timer&&!paused)timer=setTimeout(step,16) as unknown as number}
function step(){
  timer=0;
  simulation.tick();
  done=!dragging&&simulation.alpha()<simulation.alphaMin();
  send(done);
  if(!done)run();
}
// Keep passing nodes away from the arrows of the focused one.
function clearance(springs:Spring[],focus:Particle|undefined){
  const near=springs.filter(s=>s.source===focus||s.target===focus);
  return (alpha:number)=>{
    for(const {source:a,target:b} of near){
      const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y)||1;
      for(const p of particles){
        if(p===a||p===b)continue;
        const along=((p.x-a.x)*x+(p.y-a.y)*y)/d;
        if(along<=0||along>=d)continue;
        const gap=((p.y-a.y)*x-(p.x-a.x)*y)/d;
        const push=(p.r+16-Math.abs(gap))*.48*Math.sqrt(alpha);
        if(push<=0)continue;
        const shift=push*Math.sign(gap||1);
        p.vx-=shift*y/d;p.vy+=shift*x/d;
      }
    }
  };
}
// Members of one category stay together, and each category keeps its own area.
// The packed size of a group is steadier than its momentary outline.
function territories(center:Particle|undefined,spacing:number){
  const groups=new Map<number,Particle[]>();
  for(const p of particles)if(p!==center&&p.group>=0)groups.set(p.group,[...groups.get(p.group)??[],p]);
  const areas=[...groups.values()].map(members=>({members,x:0,y:0,
    r:members.length===1?members[0].pad+8:Math.sqrt(members.reduce((sum,p)=>sum+(p.pad+15*spacing)**2,0))*1.16}));
  return (alpha:number)=>{
    for(const area of areas){
      area.x=area.members.reduce((sum,p)=>sum+p.x,0)/area.members.length;
      area.y=area.members.reduce((sum,p)=>sum+p.y,0)/area.members.length;
      if(area.members.length>1)for(const p of area.members){p.vx+=(area.x-p.x)*.3*alpha;p.vy+=(area.y-p.y)*.3*alpha}
    }
    const move=(area:typeof areas[number],x:number,y:number)=>{for(const p of area.members){p.vx+=x;p.vy+=y}};
    const force=.55*Math.sqrt(alpha);
    areas.forEach((a,i)=>{
      for(const b of areas.slice(i+1)){
        const x=b.x-a.x||1e-3*(i+1),y=b.y-a.y||1e-3,d=Math.hypot(x,y),overlap=a.r+b.r+34*spacing-d;
        if(overlap<=0)continue;
        const share=b.r*b.r/(a.r*a.r+b.r*b.r),push=overlap*force;
        move(a,-x/d*push*share,-y/d*push*share);move(b,x/d*push*(1-share),y/d*push*(1-share));
      }
      if(!center)return;
      const x=a.x-center.x||1e-3,y=a.y-center.y||1e-3*(i+1),d=Math.hypot(x,y),overlap=a.r+center.pad+58*spacing-d;
      if(overlap>0)move(a,x/d*overlap*force,y/d*overlap*force);
    });
  };
}
function start({bodies,links,focus,alpha,lead,still,aspect,spacing,rest,...next}:Extract<Command,{type:'start'}>){
  halt();
  epoch=next.epoch;dragging=false;done=false;
  particles=bodies.map((body,index)=>{
    const y=body.y+body.drop;
    return {...body,y,vx:0,vy:0,degree:0,index,...(body.fixed||body.held)&&{fx:body.x,fy:y}};
  });
  for(const {source,target} of links){particles[source].degree++;particles[target].degree++}
  const center=particles[focus],grouped=bodies.some(body=>body.group>=0);
  const springs=links.map(link=>({...link})) as unknown as Spring[];
  simulation=forceSimulation(particles).stop()
    .force('links',forceLink<Particle,Spring>(springs)
      .distance(({source:a,target:b})=>(a===center||b===center?122:74)*spacing+a.pad+b.pad)
      // Links between groups bend, or they would pull every area into one heap.
      .strength(({source:a,target:b,weight})=>a.group===b.group?weight===1?.14:.4:a===center||b===center?.07:
        // A node with dozens of links is not torn towards all of them at once.
        .025*Math.min(1,4/Math.max(a.degree,b.degree))))
    .force('repel',forceManyBody<Particle>().strength(p=>(grouped?-190-p.degree*6-p.r*3:-330-p.degree*20-p.r*3)*spacing).distanceMax(grouped?520:900))
    .force('x',forceX<Particle>().strength(p=>p===center?.26:(p.degree?.036:.075)/aspect))
    .force('y',forceY<Particle>().strength(p=>p===center?.26:(p.degree?.044:.09)*aspect))
    .force('territories',territories(center,spacing))
    .force('clearance',clearance(springs,center))
    .force('collide',forceCollide<Particle>(p=>p.pad+12*spacing).iterations(3))
    .velocityDecay(.45).alphaDecay(.042).alphaMin(.01).alpha(alpha);
  if(rest)done=true;
  else if(still){
    while(simulation.alpha()>=simulation.alphaMin())simulation.tick();
    done=true;send(true);
  }else{
    simulation.tick(lead);
    send(false);
    run();
  }
}
host.onmessage=({data})=>{
  if(data.type==='start')start(data);
  else if(data.type==='pause'){paused=true;halt()}
  else if(data.type==='resume'){paused=false;if(!done)run()}
  else if(data.type==='stop'){done=true;halt()}
  else if(data.epoch!==epoch)return;
  else if(data.type==='drag'){
    const p=particles[data.index];
    for(const other of particles)if(other.held){other.held=false;if(!other.fixed)other.fx=other.fy=undefined}
    p.fx=p.x=data.x;p.fy=p.y=data.y+p.drop;
    if(!dragging){dragging=true;done=false;simulation.alpha(.32).alphaTarget(.34)}
    run();
  }else{
    dragging=false;
    simulation.alphaTarget(0).alpha(.2);
    run();
  }
};
