import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode,type PointerEvent} from 'react';
import {contains,Scene,type Model,type SceneNode} from './Scene';
import {below,nudge,wheelCamera,type Camera,type Layout,type View} from './layout';
import type {Point} from '../entities/data';

export type Menu={node?:SceneNode,point?:Point,trigger:HTMLElement,x:number,y:number};
type Gesture={kind:'pan'|'node'|'connect'|'pinch',pointer:number,at:Point,view:View,node?:SceneNode,origin?:Point,
  moved:boolean,menu:boolean,distance?:number,middle?:Point};
type Props={
  model:Model,layout:Layout,camera:Camera,connecting:boolean,still:boolean,manual:boolean,
  onPeek:(key?:string)=>void,onSelect:(node?:SceneNode)=>void,onOpen:(node:SceneNode)=>void,onMenu:(menu:Menu)=>void,
  onMove:(key:string,point:Point)=>void,onConnect:(from:SceneNode,to?:SceneNode)=>void,children?:ReactNode
};
const typing=(target:EventTarget|null)=>target instanceof HTMLElement&&
  !!target.closest('input,textarea,select,[contenteditable]:not([contenteditable=false]),dialog');

export function Network({model,layout,camera,connecting,still,manual,onPeek,onSelect,onOpen,onMenu,onMove,onConnect,children}:Props){
  const surface=useRef<HTMLDivElement>(null);
  const [hover,setHover]=useState<string>();
  const [active,setActive]=useState<string>();
  const [line,setLine]=useState<{from:string,to:Point}>();
  const [space,setSpace]=useState(false);
  const gesture=useRef<Gesture>(undefined);
  const pointers=useRef(new Map<number,Point>());
  const press=useRef(0);
  const moved=useRef(false);
  const ready=useSyncExternalStore(layout.subscribe,()=>layout.ready);
  useEffect(()=>onPeek(hover??active),[hover,active]);
  const nodes=useRef(model);
  nodes.current=model;

  const middle=(event:{clientX:number,clientY:number})=>{
    const box=surface.current!.getBoundingClientRect();
    return {x:event.clientX-box.left-box.width/2,y:event.clientY-box.top-box.height/2};
  };
  const toWorld=(at:Point)=>{const {x,y,scale}=camera.view;return {x:(at.x-x)/scale,y:(at.y-y)/scale}};
  function hit(event:{clientX:number,clientY:number},slack=0){
    const point=toWorld(middle(event));
    return [...nodes.current.nodes].reverse().find(node=>{
      const center=layout.points.get(node.key);
      return center&&contains(node,center,point,slack/camera.view.scale);
    });
  }

  // Ease to another place. Anything else that moves the camera takes over.
  const glide=useRef(0);
  function show(to:Point){
    cancelAnimationFrame(glide.current);
    if(still){camera.set({...to,touched:true});return}
    let mine=camera.view;
    const step=()=>{
      if(camera.view!==mine||gesture.current)return;
      const {x,y}=mine,near=Math.hypot(to.x-x,to.y-y)<.6;
      camera.set({...near?to:{x:x+(to.x-x)*.16,y:y+(to.y-y)*.16},touched:true});
      mine=camera.view;
      if(!near)glide.current=requestAnimationFrame(step);
    };
    step();
  }
  useEffect(()=>()=>cancelAnimationFrame(glide.current),[]);

  const started=useRef(camera.view.scale!==1||camera.view.x!==0);
  // Keep the scene in frame while nobody has moved the camera.
  useEffect(()=>{
    let frame=0;
    function insets(){
      const small=surface.current!.clientWidth<736;
      return small?{top:below(surface.current!,70),right:18,bottom:132,left:66}:{top:below(surface.current!,92),right:30,bottom:84,left:84};
    }
    function target(){
      const {clientWidth:w,clientHeight:h}=surface.current!;
      const {top,right,bottom,left}=insets();
      const width=Math.max(120,w-left-right),height=Math.max(120,h-top-bottom);
      const box=(list:SceneNode[])=>{
        let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity;
        for(const node of list){
          const p=layout.points.get(node.key);
          if(!p)continue;
          const rx=node.round?node.r+14:node.width/2,ry=node.round?node.r:node.height/2;
          x0=Math.min(x0,p.x-rx);x1=Math.max(x1,p.x+rx);
          y0=Math.min(y0,p.y-ry);y1=Math.max(y1,p.y+(node.mounted?230:ry+22));
        }
        return {x:(x0+x1)/2,y:(y0+y1)/2,scale:Math.min(1,width/(x1-x0),height/(y1-y0))};
      };
      const {nodes:all}=nodes.current;
      if(!layout.ready||!all.some(node=>layout.points.has(node.key)))return;
      const view=box(all);
      const scale=Math.max(.3,view.scale);
      return {x:(left-right)/2-view.x*scale,y:(top-bottom)/2-view.y*scale,scale};
    }
    function follow(){
      frame=0;
      if(camera.view.touched||gesture.current||!surface.current)return finish();
      const next=target(),{x,y,scale}=camera.view;
      if(!next)return finish();
      const far=Math.abs(next.x-x)+Math.abs(next.y-y)+Math.abs(next.scale-scale)*600;
      if(still||manual||far<.6||!started.current){
        started.current=true;
        camera.set(next);
        return finish();
      }
      camera.set({x:x+(next.x-x)*.24,y:y+(next.y-y)*.24,scale:scale+(next.scale-scale)*.24});
      frame=requestAnimationFrame(follow);
    }
    function finish(){report(layout.settled)}
    function wake(){
      report(false);
      if(still||manual||!started.current)follow();else frame||=requestAnimationFrame(follow);
    }
    // Tests and assistive tools can wait for movement to end.
    function report(settled:boolean){
      const board=surface.current?.parentElement;
      if(!board)return;
      Object.assign(board.dataset,{layout:settled&&layout.ready?'settled':'running',epoch:layout.epoch,frameEpoch:layout.frameEpoch,
        runs:layout.runs,frames:layout.frames});
    }
    let touched=camera.view.touched;
    const free=camera.subscribe(()=>{
      const now=camera.view.touched;
      if(touched&&!now){touched=now;wake()}
      touched=now;
    });
    const off=layout.subscribe(wake);
    const observer=typeof ResizeObserver==='undefined'?undefined:new ResizeObserver(()=>{
      // A last size can arrive after the scene has left the page.
      if(!surface.current)return;
      camera.resize(surface.current.clientWidth,surface.current.clientHeight);
      wake();
    });
    observer?.observe(surface.current!);
    wake();
    return ()=>{off();free();observer?.disconnect();cancelAnimationFrame(frame)};
  },[layout,camera,still,manual,model.nodes.length]);

  // A search or a relation can select a node outside the current frame.
  useEffect(()=>{
    if(camera.takeKept()||!model.selected)return;
    // A choice is no reason to frame the scene anew: the panel takes its column,
    // the graph keeps its scale and only moves if the chosen node went out of sight.
    if(!camera.view.touched){if(!layout.ready||!layout.settled)return;camera.set({touched:true})}
    const reach=()=>{
      const p=layout.points.get(model.selected!),el=surface.current;
      if(!p||!el)return;
      const {x,y,scale}=camera.view,px=p.x*scale+x,py=p.y*scale+y;
      const w=el.clientWidth/2-50,h=el.clientHeight/2-70;
      const {clientWidth:width,clientHeight:height}=el,by=nudge(px,w),down=nudge(py,h);
      if(!by&&!down)return;
      // A node the panel has just covered comes back by the shortest way. One found far away is put in the middle.
      show(Math.abs(by)<width/2&&Math.abs(down)<height/2?{x:x+by,y:y+down}:{x:-p.x*scale,y:-p.y*scale});
    };
    const timer=setTimeout(reach,60);
    return ()=>clearTimeout(timer);
  },[model.selected,camera,layout]);

  useEffect(()=>{
    const el=surface.current!;
    const wheel=(event:WheelEvent)=>wheelCamera(camera,event,middle(event));
    el.addEventListener('wheel',wheel,{passive:false});
    function key(event:KeyboardEvent){
      if(event.code!=='Space'||typing(event.target)||(event.target as HTMLElement).closest?.('button:focus-visible'))return;
      if(event.type==='keydown')event.preventDefault();
      setSpace(event.type==='keydown');
    }
    function escape(event:KeyboardEvent){
      if(event.key!=='Escape'||!gesture.current?.moved)return;
      event.preventDefault();event.stopPropagation();
      cancel();
    }
    const release=()=>setSpace(false);
    window.addEventListener('keydown',key);window.addEventListener('keyup',key);
    window.addEventListener('keydown',escape,true);window.addEventListener('blur',release);
    return ()=>{
      el.removeEventListener('wheel',wheel);
      window.removeEventListener('keydown',key);window.removeEventListener('keyup',key);
      window.removeEventListener('keydown',escape,true);window.removeEventListener('blur',release);
      clearTimeout(press.current);
    };
  },[camera]);

  function cancel(){
    const g=gesture.current;
    clearTimeout(press.current);
    gesture.current=undefined;
    setLine(undefined);
    if(!g)return;
    if(g.kind==='node'&&g.moved&&g.origin){layout.drag(g.node!.key,g.origin);layout.release()}
    else if(g.kind==='pan'||g.kind==='pinch')camera.set(g.view);
  }
  // The pointer can disappear without a release: over another window, or when
  // the system takes the gesture. What was moved stays where the hand left it.
  function lost(){
    const g=gesture.current;
    clearTimeout(press.current);
    gesture.current=undefined;
    setLine(undefined);
    if(g?.kind==='node'&&g.moved)drop(g.node!.key);
  }
  function drop(key:string){
    const point=layout.points.get(key)!;
    layout.release();
    onMove(key,{x:Math.round(point.x*100)/100,y:Math.round(point.y*100)/100});
    setHover(undefined);
  }
  function openMenu(node:SceneNode|undefined,event:{clientX:number,clientY:number}){
    const element=node&&surface.current!.querySelector<HTMLElement>('[data-placement-key='+CSS.escape(node.key)+']');
    const trigger=element||surface.current!;
    trigger.focus({preventScroll:true});
    onMenu({node,trigger,x:event.clientX,y:event.clientY,point:node?undefined:toWorld(middle(event))});
  }
  function down(event:PointerEvent<HTMLDivElement>){
    if((event.target as HTMLElement).closest('.lr-mounted')||!event.currentTarget.contains(event.target as Node))return;
    const at={x:event.clientX,y:event.clientY},touch=event.pointerType==='touch';
    pointers.current.set(event.pointerId,at);
    moved.current=false;
    clearTimeout(press.current);
    if(pointers.current.size===2){
      const g=gesture.current;
      if(g?.kind==='node'&&g.moved)layout.release();
      setLine(undefined);
      const [a,b]=[...pointers.current.values()];
      gesture.current={kind:'pinch',pointer:event.pointerId,at,view:{...camera.view},moved:true,menu:false,
        distance:Math.hypot(a.x-b.x,a.y-b.y)||1,middle:middle({clientX:(a.x+b.x)/2,clientY:(a.y+b.y)/2})};
      moved.current=true;
      return;
    }
    if(pointers.current.size>2)return;
    const right=event.button===2||event.button===0&&event.ctrlKey;
    const node=hit(event,touch?8:0);
    const pan=right||event.button===1||space||!node||node.fixed&&!connecting;
    const start=node&&layout.points.get(node.key);
    gesture.current={kind:pan?'pan':connecting?'connect':'node',pointer:event.pointerId,at,view:{...camera.view},node,
      origin:start&&{...start},moved:false,menu:right};
    if(touch)press.current=window.setTimeout(()=>{
      if(!gesture.current||gesture.current.moved)return;
      gesture.current=undefined;moved.current=true;
      openMenu(node,event);
    },480);
  }
  function move(event:PointerEvent<HTMLDivElement>){
    if(pointers.current.has(event.pointerId))pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const g=gesture.current;
    if(!g){
      if(model.dense&&event.pointerType!=='touch'&&!event.buttons)setHover(hit(event)?.key);
      return;
    }
    if(g.kind==='pinch'){
      const [a,b]=[...pointers.current.values()];
      if(!a||!b)return;
      const now=middle({clientX:(a.x+b.x)/2,clientY:(a.y+b.y)/2});
      const scale=Math.max(.2,Math.min(2.5,g.view.scale*Math.hypot(a.x-b.x,a.y-b.y)/g.distance!));
      const ratio=scale/g.view.scale;
      camera.set({scale,touched:true,x:now.x-(g.middle!.x-g.view.x)*ratio,y:now.y-(g.middle!.y-g.view.y)*ratio});
      return;
    }
    if(event.pointerId!==g.pointer)return;
    if(!event.buttons){lost();return}
    const dx=event.clientX-g.at.x,dy=event.clientY-g.at.y;
    if(!g.moved){
      if(Math.hypot(dx,dy)<5)return;
      g.moved=moved.current=true;
      clearTimeout(press.current);
      event.currentTarget.setPointerCapture(event.pointerId);
      if(g.kind==='node')setHover(g.node!.key);
    }
    const {scale}=g.view;
    if(g.kind==='pan')camera.set({x:g.view.x+dx,y:g.view.y+dy,touched:true});
    else if(g.kind==='connect')setLine({from:g.node!.key,to:toWorld(middle(event))});
    else{
      if(!camera.view.touched)camera.set({touched:true});
      layout.drag(g.node!.key,{x:g.origin!.x+dx/scale,y:g.origin!.y+dy/scale});
    }
  }
  function up(event:PointerEvent<HTMLDivElement>){
    pointers.current.delete(event.pointerId);
    clearTimeout(press.current);
    const g=gesture.current;
    if(!g||g.kind!=='pinch'&&g.pointer!==event.pointerId)return;
    gesture.current=undefined;
    setLine(undefined);
    if(g.kind==='pinch'){pointers.current.clear();return}
    if(!g.moved){
      if(g.menu)openMenu(g.node,event);
      else if(g.kind==='connect')onConnect(g.node!);
      return;
    }
    if(g.kind==='node')drop(g.node!.key);
    else if(g.kind==='connect'){
      const other=hit(event,12);
      if(other&&other.id!==g.node!.id)onConnect(g.node!,other);
    }
  }
  function choose(node:SceneNode){
    if(moved.current||connecting){moved.current=false;return}
    onSelect(node);
  }
  function arrows(event:React.KeyboardEvent){
    const [sx,sy]={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[event.key]??[];
    if(sx===undefined||!model.nodes.length||(event.target as HTMLElement).closest('.lr-mounted'))return;
    event.preventDefault();
    const at=layout.points.get(active??'');
    const origin=at??toWorld({x:0,y:0});
    let best:SceneNode|undefined,score=Infinity;
    for(const node of model.nodes){
      const p=layout.points.get(node.key);
      if(!p||node.key===active)continue;
      const x=p.x-origin.x,y=p.y-origin.y;
      const along=x*sx!+y*sy!,across=Math.abs(x*sy!)+Math.abs(y*sx!);
      const value=at?(along>0?along+across*2:4000-along+across):Math.hypot(x,y);
      if(value<score){score=value;best=node}
    }
    if(best)setActive(best.key);
  }
  useLayoutEffect(()=>{
    if(!active)return;
    const el=surface.current!.querySelector<HTMLElement>('.la-node[data-placement-key='+CSS.escape(active)+']');
    if(!el||el===document.activeElement)return;
    el.focus({preventScroll:true});
    const p=layout.points.get(active),{x,y,scale}=camera.view;
    if(!p)return;
    const px=p.x*scale+x,py=p.y*scale+y,box=surface.current!;
    if(Math.abs(px)>box.clientWidth/2-40||Math.abs(py)>box.clientHeight/2-60)show({x:-p.x*scale,y:-p.y*scale});
  },[active,camera,layout]);

  return <div ref={surface} className="la-canvas" role="group" tabIndex={0} aria-label="Graph canvas" data-ready={ready||undefined}
    data-tool={space?'hand':connecting?'connect':undefined}
    onContextMenu={event=>event.preventDefault()} onPointerDown={down} onPointerMove={move} onPointerUp={up}
    onPointerCancel={event=>{pointers.current.delete(event.pointerId);lost()}}
    onPointerLeave={()=>{if(!gesture.current)setHover(undefined)}}
    onClick={event=>{
      if((event.target as HTMLElement).closest('.la-node,.lr-mounted'))return;
      if(moved.current){moved.current=false;return}
      if(connecting)return;
      onSelect(hit(event));
    }}
    onKeyDown={event=>{
      if(event.key==='ContextMenu'||event.key==='F10'&&event.shiftKey){
        event.preventDefault();
        const box=event.currentTarget.getBoundingClientRect();
        openMenu(undefined,{clientX:box.left+box.width/2,clientY:box.top+box.height/2});
      }else arrows(event);
    }}>
    <Scene model={model} hover={hover} active={active} layout={layout} camera={camera} quiet={false}
      onSelect={choose} onOpen={onOpen} onHover={key=>{if(!gesture.current)setHover(key)}} onActive={setActive}
      onMenu={(node,trigger)=>{
        const box=trigger.getBoundingClientRect();
        onMenu({node,trigger,x:box.left+box.width/2,y:box.bottom});
      }}/>
    {line&&<Rubber from={layout.points.get(line.from)!} to={line.to} camera={camera}/>}
    {children}
  </div>;
}
function Rubber({from,to,camera}:{from:Point,to:Point,camera:Camera}){
  const {x,y,scale}=camera.view;
  const at=(p:Point)=>({x:p.x*scale+x,y:p.y*scale+y});
  const a=at(from),b=at(to);
  return <svg className="la-connect" aria-hidden="true"><line x1={a.x} y1={a.y} x2={b.x} y2={b.y}/><circle cx={b.x} cy={b.y} r={5}/></svg>;
}
