import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {Maximize,Minus,Plus} from 'lucide-react';
import {TooltipButton} from './Overlays';
import {Button} from './Controls';
import {below,Camera} from '../views/layout';
import {gap,layered,type Spot} from './layered';
import './diagram.css';

export type DiagramNode={id:string,width:number,height:number,label:string,content:ReactNode,tone?:string,color?:string,shape?:string,
  // Where arrows of a named row leave the box, measured from its middle.
  ports?:Record<string,number>};
export type DiagramEdge={id:string,from:string,to:string,label?:string,tone?:'active'|'error'|'quiet',port?:string,dashed?:boolean};
type Props={label:string,nodes:DiagramNode[],edges:DiagramEdge[],direction?:'right'|'down'|'auto',selected?:string,current?:string,
  onSelect?:(id?:string)=>void,onOpen?:(id:string)=>void,onConnect?:(from:string,to?:string)=>void,
  // Width on the right that a floating panel covers.
  aside?:number,children?:ReactNode};

const edgeOf=(node:DiagramNode,at:Spot,side:1|-1,direction:'right'|'down',port?:string):Spot=>direction==='right'?
  {x:at.x+side*node.width/2,y:at.y+(port?node.ports?.[port]??0:0)}:{x:at.x,y:at.y+side*node.height/2};

// A smooth line through the lanes that the layout reserved for it.
export function route(points:Spot[],direction:'right'|'down'):string{
  const [first,...rest]=points;
  let path='M'+first.x.toFixed(1)+' '+first.y.toFixed(1),last=first;
  for(const point of rest){
    const forward=direction==='right'?point.x-last.x:point.y-last.y;
    const bend=forward>0?Math.max(18,forward/2):Math.max(46,Math.abs(forward)/3);
    const [a,b]=direction==='right'?[{x:last.x+bend,y:last.y},{x:point.x-bend,y:point.y}]:[{x:last.x,y:last.y+bend},{x:point.x,y:point.y-bend}];
    path+=' C'+[a.x,a.y,b.x,b.y,point.x,point.y].map(value=>value.toFixed(1)).join(' ');
    last=point;
  }
  return path;
}

// The place of a label on its line, at a share of the free strip after the box.
// Past that strip other boxes begin, and they would cover the text.
export function labelAt(start:Spot,end:Spot,share:number,direction:'right'|'down'):Spot{
  const turn=(at:Spot)=>direction==='right'?at:{x:at.y,y:at.x},a=turn(start),b=turn(end),length=b.x-a.x;
  if(length<=0)return {x:(start.x+end.x)/2,y:(start.y+end.y)/2};
  const wanted=Math.min(length,gap.layer)*share;
  let low=0,high=1;
  for(let step=0;step<20;step++){
    const t=(low+high)/2;
    if(length*(1.5*t-1.5*t*t+t*t*t)<wanted)low=t;else high=t;
  }
  return turn({x:a.x+wanted,y:a.y+(b.y-a.y)*(3*low*low-2*low**3)});
}

