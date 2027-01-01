import {memo,useEffect,useLayoutEffect,useRef,type CSSProperties,type KeyboardEvent,type ReactNode} from 'react';
import type {Face} from '../host';
import {NodeContent} from './ViewEditor';
import {markColor} from '../entities/marks';
import type {Appearance} from './registry';
import type {Camera,Layout} from './layout';
import type {Point} from '../entities/data';
import {artwork,glyph} from './artwork';
import {apart,arc,bundleWidth,gather} from './bundles';

export type Slot={slot:string,offset:number};
export type SceneNode={
  key:string,id:string,name:string,item:string,group:string,face?:Face,color:string,appearance:Appearance,count?:number,
  round:boolean,width:number,height:number,r:number,compact:boolean,dot:boolean,fixed:boolean,
  focus:boolean,near:boolean,trail:boolean,exception:boolean,rank:number,mounted?:ReactNode
};
export type SceneEdge={
  key:string,id:string,family:string,from:string,to:string,source?:Slot,target?:Slot,
  weight:number,label:string,color:string,active:boolean,muted:boolean,arrow:boolean
};
export type Model={nodes:SceneNode[],edges:SceneEdge[],focus?:string,selected?:string,dense:boolean,names?:'auto'|'all',zones?:Map<string,string>};
type Actions={
  onSelect:(node:SceneNode)=>void,onOpen:(node:SceneNode)=>void,onHover:(key?:string)=>void,onActive:(key?:string)=>void,
  onMenu:(node:SceneNode,trigger:HTMLElement)=>void
};
type Props=Actions & {model:Model,hover?:string,active?:string,layout:Layout,camera:Camera,quiet:boolean};

const mask=(shape:string|undefined,r:number,x:number,y:number)=>{
  const a=Math.abs(x),b=Math.abs(y);
  if(shape==='square')return r/Math.max(a,b);
  if(shape==='diamond')return r/(a+b);
  if(shape==='hexagon')return r/Math.max(a+b/2,b);
  return r;
};
export function reach(node:SceneNode,x:number,y:number){
  if(node.round)return mask(node.dot?undefined:node.face?.shape,node.r,x,y);
  return Math.min(node.width/2/Math.abs(x),node.height/2/Math.abs(y));
}
export function contains(node:SceneNode,center:Point,point:Point,slack=0){
  const x=Math.abs(point.x-center.x),y=Math.abs(point.y-center.y);
  return node.round?Math.hypot(x,y)<=Math.max(node.r,11)+slack:x<=node.width/2+slack&&y<=node.height/2+slack;
}
// Labels keep a readable size while the board zooms out.
const textScale=(scale:number)=>Math.max(1,Math.min(2.2,.92/scale));
const nameSize=(node:SceneNode)=>node.focus?16:node.near||node.rank<2?13:12;
const widths=new Map<string,number>();
let ruler:CanvasRenderingContext2D|null|undefined;
const font=(size:number,weight:number)=>weight+' '+size+'px -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif';
function measure(text:string,size:number){
  const key=size+text;
  let width=widths.get(key);
  if(width===undefined){
    ruler??=typeof Path2D==='undefined'?null:document.createElement('canvas').getContext('2d');
    if(ruler)ruler.font=font(size,570);
    width=ruler?ruler.measureText(text).width:text.length*size*.56;
    if(widths.size>4000)widths.clear();
    widths.set(key,width);
  }
  return width;
}
const short=(text:string,max=26)=>text.length>max?text.slice(0,max-1)+'…':text;

type Line={from:Point,to:Point,length:number,x:number,y:number};
function segment(edge:SceneEdge,a:SceneNode,b:SceneNode,points:Map<string,Point>):Line|undefined{
  const p=points.get(a.key),q=points.get(b.key);
  if(!p||!q||a===b)return;
  const start={x:p.x,y:p.y+(edge.source?.offset??0)},end={x:q.x,y:q.y+(edge.target?.offset??0)};
  const dx=end.x-start.x,dy=end.y-start.y,length=Math.hypot(dx,dy);
  if(!length)return;
  const x=dx/length,y=dy/length,tip=edge.arrow?4:1;
  const r=edge.source?0:reach(a,x,y)+2,s=edge.target?0:reach(b,x,y)+tip;
  if(!edge.source&&!edge.target&&length<r+s+3)return;
  const side=Math.sign(dx)*109;
  return {length:length-r-s,x,y,
    from:edge.source?{x:start.x+side,y:start.y}:{x:start.x+x*r,y:start.y+y*r},
    to:edge.target?{x:end.x-side,y:end.y}:{x:end.x-x*s,y:end.y-y*s}};
}

