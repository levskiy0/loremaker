import {useHand} from '../kit/useHand';
import {useEffect,useId,useImperativeHandle,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type PointerEvent,type ReactNode,type Ref as ReactRef} from 'react';
import {Maximize,Minus,Plus} from 'lucide-react';
import {TooltipButton} from '../kit/Overlays';
import {below,Camera,Signal,wheelCamera,type View} from '../views/layout';
import {along,bendOf,bent,bounds,boundsOf,closed,corners,spanWall,thickened,widened,copies,dimensionLine,distance,fitted,flatten,footprints,hit,inserted,isAt,labelsOf,measure,metres,moved,onWall,path,sizeOf,snap,square,tidy,top,touching,withPoint,
  type At,type Box,type Corner,type Shape,type Sheet,type Unit} from './model';
import {outline,polyline,type Tool} from './looks';
import type {Part} from './section';
import {Draft,Fixed,nearer,ShapeView} from './ShapeView';
import {afloat,Ground,isGround,layered,natureOf,terrainOf,Textures,type Terrain} from './terrain';

export type Hidden=Set<'names'|'sizes'|'things'|'picture'|'grid'|'views'>;
// What is drawn but not finished. A way remembers the floor of every step.
export type Unfinished={points:At[],held:(string|undefined)[],on:string[]};
// What the pointer is over, or a row of the list speaks about.
// `listed` was pointed at in the list, where its name can be read already.
export type Pointed={shape?:Shape,part?:Part,view?:Sheet,listed?:boolean};
export type Told={name:string,kind?:string,act?:string};
class Pointer extends Signal{
  now?:Pointed;
  set(next?:Pointed){
    if(next?.shape===this.now?.shape&&next?.part===this.now?.part&&next?.view===this.now?.view)return;
    this.now=next;this.emit();
  }
}
export type CanvasHandle={point:(at?:Pointed)=>void,fit:()=>void,draft:()=>Unfinished,busy:()=>boolean,reveal:(ids:string[])=>void,centre:()=>At,at:(event:{clientX:number,clientY:number})=>At,snapped:(event:{clientX:number,clientY:number})=>At,svg:()=>SVGSVGElement|null,camera:Camera};
type Props={
  name:string,scene:string,sheet:Sheet,shapes:Shape[],parts:Part[],levels:{name:string,y:number}[],views:Sheet[],unit:Unit,grid:{step:number,snap:boolean},hidden:Hidden,picture?:string,
  tool:Tool,bending:boolean,editable:boolean,all:boolean,selected:Set<string>,trouble:Set<string>,
  nameOf:(shape:Shape)=>string|undefined,colorOf:(shape:Shape)=>string|undefined,opens:(shape:Shape)=>boolean,numbers:Map<string,number>,
  onPick:(ids:string[],add?:boolean,open?:boolean)=>void,onOpen:(shape:Shape)=>void,onMenu:(shape:Shape|undefined,at:{x:number,y:number})=>void,onPart:(part:Part)=>void,onView:(id:string,whole:boolean)=>void,onLine?:(id:string,points:Corner[])=>void,
  // The letters of the lines, the one whose view is open beside, and how many points a new one needs.
  marks:Map<string,string>,active?:string,two?:boolean,tell:(at:Pointed)=>Told|undefined,
  // A view shown beside the plan only answers clicks.
  beside?:boolean,
  // Geometry that a hand has finished: a new shape without a look, or changed ones.
  onDraw:(tool:Exclude<Tool,'select'>,geometry:Partial<Shape>,held:(string|undefined)[])=>void,onChange:(shapes:Shape[])=>void,
  handle:ReactRef<CanvasHandle>,begun?:Unfinished,bar?:ReactNode,barAt?:Box,children?:ReactNode};

const kept=new Map<string,View>();
// Section A is A, a facade is F.
const nice=(least:number)=>{const power=10**Math.floor(Math.log10(least));return tidy(([1,2,5,10].find(step=>step*power>=least*.999)??10)*power)};
const mid=(event:{clientX:number,clientY:number},box:DOMRect):At=>[event.clientX-box.left-box.width/2,event.clientY-box.top-box.height/2];
const typing='input,textarea,select,[contenteditable]:not([contenteditable=false]),dialog,.lk-menu,[role=dialog]';
type Grab={pointer:number,at:At,x:number,y:number,mode:'pan'|'line'|'move'|'point'|'mid'|'size'|'turn'|'offset'|'end'|'thick'|'draw'|'box',shape?:Shape,index:number,view?:Sheet,menu:boolean,add:boolean,start:At,from?:string};

