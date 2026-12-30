import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {Maximize,Minus,Plus} from 'lucide-react';
import {TooltipButton} from './Overlays';
import {Button} from './Controls';
import {below,Camera,wheelCamera} from '../views/layout';
import {gap,layered,type Spot} from './layered';
import './diagram.css';

export type DiagramNode={id:string,width:number,height:number,label:string,content:ReactNode,tone?:string,color?:string,shape?:string,
  // Where arrows of a named row leave the box, measured from its middle.
  ports?:Record<string,number>};
export type DiagramEdge={id:string,from:string,to:string,label?:string,tone?:'active'|'error'|'quiet',port?:string,dashed?:boolean};
type Props={label:string,nodes:DiagramNode[],edges:DiagramEdge[],direction?:'right'|'down'|'auto',selected?:string,current?:string,
  onSelect?:(id?:string)=>void,onOpen?:(id:string)=>void,onConnect?:(from:string,to?:string)=>void,
  // A click of the right button. Dragging with it moves the sheet instead.
  onMenu?:(id:string|undefined,at:Spot)=>void,
  // Boxes can be moved by hand. They keep their places under this name.
  movable?:string,
  // Width that floating panels cover on the right, and tools on the left.
  aside?:number,lead?:number,children?:ReactNode};
const places=new Map<string,Map<string,Spot>>(),none=new Map<string,Spot>();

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
export function Diagram({label,nodes,edges,direction:wanted='right',selected,current,onSelect,onOpen,onConnect,onMenu,movable,aside=0,lead:left=0,children}:Props){
  const surface=useRef<HTMLDivElement>(null),world=useRef<HTMLDivElement>(null);
  const [camera]=useState(()=>new Camera());
  const [line,setLine]=useState<{from:string,to:Spot}>();
  const [hover,setHover]=useState<string>();
  const [room,measure]=useState<{width:number,height:number}>();
  useLayoutEffect(()=>{const box=surface.current;if(box?.clientWidth)measure({width:box.clientWidth-96-aside-left,height:box.clientHeight-212})},[]);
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
  const [moved,setMoved]=useState(()=>movable&&places.get(movable)||none);
  const points=useMemo(()=>new Map([...placed.points].map(([id,at])=>[id,moved.get(id)??at])),[placed,moved]);
  function place(next:Map<string,Spot>){if(movable)places.set(movable,next);setMoved(next)}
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
  function bounds(){
    if(!nodes.some(node=>moved.has(node.id)))return {x:0,y:0,width:placed.width,height:placed.height};
    const all=nodes.map(node=>({...points.get(node.id)!,rx:node.width/2,ry:node.height/2}));
    const x=Math.min(...all.map(at=>at.x-at.rx)),y=Math.min(...all.map(at=>at.y-at.ry));
    return {x,y,width:Math.max(...all.map(at=>at.x+at.rx))-x,height:Math.max(...all.map(at=>at.y+at.ry))-y};
  }
  function fit(area=bounds()){
    const box=surface.current;
    if(!box||!box.clientWidth)return;
    const small=box.clientWidth<736,inset={x:small?18:48,left:small?left&&58:Math.max(48,left),top:below(box,small?112:128),bottom:84};
    const start=inset.left||inset.x,width=box.clientWidth-start-inset.x-(small?0:aside),height=box.clientHeight-inset.top-inset.bottom;
    // Text has to stay readable. A larger picture starts at its first layer.
    const scale=Math.max(small?.5:.62,Math.min(1,width/area.width,height/area.height));
    const over={x:area.width*scale>width,y:area.height*scale>height};
    camera.set({scale,touched:false,x:-box.clientWidth/2-area.x*scale+(over.x?start:start+(width-area.width*scale)/2),
      y:-box.clientHeight/2-area.y*scale+(over.y?inset.top:inset.top+(height-area.height*scale)/2)});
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
    const at=points.get(id),node=byId.get(id),box=surface.current;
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
    const wheel=(event:WheelEvent)=>wheelCamera(camera,event,middle(event));
    box.addEventListener('wheel',wheel,{passive:false});
    return ()=>box.removeEventListener('wheel',wheel);
  },[camera]);
  const [hand,setHand]=useState(false);
  useEffect(()=>{
    const release=()=>setHand(false);
    function key(event:globalThis.KeyboardEvent){
      if(event.code!=='Space'||event.type==='keydown'&&(event.target as Element).closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),dialog,.lk-menu,button:focus-visible'))return;
      if(event.type==='keydown')event.preventDefault();
      setHand(event.type==='keydown');
    }
    window.addEventListener('keydown',key);window.addEventListener('keyup',key);window.addEventListener('blur',release);
    return ()=>{window.removeEventListener('keydown',key);window.removeEventListener('keyup',key);window.removeEventListener('blur',release)};
  },[]);
  // The same hands as on the graph: the right or the middle button and an
  // empty place move the sheet, the left button moves a box.
  type Grab={pointer:number,at:Spot,x:number,y:number,id?:string,box?:Spot,menu:boolean,before:Map<string,Spot>};
  const pointers=useRef(new Map<number,Spot>()),grab=useRef<Grab>(undefined),dragged=useRef(false);
  function down(event:PointerEvent<HTMLDivElement>){
    const at=middle(event),target=event.target as Element;
    dragged.current=pointers.current.size>0;
    pointers.current.set(event.pointerId,at);
    if(pointers.current.size>1){
      for(const id of pointers.current.keys())surface.current!.setPointerCapture?.(id);
      grab.current=undefined;
      return;
    }
    const menu=event.button===2||event.button===0&&event.ctrlKey,id=target.closest('.lg-node')?.querySelector<HTMLElement>('[data-node]')?.dataset.node;
    const box=movable&&id&&!menu&&event.button===0&&!hand?points.get(id):undefined;
    grab.current={pointer:event.pointerId,at,x:camera.view.x,y:camera.view.y,id,box,menu,before:moved};
  }
  function move(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.has(event.pointerId))return;
    const at=middle(event),old=pointers.current.get(event.pointerId)!;
    pointers.current.set(event.pointerId,at);
    if(line){setLine({...line,to:toWorld(at)});return}
    if(pointers.current.size===2){
      const other=[...pointers.current].find(([id])=>id!==event.pointerId)![1];
      const before=Math.hypot(old.x-other.x,old.y-other.y),after=Math.hypot(at.x-other.x,at.y-other.y);
      if(before)camera.zoom(camera.view.scale*after/before,{x:(at.x+other.x)/2,y:(at.y+other.y)/2});
      return;
    }
    const start=grab.current;
    if(!start||start.pointer!==event.pointerId)return;
    // The button was let go outside the window.
    if(!event.buttons){pointers.current.delete(event.pointerId);grab.current=undefined;return}
    const dx=at.x-start.at.x,dy=at.y-start.at.y;
    if(!dragged.current){
      if(Math.hypot(dx,dy)<5)return;
      dragged.current=true;
      surface.current!.setPointerCapture?.(event.pointerId);
    }
    if(start.box){
      if(!camera.view.touched)camera.set({touched:true});
      place(new Map(moved).set(start.id!,{x:start.box.x+dx/camera.view.scale,y:start.box.y+dy/camera.view.scale}));
    }else camera.set({x:start.x+dx,y:start.y+dy,touched:true});
  }
  function up(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.delete(event.pointerId))return;
    const start=grab.current;
    grab.current=undefined;
    if(line){
      const at=toWorld(middle(event));
      const target=nodes.find(node=>{
        const p=points.get(node.id)!;
        return Math.abs(p.x-at.x)<=node.width/2+8&&Math.abs(p.y-at.y)<=node.height/2+8;
      });
      setLine(undefined);
      if(target?.id!==line.from)onConnect?.(line.from,target?.id);
    }else if(!start||start.pointer!==event.pointerId)return;
    else if(event.type==='pointercancel'){if(start.box&&dragged.current)place(start.before)}
    else if(dragged.current)return;
    else if(start.menu)onMenu?.(start.id,{x:event.clientX,y:event.clientY});
    else if(!start.id&&event.button===0)onSelect?.();
  }
  function keys(event:KeyboardEvent<HTMLElement>,id:string){
    if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey){
      event.preventDefault();
      const box=event.currentTarget.getBoundingClientRect();
      onMenu?.(id,{x:box.left+box.width/2,y:box.top+box.height/2});
      return;
    }
    const vector={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[event.key];
    if(event.key==='Enter'&&onOpen&&selected===id){event.preventDefault();onOpen(id);return}
    if(!vector)return;
    event.preventDefault();
    const from=points.get(id)!;
    let best:string|undefined,least=Infinity;
    for(const [other,at] of points){
      const dx=at.x-from.x,dy=at.y-from.y,ahead=dx*vector[0]+dy*vector[1],aside=Math.abs(dx*vector[1])+Math.abs(dy*vector[0]);
      if(other!==id&&ahead>1&&ahead+aside*2<least){least=ahead+aside*2;best=other}
    }
    if(best){surface.current!.querySelector<HTMLElement>('[data-node="'+CSS.escape(best)+'"]')?.focus({preventScroll:true});reveal(best)}
  }
  // The reserved lanes lead nowhere once a box has left its place.
  const lane=(edge:DiagramEdge)=>moved.has(edge.from)||moved.has(edge.to)?[]:placed.routes.get(edge.id)??[];
  const lead=hover??selected??current;
  const scale=useSyncExternalStore(camera.subscribe,()=>Math.round(camera.view.scale*100));
  return <section className="lg-diagram" aria-label={label}>
    <div className="lg-surface" data-way={direction} ref={surface} data-connecting={!!line||undefined} data-movable={movable&&!hand||undefined} onContextMenu={event=>event.preventDefault()} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="lg-world" ref={world}>
        <svg aria-hidden="true" className="lg-lines"><defs>
          {['','active','error'].map(tone=><marker key={tone} id={'lg-tip-'+tone} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
            <path d="M1 1 7 4 1 7" className="lg-tip" data-tone={tone||undefined}/></marker>)}</defs>
          {edges.map(edge=>{
            const a=byId.get(edge.from),b=byId.get(edge.to),p=points.get(edge.from),q=points.get(edge.to);
            if(!a||!b||!p||!q)return null;
            const tone=edge.tone==='error'?'error':edge.tone==='active'||lead===edge.from||lead===edge.to?'active':'';
            const start=edgeOf(a,p,1,direction,edge.port),end=edgeOf(b,q,-1,direction);
            const d=a===b?'M'+(p.x+a.width/2)+' '+(p.y-8)+' c 46 -14 46 34 0 22':route([start,...lane(edge),end],direction);
            return <path key={edge.id} d={d} className="lg-line" data-tone={tone||edge.tone} strokeDasharray={edge.dashed?'5 5':undefined} markerEnd={'url(#lg-tip-'+tone+')'}/>;
          })}
          {line&&<path className="lg-line" data-tone="active" d={'M'+(points.get(line.from)!.x+byId.get(line.from)!.width/2)+' '+points.get(line.from)!.y+' L'+line.to.x+' '+line.to.y}/>}
        </svg>
        {edges.map(edge=>{
          if(!edge.label)return null;
          const a=byId.get(edge.from),b=byId.get(edge.to),p=points.get(edge.from),q=points.get(edge.to);
          if(!a||!b||!p||!q)return null;
          const lanes=lane(edge),start=edgeOf(a,p,1,direction,edge.port),end=lanes[0]??edgeOf(b,q,-1,direction);
          // Going down, branches start side by side, so each stands lower than the last.
          const beside=direction==='down'?edges.filter(item=>item.from===edge.from&&item.label):[];
          const at=labelAt(start,end,beside.length>1?(beside.indexOf(edge)%4+.5)/Math.min(4,beside.length):.5,direction);
          return <span key={edge.id} className="lg-label" data-tone={edge.tone??(lead===edge.from||lead===edge.to?'active':undefined)}
            style={{left:at.x,top:at.y}}>{edge.label}</span>;
        })}
        {nodes.map(node=>{
          const at=points.get(node.id)!;
          return <div key={node.id} className="lg-node" data-tone={node.tone} data-shape={node.shape} data-selected={selected===node.id||undefined}
            data-current={current===node.id||undefined} style={{left:at.x-node.width/2,top:at.y-node.height/2,width:node.width,height:node.height,...node.color?{'--tint':node.color}:{}} as React.CSSProperties}
            onPointerEnter={()=>setHover(node.id)} onPointerLeave={()=>setHover(undefined)}>
            <button type="button" className="lg-box" data-node={node.id} aria-label={node.label} aria-pressed={selected===node.id} aria-current={current===node.id?'step':undefined}
              onClick={()=>{if(!dragged.current)onSelect?.(node.id);dragged.current=false}} onDoubleClick={()=>onOpen?.(node.id)} onKeyDown={event=>keys(event,node.id)}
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
      <TooltipButton label={movable?'Reset layout':'Fit to screen'} onClick={()=>{if(moved.size)place(none);fit({x:0,y:0,width:placed.width,height:placed.height})}}><Maximize size={15}/></TooltipButton>
    </div>
  </section>;
}