type Placement={x:number,y:number,shown:boolean};
type Labels={names:Map<string,Placement>,edges:Map<string,Placement>};
// Names come first, then relation labels look for a free place on their line.
function arrange(model:Model,layout:Layout,scale:number,lines:Map<string,Line>,hover?:string,taken:number[][]=[]):Labels{
  const k=textScale(scale);
  const names=new Map<string,Placement>(),edges=new Map<string,Placement>();
  const boxes=[...taken];
  for(const node of model.nodes){
    const p=layout.points.get(node.key);
    if(p)boxes.push([p.x,p.y,node.round?node.r+3:node.width/2,node.round?node.r+3:node.height/2]);
  }
  const free=(x:number,y:number,w:number,h:number)=>!boxes.some(([a,b,rx,ry])=>Math.abs(a-x)<rx+w&&Math.abs(b-y)<ry+h);
  const order=model.nodes.filter(node=>node.round).sort((a,b)=>
    Number(b.key===hover)-Number(a.key===hover)||Number(b.focus)-Number(a.focus)||Number(b.near)-Number(a.near)||a.rank-b.rank);
  for(const node of order){
    const p=layout.points.get(node.key);
    if(!p)continue;
    const always=model.names==='all'||node.focus||node.key===hover||node.key===model.selected;
    const size=nameSize(node)*k;
    const w=measure(short(node.name),nameSize(node))*k/2+4,h=size*.62+2,gap=node.focus?10:5;
    if(node.compact&&!always&&!node.near){names.set(node.key,{x:0,y:node.r+gap+h,shown:false});continue}
    const v=node.r+gap+h,u=node.r+gap+w;
    const options=[[0,v],[0,-v],[u,0],[-u,0],[u*.8,v*.9],[-u*.8,v*.9],[u*.8,-v*.9],[-u*.8,-v*.9]];
    const choice=options.find(([x,y])=>free(p.x+x,p.y+y,w,h));
    const [x,y]=choice??options[0];
    const shown=!!choice||always;
    names.set(node.key,{x,y,shown});
    if(shown)boxes.push([p.x+x,p.y+y,w,h]);
  }
  for(const edge of model.edges){
    const line=lines.get(edge.key);
    if(!edge.label||!line)continue;
    const w=measure(short(edge.label),12)*k/2+5,h=9*k;
    let found:Placement|undefined;
    if(line.length>34)for(const at of [.5,.4,.6,.3,.7]){
      const x=line.from.x+(line.to.x-line.from.x)*at,y=line.from.y+(line.to.y-line.from.y)*at;
      if(!free(x,y,w,h))continue;
      found={x,y,shown:true};
      boxes.push([x,y,w,h]);
      break;
    }
    edges.set(edge.key,found??{x:0,y:0,shown:false});
  }
  return {names,edges};
}

