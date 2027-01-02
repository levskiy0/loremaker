import {useHand} from './useHand';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type KeyboardEvent,type PointerEvent,type ReactNode} from 'react';
import {Maximize,Minus,Plus} from 'lucide-react';
import {TooltipButton} from './Overlays';
import {Button} from './Controls';
import {below,Camera,wheelCamera} from '../views/layout';
import {layered,type Spot} from './layered';
import {trace,wire} from './elbow';
import './diagram.css';

export type DiagramNode={id:string,width:number,height:number,label:string,content:ReactNode,tone?:string,color?:string,shape?:string,
  // Stands under the box, for a node that is only a picture.
  caption?:ReactNode,
  // Where arrows of a named row leave the box, measured from its middle.
  ports?:Record<string,number>};
export type DiagramEdge={id:string,from:string,to:string,label?:string,tone?:'active'|'error'|'quiet'|'way',port?:string,dashed?:boolean};
type Props={label:string,nodes:DiagramNode[],edges:DiagramEdge[],direction?:'right'|'down'|'auto',selected?:string,current?:string,
  onSelect?:(id?:string)=>void,onOpen?:(id:string)=>void,onConnect?:(from:string,to?:string)=>void,
  // A click of the right button. Dragging with it moves the sheet instead.
  onMenu?:(id:string|undefined,at:Spot)=>void,
  // Boxes can be moved by hand. They keep their places under this name.
  movable?:string,
  // Places that somebody else keeps. A box that was moved is reported there.
  spots?:Map<string,Spot>,onPlace?:(spots:Map<string,Spot>)=>void,
  // Plain lines from middle to middle: a constellation has no direction.
  straight?:boolean,foot?:number,onHover?:(id?:string)=>void,
  // Width that floating panels cover on the right, and tools on the left.
  aside?:number,lead?:number,children?:ReactNode,
  // Tools beside the sheet. They can put every box back into order.
  rail?:(arrange:()=>void)=>ReactNode};
const tied=(a:Spot,b:Spot)=>a.x===b.x&&a.y===b.y;
const places=new Map<string,Map<string,Spot>>(),none=new Map<string,Spot>();

const edgeOf=(node:DiagramNode,at:Spot,side:1|-1,direction:'right'|'down',port?:string):Spot=>direction==='right'?
  {x:at.x+side*node.width/2,y:at.y+(port?node.ports?.[port]??0:0)}:{x:at.x,y:at.y+side*node.height/2};