export function Canvas(props:Props){
  const {name,scene,sheet,shapes,parts,levels,views,unit,grid,hidden,picture,tool,bending,editable,all,selected,trouble,nameOf,colorOf,opens,numbers,bar,barAt}=props;
  const surface=useRef<HTMLDivElement>(null),world=useRef<SVGGElement>(null),svg=useRef<SVGSVGElement>(null),float=useRef<HTMLDivElement>(null),ruler=useRef<HTMLSpanElement>(null),where=useRef<HTMLSpanElement>(null);
  const [camera]=useState(()=>new Camera());
  const [live,setLive,lifted]=useHand<Map<string,Shape>|undefined>(undefined),[draft,setDraft]=useState<Unfinished>(()=>props.begun??{points:[],held:[],on:[]});
  const [pointer]=useState(()=>new Pointer()),[line,setLine,drawnLine]=useHand<{id:string,points:Corner[]}|undefined>(undefined);
  const [cursor,setCursor]=useState<{at:At,on?:string}>(),[typed,setTyped]=useState(''),[box,setBox,framed]=useHand<{from:At,to:At}|undefined>(undefined),[hand,setHand]=useState(false);
  // Only what is near the window is drawn. The rest follows as the sheet moves.
  const [seen,look]=useState<{box:Box,scale:number}>({box:{x:-1e9,y:-1e9,width:2e9,height:2e9},scale:1});
  const shown=useMemo(()=>live?shapes.map(shape=>live.get(shape.id)??shape):shapes,[shapes,live]);
  const near=(pixels:number)=>pixels/camera.view.scale;
  // The same object while nothing about the ground changes, so outlines are worn once.
  const ground=JSON.stringify(useMemo(()=>terrainOf(sheet,shapes,unit),[sheet,shapes,unit])),terrain=useMemo(()=>ground?JSON.parse(ground) as Terrain:undefined,[ground]),texture='dw'+useId().replace(/\W/g,'');
  // The floors are lines across the whole view, so they are part of it.
  const long=parts.length?Math.max(...parts.map(part=>part.x+part.width)):0;
  const area=()=>{
    const list=[...shapes.map(shape=>boundsOf(shape,unit)),...parts,...levels.map(level=>({x:0,y:level.y,width:long,height:0})),...sheet.base&&picture?[{x:sheet.base.at[0],y:sheet.base.at[1],width:sheet.base.width,height:sheet.base.width}]:[],...views.map(view=>bounds(view.line??[]))];
    const all=bounds(list.flatMap(({x,y,width,height}):At[]=>[[x,y],[x+width,y+height]])),least=metres(unit==='cm'||unit==='mm'?.3:unit==='km'?10000:20,unit);
    // An empty sheet, or one single place on it, still shows some ground around.
    if(Math.max(all.width,all.height)>=least/20)return all;
    return {x:all.x+all.width/2-least/2,y:all.y+all.height/2-least/3,width:least,height:least/1.5};
  };
  function fit(target=area(),most=Infinity){
    const node=surface.current;
    if(!node?.clientWidth)return;
    const small=innerWidth<771,left=props.beside?70:(small?58:84)+(levels.length?46:views.length&&small?18:0),right=props.beside?36:small?18:48,head=props.beside?56:below(node,small?112:128)+(small?0:6),foot=props.beside?26:small?124:84;
    const width=Math.max(60,node.clientWidth-left-right),height=Math.max(60,node.clientHeight-head-foot);
    const scale=Math.min(most,width/Math.max(target.width,metres(.01,unit)),height/Math.max(target.height,metres(.01,unit)));
    camera.set({scale,touched:false,x:-node.clientWidth/2+left+width/2-(target.x+target.width/2)*scale,y:-node.clientHeight/2+head+height/2-(target.y+target.height/2)*scale});
  }
  const paint=()=>{
    const node=surface.current;
    if(!node)return;
    const {x,y,scale}=camera.view,w=node.clientWidth,h=node.clientHeight;
    world.current?.setAttribute('transform','translate('+(w/2+x)+' '+(h/2+y)+') scale('+scale+')');
    nearer(svg.current,1/scale);
    for(const pattern of svg.current?.querySelectorAll('pattern')??[])pattern.setAttribute('patternTransform','scale('+1/scale+')');
    let step=grid.step;
    for(const by of [2,2.5,2])while(step*scale<14&&by)step*=by;
    node.style.setProperty('--grid',step*scale+'px');node.style.setProperty('--grid-x',x+'px');node.style.setProperty('--grid-y',y+'px');
    if(ruler.current){const size=nice(70/scale);ruler.current.style.width=size*scale+'px';ruler.current.textContent=measure(size,unit)}
    if(float.current&&barAt){
      const at=w/2+x+(barAt.x+barAt.width/2)*scale,over=h/2+y+barAt.y*scale-14,under=h/2+y+(barAt.y+barAt.height)*scale+14,{offsetWidth:fw,offsetHeight:fh}=float.current,head=below(node,innerWidth<771?112:128)-10;
      const topAt=over-fh>head?over-fh:Math.min(under,h-fh-(innerWidth<771?130:76));
      float.current.style.transform='translate('+Math.max(innerWidth<771?8:72,Math.min(w-fw-12,at-fw/2))+'px,'+Math.max(head,topAt)+'px)';
    }
    look(old=>{
      const need={x:(-w/2-x)/scale,y:(-h/2-y)/scale,width:w/scale,height:h/scale},ratio=scale/old.scale,{box}=old;
      // Names depend on the scale. Shapes already there stay, for putting thousands of them back costs more than keeping them.
      if(need.x>=box.x&&need.y>=box.y&&need.x+need.width<=box.x+box.width&&need.y+need.height<=box.y+box.height&&box.width<need.width*8)return ratio<1.19&&ratio>.84?old:{scale,box};
      return {scale,box:{x:need.x-need.width/2,y:need.y-need.height/2,width:need.width*2,height:need.height*2}};
    });
  };
  const painter=useRef(paint);painter.current=paint;
  useLayoutEffect(()=>camera.subscribe(()=>{painter.current();kept.set(scene,camera.view)}),[camera,scene]);
  const first=useRef('');
  useLayoutEffect(()=>{
    // The limits follow the sheet: a hall and a ring are both seen whole and from near.
    const whole=area(),node=surface.current!,scale=Math.min(node.clientWidth/whole.width,node.clientHeight/whole.height)||1;
    camera.least=scale/12;camera.most=Math.max(scale*400,40/grid.step);
    if(first.current===scene){if(!camera.view.touched&&!draft.points.length)fit();return}
    first.current=scene;
    const old=kept.get(scene);
    if(old?.touched)camera.set(old);else fit();
  },[scene,shapes.length,parts.length,!!picture]);
  // A panel beside the sheet narrows it. The camera learns that at once, so the
  // second click of two still lands where the first one did.
  const frame=useRef('');
  const settle=()=>{
    const node=surface.current;
    if(!node)return;
    const now=[innerWidth,innerHeight,Math.round(node.getBoundingClientRect().left)].join(' '),beside=frame.current===now;
    frame.current=now;
    camera.resize(node.clientWidth,node.clientHeight,beside);
    if(!beside&&!camera.view.touched)fit();
    paint();
  };
  const settler=useRef(settle);settler.current=settle;
  useLayoutEffect(()=>{settle()});
  useEffect(()=>{
    if(typeof ResizeObserver==='undefined')return;
    const observer=new ResizeObserver(()=>settler.current());
    observer.observe(surface.current!);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    const node=surface.current!,wheel=(event:WheelEvent)=>{if((event.target as Element).closest('.dw-float'))return;const [x,y]=mid(event,node.getBoundingClientRect());wheelCamera(camera,event,{x,y})};
    node.addEventListener('wheel',wheel,{passive:false});
    return ()=>node.removeEventListener('wheel',wheel);
  },[camera]);
  const middle=(event:{clientX:number,clientY:number})=>mid(event,surface.current!.getBoundingClientRect());
  const toWorld=([a,b]:At):At=>{const {x,y,scale}=camera.view;return [(a-x)/scale,(b-y)/scale]};
  const hold=(at:At,skip?:Set<string>,free=false)=>snap(at,{shapes:shown,step:grid.snap&&!free?grid.step:undefined,near:free?0:near(10),skip,unit});
  useImperativeHandle(props.handle,()=>({point:at=>pointer.set(at&&{...at,listed:true}),fit:()=>{if(!camera.view.touched)fit()},busy:()=>!!draft.points.length,draft:()=>draft,camera,svg:()=>svg.current,at:event=>toWorld(middle(event)),snapped:event=>hold(toWorld(middle(event))).at,centre:()=>{const [x,y]=toWorld([0,0]);return hold([x,y]).at},
    reveal:ids=>{
      const list=[...shapes.filter(shape=>ids.includes(shape.id)).map(shape=>boundsOf(shape,unit)),...parts.filter(part=>ids.includes(part.shape))],node=surface.current;
      if(!list.length||!node)return;
      const target=bounds(list.flatMap(({x,y,width,height}):At[]=>[[x,y],[x+width,y+height]])),{x,y,scale}=camera.view,w=node.clientWidth/2,h=node.clientHeight/2;
      const [l,t,r,b]=[target.x*scale+x,target.y*scale+y,(target.x+target.width)*scale+x,(target.y+target.height)*scale+y];
      // A place is a mark of one size at any scale. Anything else can be too small to see.
      const mark=!target.width&&!target.height;
      if(l>-w+70&&r<w-30&&t>-h+130&&b<h-80&&(mark||Math.max(r-l,b-t)>6))return;
      const next=Math.min(scale,(w*2-160)/Math.max(target.width,1e-9),(h*2-260)/Math.max(target.height,1e-9));
      camera.set({scale:next,x:-(target.x+target.width/2)*next,y:-(target.y+target.height/2)*next,touched:true});
    }}));
  const drop=()=>{setDraft({points:[],held:[],on:[]});setTyped('');setBox(undefined)};
  const fresh=useRef(true);
  useEffect(()=>{if(fresh.current)fresh.current=false;else drop()},[tool,scene]);

  const drawing=tool!=='select'&&editable;
  function finish({points,held,on}=draft){
    const least=outline(tool)?3:2,kept=points.flatMap((at,i)=>!i||on[i]!==on[i-1]||distance(at,points[i-1])>1e-9?[i]:[]),list=kept.map(i=>points[i]),floors=kept.map(i=>on[i]);
    drop();
    if(list.length<least||tool==='select')return;
    if(tool==='dimension')props.onDraw(tool,{from:list[0],to:list[1]},[held[0],held[1]]);
    else props.onDraw(tool,{points:list,...new Set(floors).size>1&&{sheets:floors}},[held[0],held[points.length-1]]);
  }
  function place(at:At,on?:string){
    const {points,held}=draft,last=draft.on.at(-1)===sheet.id?points.at(-1):undefined;
    if(outline(tool)&&points.length>2&&distance(at,points[0])<=near(10)){finish();return}
    if(last&&distance(at,last)<=near(4)){if(points.length>1)finish();return}
    const next={points:[...points,at],held:[...held,on],on:[...draft.on,sheet.id]};
    setTyped('');
    if((tool==='dimension'||tool==='view'&&props.two)&&next.points.length===2)finish(next);else setDraft(next);
  }
  function aim(raw:At,event:{shiftKey:boolean,altKey:boolean}){
    const last=draft.points.at(-1);
    if(last&&event.shiftKey){const [x,y]=square(last,raw),size=distance(last,[x,y]);return {at:grid.snap?along(last,[x,y],tidy(Math.round(size/grid.step)*grid.step)||size):[x,y] as At,on:undefined,shape:undefined}}
    return hold(raw,undefined,event.altKey);
  }
  const dragged=useRef(false),pointers=useRef(new Map<number,At>()),grab=useRef<Grab>(undefined);
  // The circles of a side view are always meant. Its line gives way to what stands on it.
  const sideAt=(target:Element,shape?:Shape)=>{const side=target.closest<SVGElement>('[data-side]')?.dataset.side;return side&&(!shape||closed(shape)||!target.closest('[data-line]'))?views.find(view=>view.id===side):undefined};
  const partAt=(raw:At)=>parts.findLast(part=>raw[0]>=part.x&&raw[0]<=part.x+part.width&&raw[1]>=part.y&&raw[1]<=part.y+part.height);
  const wait=useRef(0);
  function over(event:PointerEvent<HTMLDivElement>){
    const node=surface.current!,[x,y]=[event.clientX-node.getBoundingClientRect().left,event.clientY-node.getBoundingClientRect().top],target=event.target as Element;
    node.style.setProperty('--tip-x',Math.min(x+14,node.clientWidth-190)+'px');node.style.setProperty('--tip-y',(y>node.clientHeight-84?y-58:y+18)+'px');
    if(event.pointerType==='touch')return;
    cancelAnimationFrame(wait.current);
    const raw=toWorld(middle(event)),free=!drawing&&!hand&&!target.closest('.dw-float,[data-hold]');
    wait.current=requestAnimationFrame(()=>{
      const shape=free?hit(shown.filter(visible),raw,near(6),unit):undefined,view=free?sideAt(target,shape):undefined,part=free&&!shape&&!view?partAt(raw):undefined;
      pointer.set(view?{view}:shape?{shape}:part?{part}:undefined);
    });
  }
  function leave(){cancelAnimationFrame(wait.current);pointer.set(undefined);setCursor(undefined)}
  function down(event:PointerEvent<HTMLDivElement>){
    cancelAnimationFrame(wait.current);pointer.set(undefined);
    const target=event.target as Element;
    // A menu of the bar stands elsewhere in the page, yet its presses arrive here too.
    if(target.closest('.dw-float')||!surface.current!.contains(target))return;
    const at=middle(event),raw=toWorld(at);
    dragged.current=pointers.current.size>0;
    pointers.current.set(event.pointerId,at);
    if(pointers.current.size>1){for(const id of pointers.current.keys())surface.current!.setPointerCapture?.(id);grab.current=undefined;setLive(undefined);setBox(undefined);return}
    const menu=event.button===2||event.button===0&&event.ctrlKey,base={pointer:event.pointerId,at,x:camera.view.x,y:camera.view.y,menu,add:event.shiftKey,index:-1,start:raw};
    if(event.button||menu||hand){grab.current={...base,mode:'pan'};return}
    if(drawing){camera.set({touched:true});const met=aim(raw,event);grab.current={...base,mode:'draw',start:met.at,from:met.shape};return}
    const held=target.closest<SVGElement>('[data-hold]');
    // A line runs over what it cuts. What is chosen there is meant first.
    const over=held?.dataset.hold==='line:-1'&&hit(shown.filter(shape=>selected.has(shape.id)),raw,near(2),unit);
    if(held?.dataset.hold?.startsWith('line:')&&editable&&!over){const view=views.find(item=>item.id===props.active);if(view?.line){grab.current={...base,mode:'line',index:Number(held.dataset.hold.slice(5)),view};return}}
    if(held&&editable&&!over){
      const [mode,index]=held.dataset.hold!.split(':'),shape=shown.find(item=>selected.has(item.id));
      if(shape){grab.current={...base,mode:mode as Grab['mode'],index:Number(index??-1),shape};return}
    }
    const shape=hit(shown.filter(visible),raw,near(event.pointerType==='touch'?12:6),unit);
    const loose=shape&&editable&&(selected.has(shape.id)||event.pointerType!=='touch'&&['place','item','door','text','lift'].includes(shape.type));
    grab.current={...base,mode:loose&&!event.shiftKey?'move':event.shiftKey&&!shape?'box':'pan',shape};
  }
  function changed(start:Grab,raw:At,free:boolean):Shape[]{
    const shape=start.shape!,skip=new Set([shape.id]);
    if(start.mode==='move'){
      const group=shapes.filter(item=>selected.has(shape.id)?selected.has(item.id):item.id===shape.id),ids=new Set(group.map(item=>item.id));
      const by:At=[raw[0]-start.start[0],raw[1]-start.start[1]];
      if(shape.type==='door'&&group.length===1){
        const at:At=[shape.at![0]+by[0],shape.at![1]+by[1]],wall=onWall(shapes,at,near(18));
        return [{...shape,...wall??{at:hold(at,ids,free).at}}];
      }
      // The corner closest to the hand decides where the whole lands.
      const lead=corners(shape).reduce((best,at)=>distance(at,start.start)<distance(best,start.start)?at:best),to=hold([lead[0]+by[0],lead[1]+by[1]],ids,free).at;
      return group.map(item=>moved(item,to[0]-lead[0],to[1]-lead[1]));
    }
    if(start.mode==='point')return [withPoint(shape,start.index,hold(raw,skip,free).at)];
    if(start.mode==='mid'){
      const list=shape.points!,a=list[start.index],b=list[(start.index+1)%list.length];
      return [bending?bent(shape,start.index,bendOf(a,b,raw,near(5))):inserted(shape,start.index,hold(raw,skip,free).at)];
    }
    if(start.mode==='end')return [widened(shape,start.index as 0|1,hold(raw,skip,free).at,unit)];
    if(start.mode==='thick')return [thickened(shape,raw,unit)];
    if(start.mode==='offset'){
      const [ax,ay]=shape.from!,[bx,by]=shape.to as At,d=distance([ax,ay],[bx,by])||1,off=((raw[0]-ax)*(by-ay)-(raw[1]-ay)*(bx-ax))/d;
      return [{...shape,offset:Math.abs(off)<near(6)?0:tidy(Number(off.toPrecision(3)))}];
    }
    const [cx,cy]=shape.at!,turn=(shape.turn??0)*Math.PI/180;
    if(start.mode==='turn'){const degrees=Math.atan2(raw[1]-cy,raw[0]-cx)*180/Math.PI+90,step=free?1:15;return [{...shape,turn:(Math.round(degrees/step)*step+360)%360}]}
    // The opposite corner stays where it is.
    const [w,h]=shape.size!,cos=Math.cos(turn),sin=Math.sin(turn),fixed:At=[cx-w/2*cos+h/2*sin,cy-w/2*sin-h/2*cos],to=hold(raw,skip,free).at,dx=to[0]-fixed[0],dy=to[1]-fixed[1],least=metres(.01,unit);
    const size:At=[Math.max(least,tidy(dx*cos+dy*sin)),Math.max(least,tidy(-dx*sin+dy*cos))];
    return [{...shape,size,at:[tidy(fixed[0]+size[0]/2*cos-size[1]/2*sin),tidy(fixed[1]+size[0]/2*sin+size[1]/2*cos)]}];
  }
  function move(event:PointerEvent<HTMLDivElement>){
    const at=middle(event),raw=toWorld(at);
    if(where.current)where.current.textContent=measure(raw[0],unit)+' · '+measure(sheet.kind==='plan'||sheet.kind==='view'?raw[1]:-raw[1],unit);
    if(drawing&&!pointers.current.size){const met=aim(raw,event);setCursor({at:tool==='door'?onWall(shapes,raw,near(18))?.at??met.at:met.at,on:met.on});return}
    if(!pointers.current.size){over(event);return}
    if(!pointers.current.has(event.pointerId))return;
    const old=pointers.current.get(event.pointerId)!;
    pointers.current.set(event.pointerId,at);
    if(pointers.current.size===2){
      const other=[...pointers.current].find(([id])=>id!==event.pointerId)![1],before=distance(old,other),after=distance(at,other);
      if(before)camera.zoom(camera.view.scale*after/before,{x:(at[0]+other[0])/2,y:(at[1]+other[1])/2});
      return;
    }
    const start=grab.current;
    if(!start||start.pointer!==event.pointerId)return;
    if(!event.buttons){pointers.current.delete(event.pointerId);grab.current=undefined;setLive(undefined);setBox(undefined);return}
    if(!dragged.current){
      if(distance(at,start.at)<5)return;
      dragged.current=true;
      surface.current!.setPointerCapture?.(event.pointerId);
    }
    if(start.mode==='pan')camera.set({x:start.x+at[0]-start.at[0],y:start.y+at[1]-start.at[1],touched:true});
    else if(start.mode==='line'){
      const points=start.view!.line!,to=hold(raw,undefined,event.altKey).at,from=hold(start.start,undefined,event.altKey).at;
      setLine({id:start.view!.id,points:start.index>=0?points.map((point,i)=>i===start.index?[to[0],to[1],...point.slice(2)] as Corner:point):points.map(([x,y,...bend])=>[tidy(x+to[0]-from[0]),tidy(y+to[1]-from[1]),...bend] as Corner)});
    }
    else if(start.mode==='draw'){
      if(tool==='door'){const open=spanWall(shapes,start.start,hold(raw,undefined,event.altKey).at,near(18)),ends=open&&[0,1].map(end=>{const turn=open.turn*Math.PI/180,by=(end-.5)*open.width;return [open.at[0]+Math.cos(turn)*by,open.at[1]+Math.sin(turn)*by] as At});setBox(ends&&{from:ends[0],to:ends[1]})}
      else if(outline(tool)||tool==='item'||polyline(tool)&&!draft.points.length){
        if(polyline(tool)&&!draft.points.length&&event.shiftKey)setBox({from:start.start,to:square(start.start,raw)});
        else setBox({from:start.start,to:hold(raw,undefined,event.altKey).at});
      }
    }else if(start.mode==='box')setBox({from:start.start,to:raw});
    else{camera.view.touched||camera.set({touched:true});setLive(new Map(changed(start,raw,event.altKey).map(shape=>[shape.id,shape])))}
  }
  function up(event:PointerEvent<HTMLDivElement>){
    if(!pointers.current.delete(event.pointerId))return;
    const start=grab.current,raw=toWorld(middle(event));
    grab.current=undefined;
    if(!start||start.pointer!==event.pointerId)return;
    // The last frame may not be drawn yet, so both are asked of the hand itself.
    const live=lifted.current,box=framed.current,area=box&&{x:Math.min(box.from[0],box.to[0]),y:Math.min(box.from[1],box.to[1]),width:Math.abs(box.to[0]-box.from[0]),height:Math.abs(box.to[1]-box.from[1])};
    const along=drawnLine.current;
    setBox(undefined);setLine(undefined);
    if(event.type==='pointercancel'){setLive(undefined);return}
    if(dragged.current){
      if(along)props.onLine?.(along.id,along.points);
      else if(live){const next=[...live.values()];setLive(undefined);props.onChange(next);if(start.shape&&!selected.has(start.shape.id))props.onPick([start.shape.id],false,false)}
      else if(start.mode==='box'&&area)props.onPick(shown.filter(shape=>visible(shape)&&touching(boundsOf(shape,unit),area)).map(shape=>shape.id),start.add);
      else if(start.mode==='draw'&&box&&area){
        const {x,y,width,height}=area,least=near(4);
        if(tool==='door'){const open=spanWall(shapes,start.start,hold(raw,undefined,event.altKey).at,near(18));if(open&&open.width>=near(4))props.onDraw(tool,open,[])}
        else if(polyline(tool)){const met=hold(box.to);finish({points:[box.from,box.to],held:[start.from,met.shape],on:[sheet.id,sheet.id]})}
        else if(width<least||height<least)return;
        else if(tool==='item')props.onDraw(tool,{at:[tidy(x+width/2),tidy(y+height/2)],size:[tidy(width),tidy(height)]},[]);
        else if(outline(tool)){drop();props.onDraw(tool as 'room',{points:[[x,y],[tidy(x+width),y],[tidy(x+width),tidy(y+height)],[x,tidy(y+height)]]},[])}
      }
      return;
    }
    if(start.menu||event.button===2){if(draft.points.length){finish();return}const shape=hit(shown.filter(visible),raw,near(6),unit);props.onMenu(shape,{x:event.clientX,y:event.clientY});return}
    if(event.button||hand)return;
    if(start.mode==='draw'){
      if(tool==='door')props.onDraw(tool,onWall(shapes,raw,near(18))??{at:start.start},[]);
      else if(polyline(tool)||outline(tool))place(start.start,start.from);
      else props.onDraw(tool as 'place',{at:start.start},[start.from]);
      return;
    }
    if(['point','mid','size','turn','offset','end','thick','line'].includes(start.mode))return;
    const view=sideAt(event.target as Element,start.shape);
    if(view){props.onView(view.id,false);return}
    if(start.shape&&(event.target as Element).closest('[data-enter]')){props.onOpen(start.shape);return}
    if(start.shape){props.onPick([start.shape.id],start.add);return}
    const part=partAt(raw);
    if(part)props.onPart(part);else props.onPick([]);
  }
  const visible=(shape:Shape)=>!(hidden.has('sizes')&&shape.type==='dimension'||hidden.has('things')&&(shape.type==='item'||shape.type==='lift'));
  // Capture, because the page answers Escape and Backspace too.
  const keys=useRef<(event:KeyboardEvent)=>void>(undefined);
  keys.current=event=>{
    if((event.target as Element).closest?.(typing)||document.querySelector('dialog[open]:not(.lj-large)'))return;
    if(event.code==='Space'&&!(event.target as Element).closest?.('button:focus-visible')){event.preventDefault();setHand(event.type==='keydown');return}
    if(event.type==='keyup'||!draft.points.length)return;
    const {key}=event,last=draft.points.at(-1)!,number=Number(typed.replace(',','.'));
    if(/^[\d.,]$/.test(key)&&!event.metaKey&&!event.ctrlKey)setTyped(typed+key);
    else if(key==='Backspace')typed?setTyped(typed.slice(0,-1)):setDraft({points:draft.points.slice(0,-1),held:draft.held.slice(0,-1),on:draft.on.slice(0,-1)});
    else if(key==='Enter')typed&&number>0?place(along(last,cursor?.at??[last[0]+1,last[1]],number)):finish();
    else if(key==='Escape')drop();
    else return;
    event.preventDefault();event.stopImmediatePropagation();
  };
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>keys.current!(event),release=()=>setHand(false);
    window.addEventListener('keydown',key,true);window.addEventListener('keyup',key,true);window.addEventListener('blur',release);
    return ()=>{window.removeEventListener('keydown',key,true);window.removeEventListener('keyup',key,true);window.removeEventListener('blur',release)};
  },[]);

  const inView=all?shown.filter(visible):shown.filter(shape=>visible(shape)&&touching(boundsOf(shape,unit),seen.box));
  const labels=useMemo(()=>labelsOf(inView.filter(shape=>!hidden.has('names')||shape.type==='text'),seen.scale,unit,nameOf,selected),[shown,seen,all,hidden,unit,nameOf,selected]);
  const drawn=useMemo(()=>{const ids=new Set(inView.map(shape=>shape.id));const list=fitted(shown,unit).filter(shape=>ids.has(shape.id));return terrain?layered(list):list},[shown,seen,all,hidden,unit,terrain]);
  const one=selected.size===1?shown.find(shape=>selected.has(shape.id)):undefined,ghost=cursor&&draft.points.length?(typed&&Number(typed.replace(',','.'))>0?along(draft.points.at(-1)!,cursor.at,Number(typed.replace(',','.'))):cursor.at):undefined;
  return <section className="lg-diagram dw-canvas" aria-label={name} data-shapes={inView.length}>
    <div className="lg-surface" ref={surface} data-tool={drawing?tool:undefined} data-hand={hand||undefined} data-plain={hidden.has('grid')||undefined} onContextMenu={event=>event.preventDefault()}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={leave}
      onDoubleClick={event=>{if((event.target as Element).closest('.dw-float')||!event.currentTarget.contains(event.target as Node)||drawing)return;const target=event.target as Element,shape=hit(shown.filter(visible),toWorld(middle(event)),near(6),unit),view=sideAt(target,shape);if(view)props.onView(view.id,true);else if(shape&&!target.closest('[data-enter]'))props.onOpen(shape)}}>
      <svg ref={svg} className="dw-svg" role="img" aria-label={name}>{terrain&&<Textures id={texture} near={1/camera.view.scale}/>}<g ref={world} data-map={terrain?'':undefined}>
        {terrain&&<Ground shapes={shown} terrain={terrain}/>}
        {sheet.base&&picture&&!hidden.has('picture')&&<image href={picture} x={sheet.base.at[0]} y={sheet.base.at[1]} width={sheet.base.width} opacity={sheet.base.opacity??.6}/>}
        {levels.map(level=><g key={level.name} className="dw-level"><path d={'M0 '+level.y+'H'+long}/><Fixed at={[0,level.y]}><text x={-8} y={4}>{level.name}</text></Fixed></g>)}
        {parts.map((part,i)=><rect key={part.shape+part.sheet+i} className="dw-part" data-part={part.shape} data-kind={part.kind} data-cut={part.cut||undefined} data-look={part.look} data-selected={selected.has(part.shape)||undefined} x={part.x} y={part.y} width={part.width} height={part.height}/>)}
        {drawn.map(shape=><ShapeView key={shape.id} shape={shape} unit={unit} color={colorOf(shape)} selected={selected.has(shape.id)} inner={opens(shape)} number={numbers.get(shape.id)} trouble={trouble.has(shape.id)} floor={shape.sheets&&sheet.id} terrain={terrain} marks={texture}/>)}
        {!hidden.has('views')&&views.map(view=>view.line&&<SideLine key={view.id} view={line?.id===view.id?{...view,line:line.points}:view} mark={props.marks.get(view.id)??''} on={props.active===view.id} held={editable&&props.active===view.id}/>)}
        <Over pointer={pointer} unit={unit} marks={props.marks} terrain={terrain}/>
        {!hidden.has('names')&&parts.filter(part=>part.name&&part.width*seen.scale>part.name.length*7&&part.height*seen.scale>16&&part.cut).map((part,i)=><Fixed key={i} at={[part.x+part.width/2,part.y+part.height/2]}><text className="dw-name" y="4">{part.name}</text></Fixed>)}
        {labels.map(({shape,at,text,note})=><Fixed key={shape.id} at={at}><text className="dw-name" data-kind={shape.type} data-look={terrain&&afloat(shape,shown,terrain)?'water':shape.look} data-selected={selected.has(shape.id)||undefined} y={shape.type==='place'?22:note?-3:4}>{text.length>26&&shape.type!=='text'?text.slice(0,25)+'…':text}
          {note&&<tspan x="0" dy="16" className="dw-area">{note}</tspan>}</text>
          {opens(shape)&&<g className="dw-enter" data-enter transform={'translate('+((text.slice(0,26).length*6.9+(shape.type==='text'?0:8))/2+12)+' '+(shape.type==='place'?18:note?-7:0)+')'}><circle r="8.5"/><path d="M-3.5 -3.5V1H3.5M1 -1.5L3.5 1L1 3.5"/></g>}</Fixed>)}
        {one&&editable&&!drawing&&<Holds shape={one} unit={unit} bending={bending}/>}
        {drawing&&!!draft.points.length&&<Draft points={ghost?[...draft.points,ghost]:draft.points} round={outline(tool)} unit={unit} typed={typed}/>}
        {box&&(drawing&&(polyline(tool)||tool==='door')?<Draft points={[box.from,box.to]} round={false} unit={unit}/>:<g className="dw-draft"><rect x={Math.min(box.from[0],box.to[0])} y={Math.min(box.from[1],box.to[1])} width={Math.abs(box.to[0]-box.from[0])} height={Math.abs(box.to[1]-box.from[1])}/>
          {drawing&&<Fixed at={[(box.from[0]+box.to[0])/2,Math.min(box.from[1],box.to[1])]}><text className="dw-number" y={-8}>{measure(Math.abs(box.to[0]-box.from[0]),unit)} × {measure(Math.abs(box.to[1]-box.from[1]),unit)}</text></Fixed>}</g>)}
        {drawing&&cursor&&!box&&<Fixed at={cursor.at}><path className="dw-cross" data-on={cursor.on} d={cursor.on==='point'||cursor.on==='line'?'M-5 -5H5V5H-5Z':'M-6 0H6M0 -6V6'}/></Fixed>}
      </g></svg>
      <Tip pointer={pointer} tell={props.tell}/>
      {bar&&barAt&&!live&&!drawing&&<div className="dw-float" ref={float}>{bar}</div>}
    </div>
    {props.children}
    {!props.beside&&<div className="la-zoom">
      <span className="dw-where" ref={where} aria-hidden="true"/><span className="dw-ruler" ref={ruler} aria-label="Scale"/>
      <i/>
      <TooltipButton label="Zoom out" onClick={()=>camera.zoom(camera.view.scale/1.35)}><Minus size={15}/></TooltipButton>
      <TooltipButton label="Zoom in" onClick={()=>camera.zoom(camera.view.scale*1.35)}><Plus size={15}/></TooltipButton>
      <i/>
      <TooltipButton label="Fit to screen" onClick={()=>fit()}><Maximize size={15}/></TooltipButton>
    </div>}
  </section>;
}