// A quiet area behind each category.
export type Zone={id:string,name:string,color:string,members:SceneNode[]};
export function zonesOf({nodes,zones}:Pick<Model,'nodes'|'zones'>):Zone[]{
  if(!zones||nodes.length<5)return [];
  const found=new Map<string,Zone>();
  for(const node of nodes){
    if(!node.group)continue;
    const zone=found.get(node.group)??{id:node.group,name:zones.get(node.group)??'',color:node.color,members:[]};
    zone.members.push(node);found.set(node.group,zone);
  }
  return [...found.values()].filter(zone=>zone.members.length>1);
}
export function outline(points:Point[]):Point[]{
  const sorted=[...points].sort((a,b)=>a.x-b.x||a.y-b.y);
  const half=(list:Point[])=>{
    const hull:Point[]=[];
    for(const p of list){
      while(hull.length>1){
        const [a,b]=hull.slice(-2);
        if((b.x-a.x)*(p.y-a.y)-(b.y-a.y)*(p.x-a.x)>0)break;
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0,-1);
  };
  return [...half(sorted),...half(sorted.reverse())];
}
function shape(zone:Zone,points:Map<string,Point>,k:number){
  const spots:Point[]=[];
  for(const node of zone.members){
    const p=points.get(node.key);
    if(!p)continue;
    const w=node.round?node.r+7:node.width/2,h=node.round?node.r+7:node.height/2,below=node.mounted?Math.min(5,node.count??5)*28+66:node.round&&!node.dot?16:0;
    if(node.round)for(let i=0;i<8;i++)spots.push({x:p.x+Math.cos(i*Math.PI/4)*w,y:p.y+Math.sin(i*Math.PI/4)*h+(i>0&&i<4?below:0)});
    else spots.push({x:p.x-w,y:p.y-h},{x:p.x+w,y:p.y-h},{x:p.x-w,y:p.y+h+below},{x:p.x+w,y:p.y+h+below});
  }
  const hull=outline(spots);
  if(hull.length<3)return;
  const top=Math.min(...hull.map(p=>p.y)),edge=hull.filter(p=>p.y<top+12);
  return {hull,path:'M'+hull.map(p=>p.x.toFixed(1)+' '+p.y.toFixed(1)).join('L')+'Z',
    x:edge.reduce((sum,p)=>sum+p.x,0)/edge.length,y:top-13-9*k};
}

type NodeProps=Actions & {node:SceneNode,pressed:boolean,lit:boolean};
const Node=memo(function Node({node,pressed,onSelect,onOpen,onHover,onActive,onMenu}:NodeProps){
  const {round,face,appearance}=node;
  return <button type="button" className="la-node" data-entity={node.id} data-placement-key={node.key}
    data-renderer={appearance.renderer.name} data-fixed={node.fixed||undefined} data-dot={node.dot||undefined}
    data-detail={node.compact?'compact':'detailed'} data-children={appearance.children.name} data-shape={face?.shape??'circle'}
    data-focus={node.focus||undefined} data-near={node.near||undefined} data-trail={node.trail||undefined}
    aria-label={node.name} title={node.exception?node.name+' · outside the category filter':undefined} aria-pressed={pressed}
    onClick={()=>onSelect(node)} onPointerEnter={event=>{if(event.pointerType!=='touch')onHover(node.key)}} onPointerLeave={()=>onHover()}
    onFocus={()=>onActive(node.key)} onBlur={()=>onActive()}
    onKeyDown={(event:KeyboardEvent<HTMLButtonElement>)=>{
      if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey){event.preventDefault();event.stopPropagation();onMenu(node,event.currentTarget)}
      if(event.key==='Enter'&&event.altKey){event.preventDefault();onOpen(node)}
    }}
    style={{'--tint':node.color,'--name':nameSize(node)+'px',
      width:round?node.r*2:node.width,height:round?node.r*2:node.height} as CSSProperties}>
    {node.focus&&round&&!node.dot&&face?.shape&&face.shape!=='circle'&&<i className="la-halo"/>}
    <NodeContent appearance={appearance} name={node.name} face={face} count={node.count} scale={node.compact?.5:1}/>
  </button>;
});