// Boxes and arrows with an automatic layout: schemas, flows, plans and trees.
export function Diagram({label,nodes,edges,direction:wanted='right',selected,current,onSelect,onOpen,onConnect,aside=0,children}:Props){
  const surface=useRef<HTMLDivElement>(null),world=useRef<HTMLDivElement>(null);
  const [camera]=useState(()=>new Camera());
  const [line,setLine]=useState<{from:string,to:Spot}>();
  const [hover,setHover]=useState<string>();
  const [room,measure]=useState<{width:number,height:number}>();
  useLayoutEffect(()=>{const box=surface.current;if(box?.clientWidth)measure({width:box.clientWidth-96-aside,height:box.clientHeight-212})},[]);
  // The way that shows more of the picture at a readable size. It is chosen
  // once, so adding a step never turns the whole drawing around.
  const settled=useRef<'right'|'down'>(undefined);
  if(wanted==='auto'&&!settled.current&&room&&nodes.length){
    const size=(way:'right'|'down')=>{const {width,height}=layered(nodes,edges,way);return Math.min(1,room.width/width,room.height/height)};
    const across=size('right');
    settled.current=across>=.85||across>=size('down')?'right':'down';
  }
  const direction=wanted==='auto'?settled.current??'right':wanted;
  const key=JSON.stringify([direction,nodes.map(node=>[node.id,node.width,node.height]),edges.map(edge=>[edge.id,edge.from,edge.to])]);
  const placed=useMemo(()=>layered(nodes,edges,direction),[key]);
  const byId=new Map(nodes.map(node=>[node.id,node]));
  useLayoutEffect(()=>{
    const paint=()=>{
      const {x,y,scale}=camera.view;
      if(world.current)world.current.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
      surface.current?.style.setProperty('--grid',24*scale+'px');
      surface.current?.style.setProperty('--grid-x',x+'px');surface.current?.style.setProperty('--grid-y',y+'px');
    };
    const off=camera.subscribe(paint);paint();
    return off;
  },[camera]);
  function fit(){
    const box=surface.current;
    if(!box||!box.clientWidth)return;
    const small=box.clientWidth<736,inset={x:small?18:48,top:below(box,small?112:128),bottom:84};
    const width=box.clientWidth-inset.x*2-(small?0:aside),height=box.clientHeight-inset.top-inset.bottom;
    // Text has to stay readable. A larger picture starts at its first layer.
    const scale=Math.max(small?.5:.62,Math.min(1,width/placed.width,height/placed.height));
    const over={x:placed.width*scale>width,y:placed.height*scale>height};
    camera.set({scale,touched:false,x:-box.clientWidth/2+(over.x?inset.x:inset.x+(width-placed.width*scale)/2),
      y:-box.clientHeight/2+(over.y?inset.top:inset.top+(height-placed.height*scale)/2)});
  }
  useLayoutEffect(()=>{if(!camera.view.touched)fit()},[key,aside]);
  useEffect(()=>{
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(()=>{
      const box=surface.current;
      if(!box)return;
      camera.resize(box.clientWidth,box.clientHeight);
      if(!camera.view.touched)fit();
    });
    observer.observe(surface.current!);
    return ()=>observer.disconnect();
  },[key,aside]);
  // A step reached by the keyboard, or by a run, never stays out of sight.
  function reveal(id:string){
    const at=placed.points.get(id),node=byId.get(id),box=surface.current;
    if(!at||!node||!box)return;
    const {x,y,scale}=camera.view,w=box.clientWidth/2,h=box.clientHeight/2,right=w-(box.clientWidth<736?0:aside);
    const px=at.x*scale+x,py=at.y*scale+y,rx=node.width*scale/2+24,ry=node.height*scale/2;
    const dx=px-rx<-w?-w-px+rx:px+rx>right?right-px-rx:0,dy=py-ry<-h+110?-h+110-py+ry:py+ry>h-70?h-70-py-ry:0;
    if(dx||dy)camera.set({x:x+dx,y:y+dy,touched:true});
  }
  useEffect(()=>{if(current)reveal(current)},[current,placed]);
  useEffect(()=>{if(selected&&camera.view.touched)reveal(selected)},[selected,placed,aside]);
  const middle=(event:{clientX:number,clientY:number})=>{
    const box=surface.current!.getBoundingClientRect();
    return {x:event.clientX-box.left-box.width/2,y:event.clientY-box.top-box.height/2};
  };
  const toWorld=(at:Spot)=>{const {x,y,scale}=camera.view;return {x:(at.x-x)/scale,y:(at.y-y)/scale}};
  useEffect(()=>{
    const box=surface.current!;
    function wheel(event:WheelEvent){
      event.preventDefault();
      if(event.ctrlKey||event.metaKey)camera.zoom(camera.view.scale*Math.exp(-event.deltaY*(event.ctrlKey?.01:.002)),middle(event));
      else camera.set({x:camera.view.x-(event.shiftKey?event.deltaY:event.deltaX),y:camera.view.y-(event.shiftKey?0:event.deltaY),touched:true});
    }
    box.addEventListener('wheel',wheel,{passive:false});
    return ()=>box.removeEventListener('wheel',wheel);
  },[camera]);
  const pointers=useRef(new Map<number,Spot>()),pan=useRef<{at:Spot,x:number,y:number,moved:boolean}>(undefined);
  function down(event:PointerEvent<HTMLDivElement>){
    if((event.target as Element).closest('button,.lg-node,input')&&!(event.target as Element).closest('[data-connect]'))return;
    pointers.current.set(event.pointerId,middle(event));
    surface.current!.setPointerCapture?.(event.pointerId);
    pan.current={at:middle(event),x:camera.view.x,y:camera.view.y,moved:false};
  }
  function move(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.has(event.pointerId))return;
    const at=middle(event),old=pointers.current.get(event.pointerId)!;
    if(line){pointers.current.set(event.pointerId,at);setLine({...line,to:toWorld(at)});return}
    if(pointers.current.size===2){
      const other=[...pointers.current].find(([id])=>id!==event.pointerId)![1];
      const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(at.x-other.x,at.y-other.y);
      if(before)camera.zoom(camera.view.scale*after/before,{x:(at.x+other.x)/2,y:(at.y+other.y)/2});
      pointers.current.set(event.pointerId,at);
      return;
    }
    pointers.current.set(event.pointerId,at);
    const start=pan.current;
    if(!start||!start.moved&&Math.hypot(at.x-start.at.x,at.y-start.at.y)<4)return;
    start.moved=true;
    camera.set({x:start.x+at.x-start.at.x,y:start.y+at.y-start.at.y,touched:true});
  }
  function up(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.delete(event.pointerId))return;
    if(line){
      const at=toWorld(middle(event));
      const target=nodes.find(node=>{
        const p=placed.points.get(node.id)!;
        return Math.abs(p.x-at.x)<=node.width/2+8&&Math.abs(p.y-at.y)<=node.height/2+8;
      });
      setLine(undefined);
      if(target?.id!==line.from)onConnect?.(line.from,target?.id);
    }else if(!pan.current?.moved&&event.type==='pointerup')onSelect?.();
    pan.current=undefined;
  }
  function keys(event:KeyboardEvent<HTMLElement>,id:string){
    const vector={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[event.key];
    if(event.key==='Enter'&&onOpen&&selected===id){event.preventDefault();onOpen(id);return}
    if(!vector)return;
    event.preventDefault();
    const from=placed.points.get(id)!;
    let best:string|undefined,least=Infinity;
    for(const [other,at] of placed.points){
      const dx=at.x-from.x,dy=at.y-from.y,ahead=dx*vector[0]+dy*vector[1],aside=Math.abs(dx*vector[1])+Math.abs(dy*vector[0]);
      if(other!==id&&ahead>1&&ahead+aside*2<least){least=ahead+aside*2;best=other}
    }
    if(best){surface.current!.querySelector<HTMLElement>('[data-node="'+CSS.escape(best)+'"]')?.focus({preventScroll:true});reveal(best)}
  }
  const lead=hover??selected??current;
  const scale=useSyncExternalStore(camera.subscribe,()=>Math.round(camera.view.scale*100));
  return <section className="lg-diagram" aria-label={label}>
    <div className="lg-surface" data-way={direction} ref={surface} data-connecting={!!line||undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="lg-world" ref={world}>
        <svg aria-hidden="true" className="lg-lines"><defs>
          {['','active','error'].map(tone=><marker key={tone} id={'lg-tip-'+tone} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M1 1 7 4 1 7" className="lg-tip" data-tone={tone||undefined}/></marker>)}</defs>
          {edges.map(edge=>{
            const a=byId.get(edge.from),b=byId.get(edge.to),p=placed.points.get(edge.from),q=placed.points.get(edge.to);
            if(!a||!b||!p||!q)return null;
            const tone=edge.tone==='error'?'error':edge.tone==='active'||lead===edge.from||lead===edge.to?'active':'';
            const start=edgeOf(a,p,1,direction,edge.port),end=edgeOf(b,q,-1,direction);
            const d=a===b?'M'+(p.x+a.width/2)+' '+(p.y-8)+' c 46 -14 46 34 0 22':route([start,...placed.routes.get(edge.id)??[],end],direction);
            return <path key={edge.id} d={d} className="lg-line" data-tone={tone||edge.tone} strokeDasharray={edge.dashed?'5 5':undefined} markerEnd={'url(#lg-tip-'+tone+')'}/>;
          })}
          {line&&<path className="lg-line" data-tone="active" d={'M'+(placed.points.get(line.from)!.x+byId.get(line.from)!.width/2)+' '+placed.points.get(line.from)!.y+' L'+line.to.x+' '+line.to.y}/>}
        </svg>
        {edges.map(edge=>{
          if(!edge.label)return null;
          const a=byId.get(edge.from),b=byId.get(edge.to),p=placed.points.get(edge.from),q=placed.points.get(edge.to);
          if(!a||!b||!p||!q)return null;
          const lane=placed.routes.get(edge.id)??[],start=edgeOf(a,p,1,direction,edge.port),end=lane[0]??edgeOf(b,q,-1,direction);
          // Going down, branches start side by side, so each stands lower than the last.
          const beside=direction==='down'?edges.filter(item=>item.from===edge.from&&item.label):[];
          const at=labelAt(start,end,beside.length>1?(beside.indexOf(edge)%4+.5)/Math.min(4,beside.length):.5,direction);
          return <span key={edge.id} className="lg-label" data-tone={edge.tone??(lead===edge.from||lead===edge.to?'active':undefined)}
            style={{left:at.x,top:at.y}}>{edge.label}</span>;
        })}
        {nodes.map(node=>{
          const at=placed.points.get(node.id)!;
          return <div key={node.id} className="lg-node" data-tone={node.tone} data-shape={node.shape} data-selected={selected===node.id||undefined}
            data-current={current===node.id||undefined} style={{left:at.x-node.width/2,top:at.y-node.height/2,width:node.width,height:node.height,...node.color?{'--tint':node.color}:{}} as React.CSSProperties}
            onPointerEnter={()=>setHover(node.id)} onPointerLeave={()=>setHover(undefined)}>
            <button type="button" className="lg-box" data-node={node.id} aria-label={node.label} aria-pressed={selected===node.id} aria-current={current===node.id?'step':undefined}
              onClick={()=>onSelect?.(node.id)} onDoubleClick={()=>onOpen?.(node.id)} onKeyDown={event=>keys(event,node.id)}
              onFocus={event=>{if(event.currentTarget.matches(':focus-visible'))reveal(node.id)}}>{node.content}</button>
            {onConnect&&<span data-connect className="lg-port" title="Drag to connect" onPointerDown={event=>{
              event.preventDefault();event.stopPropagation();
              pointers.current.set(event.pointerId,middle(event));
              surface.current!.setPointerCapture?.(event.pointerId);
              setLine({from:node.id,to:toWorld(middle(event))});
            }}/>}
          </div>;
        })}
      </div>
    </div>
    {children}
    <div className="la-zoom">
      <TooltipButton label="Zoom out" onClick={()=>camera.zoom(camera.view.scale-.15)}><Minus size={15}/></TooltipButton>
      <Button title="Actual size" onClick={()=>camera.zoom(1)}>{scale}%</Button>
      <TooltipButton label="Zoom in" onClick={()=>camera.zoom(camera.view.scale+.15)}><Plus size={15}/></TooltipButton>
      <i/>
      <TooltipButton label="Fit to screen" onClick={fit}><Maximize size={15}/></TooltipButton>
    </div>
  </section>;
}
