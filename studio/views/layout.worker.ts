import {forceCollide,forceLink,forceManyBody,forceSimulation,forceX,forceY,
  type SimulationLinkDatum,type SimulationNodeDatum} from 'd3-force';

// `drop` moves the center of a tall body (an expanded table) below its header.
export type Body={x:number,y:number,r:number,pad:number,drop:number,fixed:boolean};
export type Link={source:number,target:number,weight:number};
export type Command=
  {type:'start',epoch:number,bodies:Body[],links:Link[],focus:number,alpha:number,lead:number,still:boolean,aspect:number}|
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
function start({bodies,links,focus,alpha,lead,still,aspect,...next}:Extract<Command,{type:'start'}>){
  halt();
  epoch=next.epoch;dragging=false;done=false;
  particles=bodies.map((body,index)=>{
    const y=body.y+body.drop;
    return {...body,y,vx:0,vy:0,degree:0,index,...body.fixed&&{fx:body.x,fy:y}};
  });
  for(const {source,target} of links){particles[source].degree++;particles[target].degree++}
  const center=particles[focus];
  const springs=links.map(link=>({...link})) as unknown as Spring[];
  simulation=forceSimulation(particles).stop()
    .force('links',forceLink<Particle,Spring>(springs)
      .distance(({source:a,target:b})=>(a===center||b===center?122:74)+a.pad+b.pad)
      .strength(({weight})=>weight===1?.14:.4))
    .force('repel',forceManyBody<Particle>().strength(p=>-330-p.degree*20-p.r*3).distanceMax(900))
    .force('x',forceX<Particle>().strength(p=>p===center?.26:(p.degree?.036:.075)/aspect))
    .force('y',forceY<Particle>().strength(p=>p===center?.26:(p.degree?.044:.09)*aspect))
    .force('clearance',clearance(springs,center))
    .force('collide',forceCollide<Particle>(p=>p.pad+12).iterations(3))
    .velocityDecay(.45).alphaDecay(.042).alphaMin(.01).alpha(alpha);
  if(still){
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
    p.fx=p.x=data.x;p.fy=p.y=data.y+p.drop;
    if(!dragging){dragging=true;done=false;simulation.alpha(.32).alphaTarget(.34)}
    run();
  }else{
    dragging=false;
    simulation.alphaTarget(0).alpha(.2);
    run();
  }
};