function draw(canvas:HTMLCanvasElement,model:Model,layout:Layout,camera:Camera,lines:Map<string,Line>,labels:Labels,
  mounted:Set<string>,bundled:Set<string>,hover:string|undefined,repaint:()=>void){
  const context=canvas.getContext('2d');
  if(!context)return;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  const width=canvas.clientWidth,height=canvas.clientHeight;
  if(canvas.width!==Math.round(width*ratio)||canvas.height!==Math.round(height*ratio)){
    canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
  }
  const {x,y,scale}=camera.view,k=textScale(scale);
  context.setTransform(ratio,0,0,ratio,0,0);
  context.clearRect(0,0,width,height);
  context.translate(width/2+x,height/2+y);
  context.scale(scale,scale);
  const left=(-width/2-x)/scale-60,right=(width/2-x)/scale+60,top=(-height/2-y)/scale-60,bottom=(height/2-y)/scale+60;
  context.lineCap='round';
  const close=apart(scale),thin=Math.min(1,.75/scale);
  for(const edge of model.edges){
    const shown=bundled.has(edge.key)?close:1;
    if(edge.active||edge.source||edge.target||!shown)continue;
    const line=lines.get(edge.key);
    if(!line)continue;
    context.globalAlpha=(edge.muted?.1:.3)*shown;
    context.strokeStyle=edge.color;
    context.lineWidth=(.5+edge.weight*.08)*thin;
    context.beginPath();context.moveTo(line.from.x,line.from.y);context.lineTo(line.to.x,line.to.y);context.stroke();
  }
  context.textAlign='center';context.textBaseline='middle';context.lineJoin='round';
  function sign(mark:unknown,x:number,y:number,r:number){
    if(typeof mark!=='string')return;
    const picture=glyph(mark,'#171920',repaint);
    if(!picture)return;
    context!.beginPath();context!.arc(x,y,r,0,7);context!.fillStyle=markColor(mark);context!.fill();
    context!.strokeStyle='#171920';context!.lineWidth=2;context!.stroke();
    context!.drawImage(picture.image,x-r*.64,y-r*.64,r*1.28,r*1.28);
  }
  for(const node of model.nodes){
    const p=layout.points.get(node.key);
    if(!p||mounted.has(node.key)||p.x<left||p.x>right||p.y<top||p.y>bottom)continue;
    const faint=hover!==undefined&&!node.near&&!node.focus;
    context.globalAlpha=node.trail?.55:faint?.35:1;
    if(node.round){
      const {r}=node;
      context.beginPath();context.arc(p.x,p.y,r,0,7);
      context.fillStyle=node.dot?node.color:'#1c1e26';context.fill();
      if(!node.dot&&r*scale>5){
        const picture=artwork(node.face?.art,repaint)??glyph(node.face?.symbol,node.color,repaint);
        if(picture){
          const size=picture.full?r*2:r*1.08;
          context.save();context.clip();
          context.drawImage(picture.image,p.x-size/2,p.y-size/2,size,size);
          context.restore();
        }
      }
      if(!node.dot){context.strokeStyle=node.color;context.lineWidth=1.6;context.stroke()}
      sign(node.face?.mark,p.x+r*.71,p.y-r*.71,Math.min(12,Math.max(6.5,r*.34)));
    }else{
      context.beginPath();context.roundRect(p.x-node.width/2,p.y-node.height/2,node.width,node.height,10);
      context.fillStyle='#1f222b';context.fill();context.strokeStyle=node.color;context.lineWidth=1;context.stroke();
      context.fillStyle='#f4f5f9';context.font=font(13,570);
      context.fillText(short(node.name,20),p.x,p.y);
      sign(node.face?.mark,p.x+node.width/2-2,p.y-node.height/2+2,10);
    }
    const label=labels.names.get(node.key);
    if(!label?.shown)continue;
    const size=nameSize(node)*k;
    context.font=font(size,node.focus?620:node.near?570:500);
    context.strokeStyle='#171920';context.lineWidth=5*k;
    context.strokeText(short(node.name),p.x+label.x,p.y+label.y);
    context.fillStyle=node.focus?node.color:node.near?'#fff':'#bcc4d4';
    context.fillText(short(node.name),p.x+label.x,p.y+label.y);
  }
  context.globalAlpha=1;
}