function Holds({shape,unit,bending}:{shape:Shape,unit:Unit,bending:boolean}){
  const dot=(at:At,hold:string,title:string)=><Fixed key={hold} at={at}><circle className="dw-hold" data-hold={hold} r={hold.startsWith('mid')?4.5:6}><title>{title}</title></circle><circle className="dw-reach" data-hold={hold} r="13"/></Fixed>;
  if(shape.points){
    const list=shape.points as Corner[],round=closed(shape);
    const [a,b]=list,size=distance(a,b)||1,half=(shape.width??metres(.2,unit))/2,thick=shape.type==='wall'&&!bending&&!a[2];
    return <g className="dw-holds" data-bending={bending||undefined}>{thick&&<Fixed at={[a[0]+(b[0]-a[0])/4-(b[1]-a[1])/size*half,a[1]+(b[1]-a[1])/4+(b[0]-a[0])/size*half]} turn={Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI}>
      <rect className="dw-hold" data-hold="thick:0" x="-9" y="4" width="18" height="6" rx="3"><title>Drag the thickness</title></rect><rect className="dw-reach" data-hold="thick:0" x="-14" y="0" width="28" height="18"/></Fixed>}{list.slice(0,round?undefined:-1).map((a,i)=>dot(top(a,list[(i+1)%list.length]),'mid:'+i,bending?'Drag to bend':'Drag to add a corner'))}{list.map(([x,y],i)=>dot([x,y],'point:'+i,'Drag the corner'))}</g>;
  }
  if(shape.type==='dimension'){const [a,b]=dimensionLine(shape);return <g className="dw-holds">{dot(shape.from!,'point:0','Drag the end')}{isAt(shape.to)&&dot(shape.to,'point:1','Drag the end')}{dot([a[0]+(b[0]-a[0])/4,a[1]+(b[1]-a[1])/4],'offset:0','Drag aside')}</g>}
  if(shape.type==='door'){
    const half=sizeOf(shape,unit)[0]/2,turn=(shape.turn??0)*Math.PI/180;
    return <g className="dw-holds">{[-1,1].map((side,i)=>dot([shape.at![0]+Math.cos(turn)*half*side,shape.at![1]+Math.sin(turn)*half*side],'end:'+i,'Drag to open more or less of the wall'))}</g>;
  }
  if(shape.type!=='item'&&shape.type!=='lift')return null;
  const [w,h]=sizeOf(shape,unit),[x,y]=copies(shape)[0],turn=(shape.turn??0)*Math.PI/180,to=(a:number,b:number):At=>[x+a*Math.cos(turn)-b*Math.sin(turn),y+a*Math.sin(turn)+b*Math.cos(turn)];
  return <g className="dw-holds">{shape.type==='item'&&dot(to(w/2,h/2),'size:0','Drag the size')}<g className="dw-turn"><Fixed at={to(0,-h/2)} turn={shape.turn}><path d="M0 0V-24"/><circle className="dw-hold" data-hold="turn:0" cy="-24" r="5"><title>Drag to turn</title></circle><circle className="dw-reach" data-hold="turn:0" cy="-24" r="13"/></Fixed></g></g>;
}