// Boxes and arrows with an automatic layout: schemas, flows, plans and trees.
export function Diagram({label,nodes,edges,direction:wanted='right',selected,current,onSelect,onOpen,onConnect,onMenu,movable,spots,onPlace,straight,foot=0,onHover,aside=0,lead:left=0,children,rail}:Props){
  const surface=useRef<HTMLDivElement>(null),world=useRef<HTMLDivElement>(null);
  const [camera]=useState(()=>new Camera());
  const [line,setLine,pulled]=useHand<{from:string,to:Spot}|undefined>(undefined);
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
  const key=JSON.stringify([direction,nodes.map(node=>[node.id,node.width,node.height]),edges.map(edge=>[edge.id,edge.from,edge.to,edge.label])]);
  const placed=useMemo(()=>layered(nodes,edges,direction),[key]);
  const [moved,setMoved,held]=useHand(()=>movable&&places.get(movable)||none);
  const arranged=JSON.stringify(spots&&[...spots]),loose=!!movable||!!onPlace;
  // A place that was saved comes back with the project. Until then the box
  // stays where the hand has left it.
  useLayoutEffect(()=>{if(spots)setMoved(none)},[arranged]);
  const points=useMemo(()=>new Map([...placed.points].map(([id,at])=>[id,moved.get(id)??spots?.get(id)??at])),[placed,moved,arranged]);
  function place(next:Map<string,Spot>){if(movable)places.set(movable,next);setMoved(next)}
  const byId=new Map(nodes.map(node=>[node.id,node]));
  const frame=useRef(''),chosen=useRef(selected);
  useLayoutEffect(()=>{
    const paint=()=>{
      const {x,y,scale}=camera.view;
      if(world.current)world.current.style.transform='translate('+x+'px,'+y+'px) scale('+scale+')';
      // Names under small pictures would run into each other from far away.
      surface.current?.toggleAttribute('data-far',scale<.72);
      surface.current?.style.setProperty('--near',String(1/Math.min(1,Math.max(.4,scale))));
      surface.current?.style.setProperty('--grid',24*scale+'px');
      surface.current?.style.setProperty('--grid-x',x+'px');surface.current?.style.setProperty('--grid-y',y+'px');
    };
    const off=camera.subscribe(paint);paint();
    return off;
  },[camera]);
  function bounds(){
    if(!spots&&!nodes.some(node=>moved.has(node.id)))return {x:0,y:0,width:placed.width,height:placed.height};
    const all=nodes.map(node=>({...points.get(node.id)!,rx:node.width/2,ry:node.height/2}));
    const x=Math.min(...all.map(at=>at.x-at.rx)),y=Math.min(...all.map(at=>at.y-at.ry));
    return {x,y,width:Math.max(...all.map(at=>at.x+at.rx))-x,height:Math.max(...all.map(at=>at.y+at.ry))-y};
  }
  function fit(area=bounds()){
    const box=surface.current;
    if(!box||!box.clientWidth)return;
    const small=box.clientWidth<736,inset={x:small?18:48,left:small?left&&58:Math.max(48,left),top:below(box,small?112:128),bottom:84+foot};
    const start=inset.left||inset.x,width=box.clientWidth-start-inset.x-(small?0:aside),height=box.clientHeight-inset.top-inset.bottom;
    // Text has to stay readable. A larger picture starts at its first layer.
    const scale=Math.max(straight?.38:small?.5:.62,Math.min(1,width/area.width,height/area.height));
    const over={x:area.width*scale>width,y:area.height*scale>height};
    camera.set({scale,touched:false,x:-box.clientWidth/2-area.x*scale+(over.x?start:start+(width-area.width*scale)/2),
      y:-box.clientHeight/2-area.y*scale+(over.y?inset.top:inset.top+(height-area.height*scale)/2)});
  }
  useLayoutEffect(()=>{if(!camera.view.touched)fit()},[key,aside,foot]);
  useEffect(()=>{
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(()=>{
      const box=surface.current;
      if(!box)return;
      const now=[innerWidth,innerHeight,Math.round(box.getBoundingClientRect().left)].join(' '),beside=frame.current===now;
      frame.current=now;
      // A panel opened on the right only covers a part of the sheet. The boxes
      // stay where they are, and only a covered chosen one comes into sight.
      camera.resize(box.clientWidth,box.clientHeight,beside);
      if(beside){if(chosen.current)reveal(chosen.current)}
      else if(!camera.view.touched)fit();
    });
    observer.observe(surface.current!);
    return ()=>observer.disconnect();
  },[key,aside,foot]);
  chosen.current=selected;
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
  type Grab={pointer:number,at:Spot,x:number,y:number,id?:string,box?:Spot,menu:boolean,before:Map<string,Spot>,to?:Spot};
  const pointers=useRef(new Map<number,Spot>()),grab=useRef<Grab>(undefined),dragged=useRef(false);
  function down(event:PointerEvent<HTMLDivElement>){
    const at=middle(event),target=event.target as Element;
    // A menu opened from a node stands elsewhere in the page, yet its presses arrive here too.
    if(!surface.current!.contains(target))return;
    dragged.current=pointers.current.size>0;
    pointers.current.set(event.pointerId,at);
    if(pointers.current.size>1){
      for(const id of pointers.current.keys())surface.current!.setPointerCapture?.(id);
      grab.current=undefined;
      return;
    }
    const menu=event.button===2||event.button===0&&event.ctrlKey,id=target.closest('.lg-node')?.querySelector<HTMLElement>('[data-node]')?.dataset.node;
    const box=loose&&id&&!menu&&event.button===0&&!hand?points.get(id):undefined;
    grab.current={pointer:event.pointerId,at,x:camera.view.x,y:camera.view.y,id,box,menu,before:moved};
  }
  function move(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.has(event.pointerId))return;
    const at=middle(event),old=pointers.current.get(event.pointerId)!;
    pointers.current.set(event.pointerId,at);
    if(pulled.current){setLine({...pulled.current,to:toWorld(at)});return}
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
      start.to={x:start.box.x+dx/camera.view.scale,y:start.box.y+dy/camera.view.scale};
      place(new Map(held.current).set(start.id!,start.to));
    }else camera.set({x:start.x+dx,y:start.y+dy,touched:true});
  }
  function up(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.delete(event.pointerId))return;
    const start=grab.current,line=pulled.current;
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
    else if(dragged.current){if(start.to&&!tied(start.box!,start.to))onPlace?.(new Map(points).set(start.id!,start.to));return}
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
  const lane=(edge:DiagramEdge)=>spots||moved.has(edge.from)||moved.has(edge.to)?undefined:placed.routes.get(edge.id);
  const wires=wire(edges.flatMap(edge=>{
    const a=byId.get(edge.from),b=byId.get(edge.to),p=points.get(edge.from),q=points.get(edge.to);
    if(!a||!b||!p||!q||a===b)return [];
    const around=direction==='right'?Math.max(p.y+a.height/2,q.y+b.height/2):Math.max(p.x+a.width/2,q.x+b.width/2);
    return [{id:edge.id,start:edgeOf(a,p,1,direction,edge.port),end:edgeOf(b,q,-1,direction),lane:lane(edge),around:around+18,label:!!edge.label}];
  }),direction);
  const lead=hover??selected??current;
  const scale=useSyncExternalStore(camera.subscribe,()=>Math.round(camera.view.scale*100));
  return <section className="lg-diagram" aria-label={label}>
    <div className="lg-surface" data-way={direction} ref={surface} data-connecting={!!line||undefined} data-movable={loose&&!hand||undefined} onContextMenu={event=>event.preventDefault()} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="lg-world" ref={world}>
        <svg aria-hidden="true" className="lg-lines"><defs>
          {['','active','error','quiet'].map(tone=><marker key={tone} id={'lg-tip-'+tone} viewBox="0 0 10 10" refX="0" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto">
            <path d="M.6 1.2 8.2 5 .6 8.8Z" className="lg-tip" data-tone={tone||undefined}/></marker>)}</defs>
          {edges.map(edge=>{
            const a=byId.get(edge.from),b=byId.get(edge.to),p=points.get(edge.from),q=points.get(edge.to);
            if(!a||!b||!p||!q)return null;
            const tone=edge.tone==='error'?'error':edge.tone==='active'||lead===edge.from||lead===edge.to?'active':'';
            const own=wires.get(edge.id),d=straight?'M'+p.x+' '+p.y+'L'+q.x+' '+q.y:own?trace(own.points):'M'+(p.x+a.width/2)+' '+(p.y-8)+' c 46 -14 46 34 10 22';
            return <path key={edge.id} d={d} className="lg-line" data-tone={tone||edge.tone} strokeDasharray={edge.dashed?'5 5':undefined} markerEnd={straight?undefined:'url(#lg-tip-'+(tone||(edge.tone==='quiet'?'quiet':''))+')'}/>;
          })}
          {line&&<path className="lg-line" data-tone="active" d={'M'+(points.get(line.from)!.x+byId.get(line.from)!.width/2)+' '+points.get(line.from)!.y+' L'+line.to.x+' '+line.to.y}/>}
        </svg>
        {edges.map(edge=>{
          const p=points.get(edge.from),q=points.get(edge.to);
          const at=edge.label&&(straight?p&&q&&{x:(p.x+q.x)/2,y:(p.y+q.y)/2}:wires.get(edge.id)?.label);
          if(!at)return null;
          return <span key={edge.id} className="lg-label" data-tone={edge.tone==='way'?'active':edge.tone??(lead===edge.from||lead===edge.to?'active':undefined)}
            style={{left:at.x,top:at.y}}>{edge.label}</span>;
        })}
        {nodes.map(node=>{
          const at=points.get(node.id)!;
          return <div key={node.id} className="lg-node" data-tone={node.tone} data-shape={node.shape} data-selected={selected===node.id||undefined}
            data-current={current===node.id||undefined} style={{left:at.x-node.width/2,top:at.y-node.height/2,width:node.width,height:node.height,...node.color?{'--tint':node.color}:{}} as React.CSSProperties}
            onPointerEnter={event=>{setHover(node.id);if(event.pointerType!=='touch')onHover?.(node.id)}} onPointerLeave={()=>{setHover(undefined);onHover?.()}}>
            <button type="button" className="lg-box" data-node={node.id} aria-label={node.label} aria-pressed={selected===node.id} aria-current={current===node.id?'step':undefined}
              onClick={()=>{if(!dragged.current)onSelect?.(node.id);dragged.current=false}} onDoubleClick={()=>onOpen?.(node.id)} onKeyDown={event=>keys(event,node.id)}
              onFocus={event=>{if(event.currentTarget.matches(':focus-visible')){reveal(node.id);onHover?.(node.id)}}}>{node.content}</button>
            {node.caption&&<span className="lg-caption" aria-hidden="true">{node.caption}</span>}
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
    {rail?.(()=>{place(none);fit({x:0,y:0,width:placed.width,height:placed.height})})}
    {children}
    <div className="la-zoom">
      <TooltipButton label="Zoom out" onClick={()=>camera.zoom(camera.view.scale-.15)}><Minus size={15}/></TooltipButton>
      <Button title="Actual size" onClick={()=>camera.zoom(1)}>{scale}%</Button>
      <TooltipButton label="Zoom in" onClick={()=>camera.zoom(camera.view.scale+.15)}><Plus size={15}/></TooltipButton>
      <i/>
      <TooltipButton label="Fit to screen" onClick={()=>fit()}><Maximize size={15}/></TooltipButton>
    </div>
  </section>;
}