// React owns the elements, while layout frames move them directly.
export function Scene({model,hover,active,layout,camera,quiet,...actions}:Props){
  const root=useRef<HTMLDivElement>(null);
  const canvas=useRef<HTMLCanvasElement>(null);
  const {nodes,edges,dense}=model;
  const zones=zonesOf(model);
  const {bundled,bundles}=gather(nodes,edges,new Set(zones.map(zone=>zone.id)));
  // Tables keep live controls. Everything else in a dense scene is painted.
  const live=dense?nodes.filter(node=>node.mounted||node.key===hover||node.key===active||node.key===model.selected):nodes;
  const strokes=dense?edges.filter(edge=>edge.active||edge.source||edge.target):edges;
  const state=useRef<{paint:(settling?:boolean)=>void}>(undefined);
  const labels=useRef<Labels>({names:new Map(),edges:new Map()});
  useLayoutEffect(()=>{
    const world=root.current!;
    const byKey=new Map(nodes.map(node=>[node.key,node]));
    const elements=new Map([...world.querySelectorAll<HTMLElement>('.la-node')].map(el=>[el.dataset.placementKey!,el]));
    const tables=new Map([...world.querySelectorAll<HTMLElement>('.lr-mounted')].map(el=>[el.dataset.owner!,el]));
    const groups=new Map([...world.querySelectorAll<SVGGElement>('g[data-key]')].map(el=>[el.dataset.key!,el]));
    const mounted=new Set(live.map(node=>node.key));
    const areas=[...world.querySelectorAll<SVGGElement>('g[data-zone]')];
    const arcs=[...world.querySelectorAll<SVGPathElement>('path[data-bundle]')];
    let count=0;
    function paint(arranged=true){
      const {x,y,scale}=camera.view;
      world.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
      world.style.setProperty('--text',String(textScale(scale)));
      world.style.setProperty('--apart',String(apart(scale)));
      const titles:number[][]=[],k=textScale(scale),hulls=new Map<string,Point[]>();
      zones.forEach((zone,i)=>{
        const area=shape(zone,layout.points,k),group=areas[i];
        if(!group)return;
        group.style.display=area?'':'none';
        if(!area)return;
        hulls.set(zone.id,area.hull);
        group.querySelector('path')!.setAttribute('d',area.path);
        const text=group.querySelector('text')!;
        text.setAttribute('x',String(area.x));text.setAttribute('y',String(area.y));
        titles.push([area.x,area.y,measure(short(zone.name),12)*k/2+4,9*k]);
      });
      bundles.forEach((bundle,i)=>{
        const a=hulls.get(bundle.from),b=hulls.get(bundle.to),path=a&&b&&arc(a,b);
        arcs[i].setAttribute('d',path||'');
      });
      const lines=new Map<string,Line>();
      for(const edge of edges){
        const a=byKey.get(edge.from),b=byKey.get(edge.to);
        const line=a&&b&&segment(edge,a,b,layout.points);
        if(line)lines.set(edge.key,line);
      }
      if(arranged||count++%5===0)labels.current=arrange(model,layout,scale,lines,hover??active,titles);
      for(const [key,el] of elements){
        const p=layout.points.get(key),label=labels.current.names.get(key);
        if(!p)continue;
        el.style.left=p.x+'px';el.style.top=p.y+'px';
        const table=tables.get(key);
        if(table){table.style.left=p.x+'px';table.style.top=p.y+byKey.get(key)!.height/2+'px'}
        if(!label)continue;
        const caption=el.querySelector<HTMLElement>('.la-caption');
        if(caption){
          caption.style.transform='translate(-50%,-50%) translate('+label.x+'px,'+label.y+'px)';
          caption.style.visibility=label.shown?'':'hidden';
        }
      }
      for(const [key,group] of groups){
        const line=lines.get(key);
        group.style.display=line?'':'none';
        if(!line)continue;
        const stroke=group.querySelector('line')!;
        stroke.setAttribute('x1',String(line.from.x));stroke.setAttribute('y1',String(line.from.y));
        stroke.setAttribute('x2',String(line.to.x));stroke.setAttribute('y2',String(line.to.y));
        const text=group.querySelector('text'),label=labels.current.edges.get(key);
        if(text){
          text.style.display=label?.shown?'':'none';
          if(label?.shown){text.setAttribute('x',String(label.x));text.setAttribute('y',String(label.y))}
        }
      }
      if(canvas.current)draw(canvas.current,model,layout,camera,lines,labels.current,mounted,bundled,hover,()=>state.current?.paint());
    }
    state.current={paint};
    paint();
  });
  useEffect(()=>{
    const move=()=>state.current?.paint(layout.settled);
    const look=()=>state.current?.paint(true);
    const off=[layout.subscribe(move),camera.subscribe(look)];
    return ()=>off.forEach(stop=>stop());
  },[layout,camera]);
  return <>
    {dense&&<canvas ref={canvas} className="la-paint" aria-hidden="true"/>}
    <div ref={root} className="la-world" data-quiet={quiet||undefined} data-hover={hover!==undefined||undefined}>
      <svg className="la-edges" aria-hidden="true">
        <defs><marker id="edge-tip" orient="auto" refX="6" refY="3.7" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8">
          <path d="M7 3.7 L0 0 L1 3.7 L0 7.4 Z" fill="context-stroke"/></marker></defs>
        {zones.map(zone=><g key={'zone/'+zone.id} data-zone={zone.name} style={{'--tint':zone.color} as CSSProperties}>
          <path/><text>{short(zone.name)}</text></g>)}
        {bundles.map(bundle=><path key={'bundle/'+bundle.key} data-bundle={bundle.count} strokeWidth={bundleWidth(bundle.count)}/>)}
        {strokes.map(edge=><g key={edge.key} data-key={edge.key} data-edge-id={edge.id} data-family={edge.family}
          data-active={edge.active||undefined} data-muted={edge.muted||undefined} data-bundled={bundled.has(edge.key)||undefined}
          data-source-slot={edge.source?.slot} data-target-slot={edge.target?.slot}>
          <line markerEnd={edge.arrow?'url(#edge-tip)':undefined} stroke={edge.color}
            strokeWidth={edge.active?1+edge.weight*.12:.5+edge.weight*.08}/>
          {edge.label&&<text style={{fill:edge.active?edge.color:undefined}}>{short(edge.label)}</text>}
        </g>)}
      </svg>
      {live.map(node=><Node key={node.key} node={node} pressed={node.key===model.selected} lit={node.near} {...actions}/>)}
      {live.map(node=>node.mounted&&<div key={node.key} className="lr-mounted" data-owner={node.key}>{node.mounted}</div>)}
    </div>
  </>;
}