// A line on the plan that is seen from the side. Its arrows show which way it looks.
function SideLine({view,mark,on,held}:{view:Sheet,mark:string,on?:boolean,held?:boolean}){
  const line=view.line!,flat=flatten(line),last=flat.length-1,turn=(a:At,b:At)=>Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI;
  const ends:[At,number,number][]=[[flat[0],turn(flat[0],flat[1]),0],[flat[last],turn(flat[last-1],flat[last]),line.length-1]];
  const band=on&&view.depth?flat.slice(1).map((b,i)=>{const a=flat[i],d=distance(a,b)||1,x=(b[1]-a[1])/d*view.depth!,y=-(b[0]-a[0])/d*view.depth!;return 'M'+[a,b,[b[0]+x,b[1]+y],[a[0]+x,a[1]+y]].map(at=>at.join(' ')).join('L')+'Z'}).join(''):undefined;
  return <g className="dw-view" data-side={view.id} data-kind={view.kind} data-on={on||undefined}>{band&&<path className="dw-band" d={band}/>}
    <path className="dw-along" d={path(line)}/><path className="dw-wide" data-line data-hold={held?'line:-1':undefined} d={path(line)}/>
    {ends.map(([at,turned,index])=><g key={index} data-hold={held?'line:'+index:undefined}><Fixed at={at} turn={turned}><path className="dw-look" d="M-7 -11L0 -20L7 -11Z"/></Fixed><Fixed at={at}><circle r="10.5"/><text y="4">{mark}</text></Fixed></g>)}
    {held&&line.slice(1,-1).map(([x,y],i)=><Fixed key={i} at={[x,y]}><circle className="dw-hold" data-hold={'line:'+(i+1)} r="5"/></Fixed>)}</g>;
}
function Over({pointer,unit,marks,terrain}:{terrain?:Terrain,pointer:Pointer,unit:Unit,marks:Map<string,string>}){
  const now=useSyncExternalStore(pointer.subscribe,()=>pointer.now),{shape,part,view}=now??{};
  if(view?.line)return <g className="dw-over"><SideLine view={view} mark={marks.get(view.id)??''} on/></g>;
  if(part)return <rect className="dw-over" x={part.x} y={part.y} width={part.width} height={part.height}/>;
  if(!shape||shape.type==='text')return null;
  if(shape.type==='place')return <g className="dw-over"><Fixed at={shape.at!}><circle r="15"/></Fixed></g>;
  // The sea is everywhere. Framing it says nothing.
  if(shape.id===terrain?.base)return null;
  const d=terrain&&(isGround(shape)||shape.type==='line')?natureOf(shape,terrain):shape.type==='dimension'?'M'+dimensionLine(shape).map(at=>at.join(' ')).join('L'):shape.points?path(shape.points,closed(shape)):footprints(shape,unit).map(list=>'M'+list.map(at=>at.join(' ')).join('L')+'Z').join('');
  return <path className="dw-over" data-thick={shape.type==='wall'||undefined} d={d}/>;
}
// Says what a click or two would do, before it is made.
function Tip({pointer,tell}:{pointer:Pointer,tell:(at:Pointed)=>Told|undefined}){
  const now=useSyncExternalStore(pointer.subscribe,()=>pointer.now),told=now&&!now.listed?tell(now):undefined;
  if(!told)return null;
  return <div className="dw-tip" role="tooltip"><span><b>{told.name}</b>{told.kind&&<small>{told.kind}</small>}</span>{told.act&&<em>{told.act}</em>}</div>;
}
